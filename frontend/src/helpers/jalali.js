/**
 * Jalali (Persian) calendar helpers, built on `Intl` rather than on Temporal's calendar support.
 *
 * Temporal's non-ISO calendars are not yet reliable everywhere: the polyfill that stands in for
 * browsers without native Temporal converts one way only and mis-renders the other, so a date
 * picker built on it would draw a different month in Safari than in Chrome. `Intl` has no such
 * split — every browser's ICU knows the Persian calendar — so everything here is `Intl` plus
 * arithmetic on UTC milliseconds, and the same code path runs in every browser.
 *
 * The conversions go through Gregorian instants: a Jalali date is found by estimating from
 * Farvardin 1 (March 19–22 of `year + 621`) and stepping until `Intl` agrees, which is a handful
 * of steps because the estimate is never more than a couple of days out. Month lengths are fixed
 * except Esfand's, and that falls out of the same arithmetic rather than a leap-year table.
 */

const DAY_MS = 86400000

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

/**
 * Persian and Arabic digits written as Latin ones, so text somebody typed can be parsed.
 *
 * @param {string} text
 * @returns {string}
 */
export function toLatinDigits(text) {
  return String(text).replace(/[۰-۹٠-٩]/g, (digit) => {
    const persian = PERSIAN_DIGITS.indexOf(digit)
    return persian >= 0 ? String(persian) : String(ARABIC_DIGITS.indexOf(digit))
  })
}

/** Whether a locale's calendar is the Persian one, e.g. `fa-IR`. Cached per locale. */
const persianCalendarCache = new Map()
export function isPersianCalendar(locale) {
  if (!locale) {
    return false
  }
  let result = persianCalendarCache.get(locale)
  if (result === undefined) {
    try {
      result = new Intl.DateTimeFormat(locale).resolvedOptions().calendar === 'persian'
    } catch {
      result = false
    }
    persianCalendarCache.set(locale, result)
  }
  return result
}

/** The numeric-date formatter for a locale and zone, built once and kept. */
const jalaliFormatters = new Map()
function jalaliFormatterFor(locale, timeZone) {
  const key = `${locale}|${timeZone}`
  let format = jalaliFormatters.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone
    })
    jalaliFormatters.set(key, format)
  }
  return format
}

/**
 * The Jalali year, month and day of a Gregorian instant.
 *
 * @param {number} ms Epoch milliseconds.
 * @param {string} locale A Persian-calendar locale, e.g. `fa-IR`.
 * @param {string} timeZone The zone the day is read in.
 * @returns {{ year: number, month: number, day: number }}
 */
export function jalaliOf(ms, locale, timeZone = 'UTC') {
  const parts = jalaliFormatterFor(locale, timeZone).formatToParts(new Date(ms))
  const part = (type) => Number(toLatinDigits(parts.find((p) => p.type === type)?.value ?? '0'))
  return { year: part('year'), month: part('month'), day: part('day') }
}

/** Fixed lengths of Jalali months 1–11; Esfand (12) is 29 or 30 and comes from the arithmetic. */
const MONTH_LENGTHS = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30]

/**
 * The Gregorian instant (UTC midnight) of a Jalali date.
 *
 * @param {number} year Jalali year.
 * @param {number} month Jalali month, 1–12.
 * @param {number} day Jalali day of month.
 * @param {string} locale A Persian-calendar locale, e.g. `fa-IR`.
 * @returns {number} Epoch milliseconds.
 */
export function gregorianOfJalali(year, month, day, locale) {
  const dayOfYear = MONTH_LENGTHS.slice(0, month - 1).reduce((sum, len) => sum + len, 0) + day
  let ms = Date.UTC(year + 621, 2, 20) + (dayOfYear - 1) * DAY_MS
  for (let step = 0; step < 10; step++) {
    const found = jalaliOf(ms, locale)
    if (found.year === year && found.month === month && found.day === day) {
      return ms
    }
    const before =
      found.year < year ||
      (found.year === year && (found.month < month || (found.month === month && found.day < day)))
    ms += before ? DAY_MS : -DAY_MS
  }
  return ms
}

/**
 * How many days a Jalali month has.
 *
 * @param {number} year Jalali year.
 * @param {number} month Jalali month, 1–12.
 * @param {string} locale A Persian-calendar locale, e.g. `fa-IR`.
 * @returns {number}
 */
export function daysInJalaliMonth(year, month, locale) {
  const start = gregorianOfJalali(year, month, 1, locale)
  const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1]
  return Math.round((gregorianOfJalali(nextYear, nextMonth, 1, locale) - start) / DAY_MS)
}

/**
 * The first day of the week for a locale, as `Date.getUTCDay()` counts it (0 = Sunday).
 *
 * From `Intl.Locale.weekInfo` where the browser has it, Monday otherwise — which is the
 * Gregorian grid's own start, so a locale without week info keeps the calendar it had.
 *
 * @param {string} locale
 * @returns {number} 0–6
 */
export function firstDayOfWeek(locale) {
  try {
    const first = new Intl.Locale(locale).weekInfo?.firstDay
    if (typeof first === 'number') {
      return first % 7
    }
  } catch {
    // -> A locale code the browser does not accept as a language tag
  }
  return 1
}

/**
 * A locale tag with a numbering system forced on it, for a reader who wants Latin digits in a
 * locale that defaults to Persian ones (or the reverse).
 *
 * @param {string} locale
 * @param {string} numberingSystem `latn`, `arabext`, or empty for the locale's own.
 * @returns {string}
 */
export function withNumbering(locale, numberingSystem) {
  if (!locale || !numberingSystem) {
    return locale
  }
  try {
    return new Intl.Locale(locale, { numberingSystem }).toString()
  } catch {
    return locale
  }
}
