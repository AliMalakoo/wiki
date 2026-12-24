/**
 * The events dataset for `block-tri-calendar-events`: reading, validating and matching the
 * batch-entered occasions a site keeps on one page (by default `events-data`), so the calendar
 * can show, for the selected day, every occasion that falls on it in each calendar.
 *
 * The dataset is one JSON array written by hand on that page — in a fenced code block, so the
 * page reads as data rather than prose:
 *
 * ```json
 * [
 *   { "title": "روز جهانی آب", "type": "جهانی", "weight": 3, "calendar": "jalali",
 *     "month": 1, "day": 3, "occurrence": "۳ فروردین", "path": "/events/jalali/01/03" }
 * ]
 * ```
 *
 * `calendar` says which calendar the occasion is defined in, and `month`/`day` are that
 * calendar's. An occasion matches a selected day when the selected Gregorian date, read in the
 * occasion's own calendar, is that month and day — so each entry is checked against its own
 * calendar only, and a date one calendar does not have every year (Esfand 30 in a common year)
 * simply matches in the years it exists.
 *
 * Everything here is pure — no DOM, no network — so it can be tested on its own. Reading the
 * text out of a rendered page and asking the wiki for it are the component's job; what arrives
 * here is already validated or nothing at all.
 */

import { calendarOf, eventPath, MONTH_NAMES, toFaDigits } from './calendars.js'

/** The occasion kinds a dataset entry can carry, as badges in the panel. */
export const EVENT_TYPES = ['استانی', 'ملی', 'مذهبی', 'جهانی']

/** The calendars an occasion can be defined in, with the label its group is headed by. */
export const EVENT_CALENDARS = [
  { key: 'jalali', label: 'شمسی' },
  { key: 'gregorian', label: 'میلادی' },
  { key: 'hijri', label: 'هجری' }
]

const CALENDAR_KEYS = EVENT_CALENDARS.map(({ key }) => key)

/** The named entities a rendered page escapes its text with, plus numeric references. */
function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/** The text of a rendered page, tags dropped and entities read back — highlighting spans included. */
function renderToText(render) {
  return decodeEntities(
    render
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|pre|tr|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
  )
}

/**
 * One entry of the dataset as the panel shows it, or `null` where the entry cannot be one:
 * an unknown calendar, a month or day that does not exist, or no title to show.
 *
 * Weight is read as the integer it is written as and held between 1 and 5. A missing `path`
 * is rebuilt from the calendar and month/day under the block's base path, which is where the
 * event page lives by the same convention the calendar's own links use.
 */
function normalizeEvent(entry, basePath) {
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const title = String(entry.title ?? '').trim()
  const calendar = String(entry.calendar ?? '').trim().toLowerCase()
  const month = Number(entry.month)
  const day = Number(entry.day)
  if (!title || !CALENDAR_KEYS.includes(calendar)) {
    return null
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return null
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return null
  }
  const weight = Math.min(5, Math.max(1, Math.round(Number(entry.weight)) || 1))
  const type = String(entry.type ?? '').trim()
  const occurrence =
    String(entry.occurrence ?? '').trim() ||
    `${toFaDigits(day)} ${MONTH_NAMES[calendar][month - 1]}`
  const stated = String(entry.path ?? '').trim()
  const path = stated ? stated.replace(/^\/+/, '') : eventPath(basePath, calendar, { month, day })
  return { title, type, weight, calendar, month, day, occurrence, path }
}

/** Every usable entry of a parsed dataset, in the order it was written. */
export function normalizeEvents(data, basePath = 'events') {
  if (!Array.isArray(data)) {
    return []
  }
  return data.map((entry) => normalizeEvent(entry, basePath)).filter(Boolean)
}

/**
 * The dataset inside a rendered page: the JSON array in its code block, read back as text.
 *
 * The longest code block is preferred, since a page that merely mentions the dataset in prose
 * must not be mistaken for the dataset itself; failing that, the page's whole text is searched
 * for an array. Anything that does not parse is an empty dataset, never an exception — a page
 * being edited into shape must not break the calendar showing it.
 */
export function parseEventsData(render, basePath = 'events') {
  if (!render || typeof render !== 'string') {
    return []
  }
  const codes =
    render
      .match(/<code[^>]*>([\s\S]*?)<\/code>/gi)
      ?.map((block) => decodeEntities(block.replace(/<[^>]*>/g, '')))
      .sort((a, b) => b.length - a.length) ?? []
  const candidates = [...codes, renderToText(render)]
  for (const text of candidates) {
    const start = text.indexOf('[')
    const end = text.lastIndexOf(']')
    if (start < 0 || end <= start) {
      continue
    }
    try {
      const events = normalizeEvents(JSON.parse(text.slice(start, end + 1)), basePath)
      if (events.length > 0) {
        return events
      }
    } catch {
      // -> Not the dataset, or not finished being written; the next candidate is tried
    }
  }
  return []
}

/**
 * The occasions that fall on a Gregorian date, grouped by the calendar each is defined in —
 * شمسی first, then میلادی, then هجری — each group heaviest first, so a day's main occasion
 * reads before its footnotes. Groups with nothing in them are left out entirely.
 *
 * @param {Array} events Normalized entries, as `normalizeEvents` returns.
 * @param {{ year: number, month: number, day: number }} gregorian The selected day.
 * @returns {Array<{ key: string, label: string, events: Array }>}
 */
export function matchEventsByCalendar(events, gregorian) {
  if (!events?.length || !gregorian) {
    return []
  }
  const onDay = {
    jalali: calendarOf('jalali', gregorian),
    gregorian,
    hijri: calendarOf('hijri', gregorian)
  }
  const groups = []
  for (const { key, label } of EVENT_CALENDARS) {
    const thatDay = onDay[key]
    const matched = events
      .filter((event) => event.calendar === key && event.month === thatDay.month && event.day === thatDay.day)
      .sort((a, b) => b.weight - a.weight || a.title.localeCompare(b.title, 'fa'))
    if (matched.length > 0) {
      groups.push({ key, label, events: matched })
    }
  }
  return groups
}
