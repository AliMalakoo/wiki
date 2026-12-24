/**
 * Jalali (Persian) calendar helpers, built on `Intl` rather than on Temporal's calendar support.
 *
 * The frontend carries the same helpers in `frontend/src/helpers/jalali.js` for the date picker;
 * the two are kept alike because the picker and the record parser both need the conversion and
 * neither side can import the other's file. Everything here is `Intl` plus arithmetic on UTC
 * milliseconds: a Jalali date is found by estimating from Farvardin 1 (March 19–22 of
 * `year + 621`) and stepping until `Intl` agrees, which is a handful of steps because the
 * estimate is never more than a couple of days out. Month lengths are fixed except Esfand's,
 * and that falls out of the same arithmetic rather than a leap-year table.
 */

const DAY_MS = 86400000

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

/**
 * Persian and Arabic digits written as Latin ones, so text somebody typed can be parsed.
 *
 * @param text
 */
export function toLatinDigits(text: string): string {
  return String(text).replace(/[۰-۹٠-٩]/g, (digit) => {
    const persian = PERSIAN_DIGITS.indexOf(digit)
    return persian >= 0 ? String(persian) : String(ARABIC_DIGITS.indexOf(digit))
  })
}

/** Whether a locale's calendar is the Persian one, e.g. `fa-IR`. Cached per locale. */
const persianCalendarCache = new Map<string, boolean>()
export function isPersianCalendar(locale: string | undefined): boolean {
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
const jalaliFormatters = new Map<string, Intl.DateTimeFormat>()
function jalaliFormatterFor(locale: string, timeZone: string): Intl.DateTimeFormat {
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
 * @param ms Epoch milliseconds.
 * @param locale A Persian-calendar locale, e.g. `fa-IR`.
 * @param timeZone The zone the day is read in.
 */
export function jalaliOf(
  ms: number,
  locale: string,
  timeZone = 'UTC'
): { year: number; month: number; day: number } {
  const parts = jalaliFormatterFor(locale, timeZone).formatToParts(new Date(ms))
  const part = (type: string) =>
    Number(toLatinDigits(parts.find((p) => p.type === type)?.value ?? '0'))
  return { year: part('year'), month: part('month'), day: part('day') }
}

/** Fixed lengths of Jalali months 1–11; Esfand (12) is 29 or 30 and comes from the arithmetic. */
const MONTH_LENGTHS = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30]

/**
 * The Gregorian instant (UTC midnight) of a Jalali date.
 *
 * @param year Jalali year.
 * @param month Jalali month, 1–12.
 * @param day Jalali day of month.
 * @param locale A Persian-calendar locale, e.g. `fa-IR`.
 * @returns Epoch milliseconds.
 */
export function gregorianOfJalali(year: number, month: number, day: number, locale: string): number {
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
 * @param year Jalali year.
 * @param month Jalali month, 1–12.
 * @param locale A Persian-calendar locale, e.g. `fa-IR`.
 */
export function daysInJalaliMonth(year: number, month: number, locale: string): number {
  const start = gregorianOfJalali(year, month, 1, locale)
  const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1]
  return Math.round((gregorianOfJalali(nextYear, nextMonth, 1, locale) - start) / DAY_MS)
}
