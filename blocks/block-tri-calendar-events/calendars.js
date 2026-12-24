/**
 * Tri-calendar arithmetic for `block-tri-calendar-events` — Jalali (Persian), Gregorian and
 * Hijri (Umm al-Qura), with no external dependency.
 *
 * Dates are plain `{ year, month, day }` integer objects everywhere here: no `Date` parsing of
 * ISO strings, no time zones. A Gregorian date is the canonical form; the other two calendars are
 * read off a UTC-midnight instant through `Intl`, whose ICU data carries the Persian calendar and
 * the Umm al-Qura Hijri calendar in every browser that can run a Wiki.js block. Going the other
 * way — a Jalali or Hijri date back to Gregorian — starts from an arithmetic estimate (Farvardin 1
 * falls on March 19–22; a Hijri year is 354 or 355 days from the tabular epoch) and steps one day
 * at a time until `Intl` agrees, which is a handful of steps because an estimate is never more
 * than a couple of days out. Month lengths fall out of the same arithmetic: the distance between
 * the firsts of two neighbouring months, so Esfand's 29/30 and a Hijri month's 29/30 need no
 * leap-year table of their own.
 *
 * This mirrors `frontend/src/helpers/jalali.js` in the wiki itself, extended to the Hijri
 * calendar the same way. Numbers that come back out of `Intl` are read with Latin digits forced
 * on, so the parts are plain integers whatever the reader's locale writes.
 */

const DAY_MS = 86400000

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

/** The digits of `value` written in Persian ones, for a Persian-first UI. */
export function toFaDigits(value) {
  return String(value).replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)])
}

/** Persian and Arabic digits written as Latin ones, so text from `Intl` can be read as a number. */
export function toLatinDigits(text) {
  return String(text).replace(/[۰-۹٠-٩]/g, (digit) => {
    const persian = PERSIAN_DIGITS.indexOf(digit)
    return persian >= 0 ? String(persian) : String(ARABIC_DIGITS.indexOf(digit))
  })
}

/** Two digits, zero-padded — the `MM` and `DD` of an event path, always Latin. */
export function pad2(value) {
  return String(value).padStart(2, '0')
}

/** Month names in Persian, per calendar, month 1 first. */
export const MONTH_NAMES = {
  jalali: [
    'فروردین',
    'اردیبهشت',
    'خرداد',
    'تیر',
    'مرداد',
    'شهریور',
    'مهر',
    'آبان',
    'آذر',
    'دی',
    'بهمن',
    'اسفند'
  ],
  gregorian: [
    'ژانویه',
    'فوریه',
    'مارس',
    'آوریل',
    'مه',
    'ژوئن',
    'ژوئیه',
    'اوت',
    'سپتامبر',
    'اکتبر',
    'نوامبر',
    'دسامبر'
  ],
  hijri: [
    'محرم',
    'صفر',
    'ربیع‌الاول',
    'ربیع‌الثانی',
    'جمادی‌الاول',
    'جمادی‌الثانی',
    'رجب',
    'شعبان',
    'رمضان',
    'شوال',
    'ذی‌القعده',
    'ذی‌الحجه'
  ]
}

/** Weekday names in Persian, indexed the way `Date.getUTCDay()` counts: 0 = Sunday … 6 = Saturday. */
export const WEEKDAY_NAMES_FA = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
  'شنبه'
]

/**
 * The `Intl` tags that read a calendar's parts back as Latin-digit integers, best first. The
 * Hijri chain falls back from Umm al-Qura to the tabular Islamic calendars only where a runtime
 * lacks the Umm al-Qura data; anywhere current it resolves to Umm al-Qura itself.
 */
const PARSE_TAGS = {
  jalali: ['fa-IR-u-ca-persian-nu-latn'],
  hijri: [
    'en-u-ca-islamic-umalqura-nu-latn',
    'en-u-ca-islamic-nu-latn',
    'en-u-ca-islamic-civil-nu-latn'
  ]
}

/** The numeric formatter for a calendar, built once and kept. */
const formatters = new Map()
function formatterFor(calendar) {
  let format = formatters.get(calendar)
  if (format) {
    return format
  }
  for (const tag of PARSE_TAGS[calendar] ?? []) {
    try {
      const candidate = new Intl.DateTimeFormat(tag, {
        timeZone: 'UTC',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric'
      })
      const resolved = candidate.resolvedOptions().calendar
      const wanted = calendar === 'jalali' ? resolved === 'persian' : resolved?.startsWith('islamic')
      if (wanted) {
        format = candidate
        break
      }
    } catch {
      // -> A tag this runtime's ICU does not know; the next one in the chain is tried
    }
  }
  if (!format) {
    throw new Error(`This browser has no ${calendar} calendar to convert with.`)
  }
  formatters.set(calendar, format)
  return format
}

/** UTC midnight of a Gregorian `{ year, month, day }`, as epoch milliseconds. */
function utcMs({ year, month, day }) {
  return Date.UTC(year, month - 1, day)
}

/** The Gregorian `{ year, month, day }` of an instant at UTC midnight. */
function gregorianOfMs(ms) {
  const date = new Date(ms)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

function compareYmd(a, b) {
  return a.year - b.year || a.month - b.month || a.day - b.day
}

/**
 * The date in `calendar` that a Gregorian date falls on.
 *
 * @param {'jalali' | 'gregorian' | 'hijri'} calendar
 * @param {{ year: number, month: number, day: number }} gregorian
 * @returns {{ year: number, month: number, day: number }}
 */
export function calendarOf(calendar, gregorian) {
  if (calendar === 'gregorian') {
    return { ...gregorian }
  }
  const parts = formatterFor(calendar).formatToParts(new Date(utcMs(gregorian)))
  const part = (type) => Number(toLatinDigits(parts.find((p) => p.type === type)?.value ?? '0'))
  return { year: part('year'), month: part('month'), day: part('day') }
}

/** Fixed lengths of Jalali months 1–11; Esfand (12) is 29 or 30 and comes from the stepping. */
const JALALI_MONTH_LENGTHS = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30]

/** The Gregorian instant a Jalali or Hijri date is estimated to fall on, within a few days. */
function estimateMs(calendar, { year, month, day }) {
  if (calendar === 'jalali') {
    const dayOfYear =
      JALALI_MONTH_LENGTHS.slice(0, month - 1).reduce((sum, len) => sum + len, 0) + day
    // -> Farvardin 1 of `year` is March 19–22 of `year + 621`; March 20 is never more than two out
    return Date.UTC(year + 621, 2, 20) + (dayOfYear - 1) * DAY_MS
  }
  // -> Tabular Hijri: months alternate 30/29 from Muharram, leap years by the 30-year cycle
  const dayOfYear = 29 * (month - 1) + Math.floor(month / 2) + day
  const daysBeforeYear = 354 * (year - 1) + Math.floor((3 + 11 * year) / 30)
  const epoch = Date.UTC(622, 6, 16) // -> 1 Muharram 1 AH, to within the stepping's reach
  return epoch + (daysBeforeYear + dayOfYear - 1) * DAY_MS
}

/**
 * The Gregorian date a date in `calendar` falls on.
 *
 * @param {'jalali' | 'gregorian' | 'hijri'} calendar
 * @param {{ year: number, month: number, day: number }} date The date in that calendar.
 * @returns {{ year: number, month: number, day: number }} A Gregorian date.
 */
export function gregorianOf(calendar, date) {
  if (calendar === 'gregorian') {
    return { ...date }
  }
  let ms = estimateMs(calendar, date)
  for (let step = 0; step < 800; step++) {
    const found = calendarOf(calendar, gregorianOfMs(ms))
    const order = compareYmd(found, date)
    if (order === 0) {
      return gregorianOfMs(ms)
    }
    ms += order < 0 ? DAY_MS : -DAY_MS
  }
  return gregorianOfMs(ms)
}

/**
 * How many days a month has, from the distance between the firsts of it and the next — the
 * conversion library's own answer, with no leap table to keep in step with it.
 */
export function daysInMonth(calendar, year, month) {
  const first = utcMs(gregorianOf(calendar, { year, month, day: 1 }))
  const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1]
  const next = utcMs(gregorianOf(calendar, { year: nextYear, month: nextMonth, day: 1 }))
  return Math.round((next - first) / DAY_MS)
}

/**
 * The first day of the week for a calendar's grid, as `Date.getUTCDay()` counts it (0 = Sunday):
 * Saturday for the Jalali and Hijri grids, Monday for the Gregorian — each locale's own first day
 * where the runtime reports one.
 */
const FIRST_DAY_FALLBACK = { jalali: 6, hijri: 6, gregorian: 1 }
const FIRST_DAY_TAGS = { jalali: 'fa-IR', hijri: 'ar', gregorian: 'en-GB' }
export function firstDayOfWeek(calendar) {
  try {
    const first = new Intl.Locale(FIRST_DAY_TAGS[calendar]).weekInfo?.firstDay
    if (typeof first === 'number') {
      return first % 7
    }
  } catch {
    // -> A locale code the browser does not accept as a language tag
  }
  return FIRST_DAY_FALLBACK[calendar] ?? 1
}

/** A year/month moved by whole months, rolling over the year either way. */
export function addMonths({ year, month }, delta) {
  const total = year * 12 + (month - 1) + delta
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 }
}

/** A date written out in Persian: its day and year in Persian digits, its month by name. */
export function formatFaDate(calendar, { year, month, day }) {
  return `${toFaDigits(day)} ${MONTH_NAMES[calendar][month - 1]} ${toFaDigits(year)}`
}

/**
 * Where an event page lives: under `basePath`, by calendar and zero-padded month/day — and never
 * the year, so one page serves the same day in every year. Slashes around the base are trimmed,
 * and an empty base puts the calendar at the site root.
 *
 * No leading slash: the caller adds the locale prefix the site's URLs carry, which the page path
 * on the server never has.
 */
export function eventPath(basePath, calendar, { month, day }) {
  const base = String(basePath ?? '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
  return `${base ? `${base}/` : ''}${calendar}/${pad2(month)}/${pad2(day)}`
}
