import { LitElement, html, css } from 'lit'
import { DarkMode } from '../shared/theme.js'
import {
  addMonths,
  calendarOf,
  daysInMonth,
  eventPath,
  firstDayOfWeek,
  formatFaDate,
  gregorianOf,
  MONTH_NAMES,
  toFaDigits,
  WEEKDAY_NAMES_FA
} from './calendars.js'
import { matchEventsByCalendar, parseEventsData } from './events.js'

/**
 * An attribute that means "off" when it says so.
 *
 * MDC writes every prop with a value — `checkExistence="false"` is what the block picker produces
 * for a toggle that was switched off again — and Lit's own Boolean converter reads any string at
 * all as true, that one included. The same converter `block-include` carries.
 */
const boolean = {
  converter: {
    fromAttribute: (value) => value !== null && value !== 'false',
    toAttribute: (value) => (value ? 'true' : null)
  }
}

/** The calendars the picker offers, in the order a Persian-first reader meets them. */
const CALENDARS = [
  { key: 'jalali', label: 'شمسی' },
  { key: 'gregorian', label: 'میلادی' },
  { key: 'hijri', label: 'هجری' }
]

/** Today's date as a plain Gregorian `{ year, month, day }` in the reader's own calendar day. */
function todayGregorian() {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}

function sameDay(a, b) {
  return a?.year === b?.year && a?.month === b?.month && a?.day === b?.day
}

/**
 * Block Tri-Calendar Events
 *
 * A month calendar in three calendars at once — Jalali (Shamsi), Gregorian and Hijri (Umm
 * al-Qura). Picking a day shows that date in all three calendars and links each one to its event
 * page: `/events/jalali/MM/DD`, `/events/gregorian/MM/DD`, `/events/hijri/MM/DD`.
 *
 * The year is deliberately nowhere in those paths. An event page is written once for a month and
 * day and found again every year, so a wiki keeps a few hundred reusable pages rather than one
 * page per day per year. The selected day is held as a canonical Gregorian date; whichever grid
 * it was picked in, the other two calendars are derived from that (`calendars.js` has the
 * conversions, with no external dependency).
 *
 * Optional existence checking asks the wiki's own REST API — the page-inclusion endpoint
 * `block-include` reads through — whether each event page is already written, and greys out the
 * ones that are not (`ثبت نشده`). A failed check never hides a link: the block fails open.
 *
 * Riding on the same links is the events panel: a site keeps its occasions — روز جهانی آب,
 * عید فطر, the rest — as one JSON array on a single page (`dataPath`, `events-data` by default),
 * and the block reads it once through the same inclusion endpoint. Each entry is dated in one
 * calendar, so the panel lists, under that calendar's own heading, the occasions that fall on the
 * selected day there. A dataset that is missing, locked or still being written shows nothing and
 * costs the links nothing: the block fails open here too.
 */
export class BlockTriCalendarEventsElement extends LitElement {
  /**
   * Metadata for the admin area and the editor's block picker. Collected at build time into
   * `compiled/blocks.manifest.json`, which the server reads to register the block. Values must be
   * plain literals. See `props` in `block-index` for what the picker does with that list.
   */
  static definition = {
    block: 'tri-calendar-events',
    version: '1.1.0',
    name: 'Tri-Calendar Events',
    description:
      'A Jalali, Gregorian and Hijri month calendar. Each day links to its reusable event pages in all three calendars.',
    icon: 'calendar',
    props: [
      {
        name: 'basePath',
        type: 'string',
        label: 'Base Path',
        hint: 'Where the event pages live, without a leading slash. Each calendar and the zero-padded month/day are appended: events/jalali/07/01.',
        default: 'events'
      },
      {
        name: 'locale',
        type: 'string',
        label: 'Locale',
        hint: "The locale of the event pages, e.g. fa. The page being read's own locale when empty.",
        default: 'fa'
      },
      {
        name: 'dataPath',
        type: 'string',
        label: 'Events Data Page',
        hint: 'The page holding the events dataset as one JSON array in a code block, without a leading slash. Each entry is dated in one calendar; the panel lists the ones that fall on the selected day.',
        default: 'events-data'
      },
      {
        name: 'checkExistence',
        type: 'boolean',
        label: 'Check Pages Exist',
        hint: 'Ask the wiki whether each event page is written, and show a muted "not yet written" state for the ones that are not. Links stay visible while checking and whenever a check fails.',
        // -> Stated, so that a toggle switched on and then off again writes nothing into the page
        default: false
      },
      {
        name: 'openInNewTab',
        type: 'boolean',
        label: 'Open In New Tab',
        hint: 'Open event pages in a new tab instead of navigating this one.',
        // -> Stated, so that a toggle switched on and then off again writes nothing into the page
        default: false
      }
    ]
  }

  static get styles() {
    return css`
      :host {
        display: block;
        color: inherit;
      }

      /*
        The gap below a block lives on this element, not on :host: the app resets the margin on
        every element, and a rule in the page beats a :host rule in the shadow tree.
      */
      .cal {
        margin-bottom: 16px;
        border: 1px solid rgba(0, 0, 0, 0.12);
        border-radius: 12px;
        padding: 14px;
        background-image: linear-gradient(to bottom, #fff, #fafafa);
        font-family: inherit;
      }
      :host([dark]) .cal {
        border-color: rgba(255, 255, 255, 0.15);
        background-image: linear-gradient(to bottom, #161b22, #0d1117);
      }

      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      .selector {
        display: inline-flex;
        border: 1px solid rgba(0, 0, 0, 0.14);
        border-radius: 999px;
        overflow: hidden;
      }
      :host([dark]) .selector {
        border-color: rgba(255, 255, 255, 0.2);
      }
      .selector button {
        appearance: none;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 0.9em;
        padding: 5px 14px;
        cursor: pointer;
      }
      .selector button.active {
        background: var(--q-primary, #1976d2);
        color: #fff;
        font-weight: 600;
      }

      .today-btn {
        appearance: none;
        border: 1px solid rgba(0, 0, 0, 0.14);
        border-radius: 999px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 0.85em;
        padding: 4px 12px;
        cursor: pointer;
      }
      :host([dark]) .today-btn {
        border-color: rgba(255, 255, 255, 0.2);
      }
      .today-btn:hover {
        border-color: var(--q-primary, #1976d2);
        color: var(--q-primary, #1976d2);
      }

      .nav {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 10px;
      }
      .nav-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .nav-btn:hover {
        background: rgba(0, 0, 0, 0.06);
      }
      :host([dark]) .nav-btn:hover {
        background: rgba(255, 255, 255, 0.1);
      }
      .nav-btn svg {
        width: 20px;
        height: 20px;
      }
      .title {
        font-weight: 600;
        font-size: 1.05em;
      }

      .weekdays,
      .grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
      }
      .weekdays {
        margin-top: 8px;
        padding-bottom: 4px;
        font-size: 0.78em;
        opacity: 0.65;
      }
      .weekdays span {
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
      }

      .day {
        appearance: none;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 0.95em;
        font-variant-numeric: tabular-nums;
        aspect-ratio: 1;
        min-height: 34px;
        cursor: pointer;
        transition: background-color 0.12s ease;
      }
      .day:hover {
        background: rgba(0, 0, 0, 0.07);
      }
      :host([dark]) .day:hover {
        background: rgba(255, 255, 255, 0.12);
      }
      .day.today {
        box-shadow: inset 0 0 0 1.5px var(--q-primary, #1976d2);
        font-weight: 600;
      }
      .day.selected {
        background: var(--q-primary, #1976d2);
        color: #fff;
        font-weight: 700;
      }

      .panel {
        margin-top: 14px;
        border-top: 1px solid rgba(0, 0, 0, 0.1);
        padding-top: 10px;
      }
      :host([dark]) .panel {
        border-top-color: rgba(255, 255, 255, 0.14);
      }
      .panel-heading {
        font-size: 0.82em;
        opacity: 0.7;
        margin-bottom: 6px;
      }
      .dates {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 18px;
        font-size: 0.92em;
        margin-bottom: 10px;
      }
      .dates .label {
        opacity: 0.65;
        margin-inline-end: 4px;
      }

      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 8px;
      }
      .card {
        display: block;
        border: 1px solid rgba(0, 0, 0, 0.14);
        border-radius: 10px;
        padding: 10px 12px;
        text-decoration: none;
        color: inherit;
      }
      :host([dark]) .card {
        border-color: rgba(255, 255, 255, 0.2);
      }
      a.card:hover {
        border-color: var(--q-primary, #1976d2);
        background: rgba(0, 0, 0, 0.04);
      }
      :host([dark]) a.card:hover {
        background: rgba(255, 255, 255, 0.07);
      }
      .card .card-label {
        font-weight: 600;
        font-size: 0.95em;
      }
      .card .card-date {
        display: block;
        font-size: 0.88em;
        opacity: 0.85;
        margin-top: 2px;
      }
      .card .card-path {
        display: block;
        direction: ltr;
        text-align: left;
        unicode-bidi: isolate;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.75em;
        opacity: 0.6;
        margin-top: 6px;
        overflow-wrap: anywhere;
      }
      .card .card-action {
        display: block;
        font-size: 0.85em;
        font-weight: 600;
        color: var(--q-primary, #1976d2);
        margin-top: 6px;
      }
      .card.missing {
        border-style: dashed;
        opacity: 0.55;
      }
      .card.missing .card-action {
        color: inherit;
        font-weight: 400;
      }

      .events {
        margin-top: 12px;
      }
      .events-heading {
        font-weight: 600;
        font-size: 0.92em;
      }
      .events-group {
        margin-top: 8px;
      }
      .events-group-title {
        font-size: 0.8em;
        font-weight: 600;
        opacity: 0.75;
      }
      .events ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .event {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 6px;
        padding: 8px 10px;
        border: 1px solid rgba(0, 0, 0, 0.1);
        border-radius: 8px;
        color: inherit;
        text-decoration: none;
      }
      :host([dark]) .event {
        border-color: rgba(255, 255, 255, 0.16);
      }
      .event:hover {
        border-color: var(--q-primary, #1976d2);
        background: rgba(0, 0, 0, 0.04);
      }
      :host([dark]) .event:hover {
        background: rgba(255, 255, 255, 0.07);
      }
      .event-main {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .event-title {
        font-weight: 600;
      }
      .event-meta {
        font-size: 0.8em;
        opacity: 0.65;
      }
      .event-side {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: none;
      }
      .badge {
        --badge-hue: var(--q-primary, #1976d2);
        font-size: 0.74em;
        border: 1px solid color-mix(in srgb, var(--badge-hue) 45%, transparent);
        background: color-mix(in srgb, var(--badge-hue) 10%, transparent);
        color: var(--badge-hue);
        border-radius: 999px;
        padding: 1px 8px;
        white-space: nowrap;
      }
      .badge.t-national {
        --badge-hue: #1565c0;
      }
      .badge.t-religious {
        --badge-hue: #2e7d32;
      }
      .badge.t-world {
        --badge-hue: #6a1b9a;
      }
      .badge.t-provincial {
        --badge-hue: #e65100;
      }
      :host([dark]) .badge {
        color: color-mix(in srgb, var(--badge-hue) 55%, #ffffff);
        background: color-mix(in srgb, var(--badge-hue) 20%, transparent);
      }
      .weight {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .weight i {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--q-primary, #1976d2);
      }
      .weight i.off {
        opacity: 0.22;
      }

      .hint {
        margin-top: 10px;
        font-size: 0.78em;
        opacity: 0.6;
      }
    `
  }

  static get properties() {
    return {
      /**
       * Where the event pages live, without a leading slash
       * @type {string}
       */
      basePath: { type: String },

      /**
       * The locale of the event pages
       * @type {string}
       */
      locale: { type: String },

      /**
       * Path of the page holding the events dataset
       * @type {string}
       */
      dataPath: { type: String },

      /**
       * Whether each event page's existence is checked before its link is offered
       * @type {boolean}
       */
      checkExistence: { type: Boolean, ...boolean },

      /**
       * Whether event pages open in a new tab
       * @type {boolean}
       */
      openInNewTab: { type: Boolean, ...boolean },

      // Internal Properties
      _calendar: { state: true },
      _viewYear: { state: true },
      _viewMonth: { state: true },
      _selected: { state: true },
      _existence: { state: true },
      _events: { state: true }
    }
  }

  constructor() {
    super()
    this.basePath = 'events'
    this.locale = 'fa'
    this.dataPath = 'events-data'
    this.checkExistence = false
    this.openInNewTab = false

    this._calendar = 'jalali'
    this._selected = todayGregorian()
    const view = calendarOf(this._calendar, this._selected)
    this._viewYear = view.year
    this._viewMonth = view.month
    // -> Per calendar key: 'exists' | 'missing'. Absent while unchecked or still checking,
    //    which the render reads as a link either way (the block fails open).
    this._existence = {}
    this._checkedKey = ''
    this._checkSeq = 0
    this._events = []
    this._eventsKey = ''
    this._eventsSeq = 0
    // -> Puts `dark` on this element for the styles above to key off
    this._darkMode = new DarkMode(this)
  }

  /** The locale the event pages are addressed in: the prop's, else this page's, else `fa`. */
  _localeCode() {
    return this.locale?.trim() || globalThis.WIKI_STATE?.page?.locale || 'fa'
  }

  /** The URL prefix the site's addresses in that locale carry (`/fa`), or empty where they carry none. */
  _localePrefix() {
    try {
      return globalThis.WIKI_STATE?.site?.localeUrlPrefix(this._localeCode()) ?? ''
    } catch {
      return ''
    }
  }

  /**
   * The three calendars of the selected Gregorian day, each with the event page it links to.
   *
   * `path` is the page's path as the server stores it — no leading slash, no locale prefix — which
   * is what an existence check asks about; `href` is that path under the locale's URL prefix,
   * which is what a reader opens.
   */
  _links() {
    if (!this._selected) {
      return null
    }
    try {
      return CALENDARS.map(({ key, label }) => {
        const date = calendarOf(key, this._selected)
        const path = eventPath(this.basePath, key, date)
        return { key, label, date, path, href: `${this._localePrefix()}/${path}` }
      })
    } catch {
      // -> A runtime with no calendar data for one of the three: the grid still works, the
      //    panel simply has nothing to link from
      return null
    }
  }

  _showView(calendar, gregorian) {
    const view = calendarOf(calendar, gregorian)
    this._viewYear = view.year
    this._viewMonth = view.month
  }

  _switchCalendar(calendar) {
    this._calendar = calendar
    this._showView(calendar, this._selected ?? todayGregorian())
  }

  _shiftMonth(delta) {
    const view = addMonths({ year: this._viewYear, month: this._viewMonth }, delta)
    this._viewYear = view.year
    this._viewMonth = view.month
  }

  _goToday() {
    this._selected = todayGregorian()
    this._showView(this._calendar, this._selected)
  }

  _pickDay(day) {
    // -> The grid is drawn in its own calendar; the canonical date is Gregorian, and the other
    //    two calendars are derived from it in `_links`
    this._selected = gregorianOf(this._calendar, {
      year: this._viewYear,
      month: this._viewMonth,
      day
    })
  }

  /** In-app navigation where the reader stays in this tab; a plain link where they asked for a new one. */
  _navigate(event) {
    if (this.openInNewTab) {
      return
    }
    const router = globalThis.WIKI_ROUTER
    if (router?.push) {
      event.preventDefault()
      router.push(event.currentTarget.getAttribute('href'))
    }
  }

  updated() {
    this._maybeCheck()
    this._maybeLoadEvents()
  }

  /**
   * Ask, once per selection, whether each event page is written.
   *
   * Re-keyed on the paths and locale being checked, so a re-render never re-asks and a new
   * selection always does. Every failure is a link shown anyway: a page the reader may not open
   * answers exactly like one that is not there, and a check that cannot be answered must not
   * break the block — only a plain "not there" earns the muted state.
   */
  _maybeCheck() {
    if (!this.checkExistence) {
      return
    }
    const links = this._links()
    if (!links) {
      return
    }
    const key = `${links.map((link) => link.path).join('|')}@${this._localeCode()}`
    if (key === this._checkedKey) {
      return
    }
    this._checkedKey = key
    const seq = ++this._checkSeq
    this._existence = {}
    for (const link of links) {
      void this._checkOne(link, seq)
    }
  }

  async _checkOne(link, seq) {
    const answer = (state) => {
      if (seq === this._checkSeq) {
        this._existence = { ...this._existence, [link.key]: state }
      }
    }
    const client = globalThis.API_CLIENT
    const siteId = globalThis.WIKI_STATE?.site?.id
    if (!client?.get || !siteId) {
      answer('exists')
      return
    }
    try {
      // -> The same inclusion read `block-include` makes: two hundred with the page's title, or
      //    this reader is told there is no page at that path
      await client
        .get(`sites/${siteId}/pages/include`, {
          searchParams: { path: link.path, locale: this._localeCode() }
        })
        .json()
      answer('exists')
    } catch (err) {
      answer(err?.response?.status === 404 ? 'missing' : 'exists')
    }
  }

  /** The dataset page's path as the server stores it: no leading slash, `events-data` where none is set. */
  _dataPath() {
    return (
      String(this.dataPath ?? '')
        .trim()
        .replace(/^\/+/, '')
        .replace(/\/+$/, '') || 'events-data'
    )
  }

  /**
   * Read the events dataset once per page and locale, and again wherever either changes.
   *
   * Re-keyed the way the existence checks are, so a re-render never re-reads and a page being
   * edited into shape is picked up next time the block is drawn in a new place. What the page
   * answers is its stored render, whose code block carries the JSON as text (`events.js` reads
   * it back and validates every entry). Every failure — no client, no such page, a locked page,
   * text that is not a dataset yet — leaves the panel empty and the calendar untouched.
   */
  _maybeLoadEvents() {
    const key = `${this._dataPath()}@${this._localeCode()}`
    if (key === this._eventsKey) {
      return
    }
    this._eventsKey = key
    void this._loadEvents(++this._eventsSeq)
  }

  async _loadEvents(seq) {
    const answer = (events) => {
      if (seq === this._eventsSeq) {
        this._events = events
      }
    }
    const client = globalThis.API_CLIENT
    const siteId = globalThis.WIKI_STATE?.site?.id
    if (!client?.get || !siteId) {
      answer([])
      return
    }
    try {
      const page = await client
        .get(`sites/${siteId}/pages/include`, {
          searchParams: { path: this._dataPath(), locale: this._localeCode() }
        })
        .json()
      answer(page.isLocked ? [] : parseEventsData(page.render, this.basePath))
    } catch (err) {
      console.warn(`Could not read the events dataset at "${this._dataPath()}": ${err.message}`)
      answer([])
    }
  }

  /** An event page's address: its stated path under the locale prefix, or a stated web address as it stands. */
  _eventHref(event) {
    return /^https?:\/\//.test(event.path) ? event.path : `${this._localePrefix()}/${event.path}`
  }

  _typeClass(type) {
    return (
      {
        'ملی': 't-national',
        'مذهبی': 't-religious',
        'جهانی': 't-world',
        'استانی': 't-provincial'
      }[type] ?? ''
    )
  }

  /**
   * The occasions that fall on the selected day, grouped by the calendar each is defined in:
   * its title, when it occurs, the kind of occasion it is, how much it weighs, and a link to
   * its own page.
   */
  _eventsSection() {
    const groups = matchEventsByCalendar(this._events, this._selected)
    if (groups.length < 1) {
      return null
    }
    return html`
      <div class="events">
        <div class="events-heading">مناسبت‌های این روز</div>
        ${groups.map(
          (group) => html`
            <div class="events-group">
              <div class="events-group-title">${group.label}</div>
              <ul>
                ${group.events.map(
                  (event) => html`
                    <li>
                      <a
                        class="event"
                        href=${this._eventHref(event)}
                        target=${this.openInNewTab ? '_blank' : null}
                        rel=${this.openInNewTab ? 'noopener' : null}
                        @click=${this._navigate}>
                        <span class="event-main">
                          <span class="event-title">${event.title}</span>
                          <span class="event-meta"
                            >${event.occurrence} · تقویم ${group.label}</span
                          >
                        </span>
                        <span class="event-side">
                          ${event.type
                            ? html`<span class="badge ${this._typeClass(event.type)}"
                                >${event.type}</span
                              >`
                            : null}
                          <span
                            class="weight"
                            role="img"
                            aria-label=${`وزن ${toFaDigits(event.weight)} از ${toFaDigits(5)}`}>
                            ${Array.from(
                              { length: 5 },
                              (_, i) => html`<i class=${i < event.weight ? '' : 'off'}></i>`
                            )}
                          </span>
                        </span>
                      </a>
                    </li>
                  `
                )}
              </ul>
            </div>
          `
        )}
      </div>
    `
  }

  _weekdayLabels() {
    const first = firstDayOfWeek(this._calendar)
    return Array.from({ length: 7 }, (_, i) => WEEKDAY_NAMES_FA[(first + i) % 7])
  }

  _chevron(right) {
    return html`<svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d=${right ? 'M9 4l8 8-8 8' : 'M15 4l-8 8 8 8'}
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round" />
    </svg>`
  }

  _card(link) {
    const missing = this.checkExistence && this._existence[link.key] === 'missing'
    const inner = html`
      <span class="card-label">${link.label}</span>
      <span class="card-date">${formatFaDate(link.key, link.date)}</span>
      <span class="card-path">${link.path}</span>
      <span class="card-action">${missing ? 'ثبت نشده' : 'مشاهدهٔ رویداد'}</span>
    `
    if (missing) {
      return html`<div class="card missing" aria-disabled="true">${inner}</div>`
    }
    return html`<a
      class="card"
      href=${link.href}
      target=${this.openInNewTab ? '_blank' : null}
      rel=${this.openInNewTab ? 'noopener' : null}
      @click=${this._navigate}
      >${inner}</a
    >`
  }

  render() {
    const monthName = MONTH_NAMES[this._calendar][this._viewMonth - 1]
    const length = daysInMonth(this._calendar, this._viewYear, this._viewMonth)
    const firstGregorian = gregorianOf(this._calendar, {
      year: this._viewYear,
      month: this._viewMonth,
      day: 1
    })
    const firstWeekday = new Date(
      Date.UTC(firstGregorian.year, firstGregorian.month - 1, firstGregorian.day)
    ).getUTCDay()
    const leading = (firstWeekday - firstDayOfWeek(this._calendar) + 7) % 7
    const today = todayGregorian()
    const links = this._links()

    return html`
      <div class="cal" dir="rtl" lang="fa">
        <div class="toolbar">
          <div class="selector" role="group" aria-label="تقویم">
            ${CALENDARS.map(
              ({ key, label }) => html`<button
                type="button"
                class=${key === this._calendar ? 'active' : ''}
                aria-pressed=${key === this._calendar ? 'true' : 'false'}
                @click=${() => this._switchCalendar(key)}>
                ${label}
              </button>`
            )}
          </div>
          <button type="button" class="today-btn" @click=${this._goToday}>امروز</button>
        </div>

        <div class="nav">
          <button
            type="button"
            class="nav-btn"
            aria-label="ماه قبل"
            title="ماه قبل"
            @click=${() => this._shiftMonth(-1)}>
            ${this._chevron(true)}
          </button>
          <div class="title">${monthName} ${toFaDigits(this._viewYear)}</div>
          <button
            type="button"
            class="nav-btn"
            aria-label="ماه بعد"
            title="ماه بعد"
            @click=${() => this._shiftMonth(1)}>
            ${this._chevron(false)}
          </button>
        </div>

        <div class="weekdays" aria-hidden="true">
          ${this._weekdayLabels().map((name) => html`<span>${name}</span>`)}
        </div>

        <div class="grid" role="grid" aria-label="${monthName} ${toFaDigits(this._viewYear)}">
          ${Array.from({ length: leading }, () => html`<span></span>`)}
          ${Array.from({ length }, (_, i) => {
            const day = i + 1
            const gregorian = gregorianOf(this._calendar, {
              year: this._viewYear,
              month: this._viewMonth,
              day
            })
            const classes = [
              'day',
              sameDay(gregorian, today) ? 'today' : '',
              sameDay(gregorian, this._selected) ? 'selected' : ''
            ]
              .filter(Boolean)
              .join(' ')
            return html`<button
              type="button"
              role="gridcell"
              class=${classes}
              aria-pressed=${sameDay(gregorian, this._selected) ? 'true' : 'false'}
              aria-label=${formatFaDate(this._calendar, {
                year: this._viewYear,
                month: this._viewMonth,
                day
              })}
              @click=${() => this._pickDay(day)}>
              ${toFaDigits(day)}
            </button>`
          })}
        </div>

        ${links
          ? html`<div class="panel" aria-live="polite">
              <div class="panel-heading">تاریخ انتخاب‌شده</div>
              <div class="dates">
                ${links.map(
                  (link) =>
                    html`<span
                      ><span class="label">${link.label}:</span>${formatFaDate(
                        link.key,
                        link.date
                      )}</span
                    >`
                )}
              </div>
              <div class="cards">${links.map((link) => this._card(link))}</div>
              ${this._eventsSection()}
              <div class="hint">
                هر صفحهٔ رویداد فقط با ماه و روز ساخته می‌شود و سال ندارد؛ یک بار نوشته می‌شود و هر
                سال پیدا می‌شود.
              </div>
            </div>`
          : null}
      </div>
    `
  }
}

window.customElements.define('block-tri-calendar-events', BlockTriCalendarEventsElement)
