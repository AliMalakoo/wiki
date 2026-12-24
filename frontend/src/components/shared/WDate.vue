<template>
  <div
    class="w-date inline-block rounded p-3"
    :class="bordered ? 'border border-black/12 dark:border-white/15' : ''"
    role="group"
    :aria-label="ariaLabel">
    <div class="mb-2 flex items-center justify-between gap-2">
      <w-btn
        flat
        dense
        round
        :icon="prevIcon"
        :aria-label="'Previous month'"
        @click="shiftMonth(-1)" />
      <div class="text-body2 font-medium">{{ monthLabel }}</div>
      <w-btn flat dense round :icon="nextIcon" :aria-label="'Next month'" @click="shiftMonth(1)" />
    </div>

    <div class="grid grid-cols-7 gap-0.5" role="grid">
      <div
        v-for="d of weekdayLabels"
        :key="d"
        class="text-center text-caption text-black/54 dark:text-white/60"
        aria-hidden="true">
        {{ d }}
      </div>
      <!--
        A blank cell per leading weekday, so the first of the month lands under its own column.
        `aria-hidden` because an empty grid cell announces as nothing useful.
      -->
      <div v-for="n of leadingBlanks" :key="`b${n}`" aria-hidden="true" />
      <button
        v-for="day of daysInMonth"
        :key="day"
        type="button"
        class="w-date__day flex h-8 cursor-pointer items-center justify-center text-body2 transition-colors"
        :class="dayClasses(day)"
        :aria-pressed="String(isSelected(day))"
        :aria-label="labelFor(day)"
        @click="pick(day)">
        {{ dayText(day) }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import WBtn from './WBtn.vue'
import {
  daysInJalaliMonth,
  firstDayOfWeek,
  gregorianOfJalali,
  isPersianCalendar,
  jalaliOf,
  withNumbering
} from '@/helpers/jalali'
import { useUserStore } from '@/stores/user'

/** The interface's locale, so month names and day labels are written in the reader's language. */
const { locale } = useI18n({ useScope: 'global' })
const userStore = useUserStore()

/**
 * The locale as drawn: the reader's numbering-system preference forced onto it, so a picker opened
 * by somebody who reads Latin digits in a Persian-calendar locale draws Latin day numbers, and the
 * month names keep the locale's own calendar either way.
 */
const displayLocale = computed(() => withNumbering(locale.value, userStore.numberingSystem))

/**
 * Calendar for picking a single date, or a date range with `range`.
 *
 * The model is an ISO `YYYY-MM-DD` string, or for a range `{ from, to }` of them -- the same shape
 * the caller already stores, so nothing around it changes.
 *
 * Simplification: the calendar this replaces also did months/years navigation views, multiple
 * selection, event markers, min/max limits and its own title bar. The one caller picks a publishing
 * window, so this is a month grid with range selection and nothing else.
 *
 * Dates are handled as plain `YYYY-MM-DD` strings throughout. A calendar day is a civil date with
 * no time zone, and routing it through `Date` is what makes pickers hand back the previous day for
 * users west of UTC.
 *
 * Where the interface's locale uses the Persian calendar (`fa-IR`), the grid is drawn in Jalali
 * months -- the anchor, the month lengths and the weekday of the 1st are all Jalali, and the week
 * starts on the locale's own first day (Saturday) -- while the model stays Gregorian ISO, so a
 * picked day is converted back on the way out. See `helpers/jalali.js` for why the conversion is
 * `Intl`'s and not Temporal's.
 */
const props = defineProps({
  /** `'YYYY-MM-DD'`, or `{ from, to }` when `range`. */
  modelValue: {
    type: [String, Object],
    default: null
  },
  /** Select a start and an end rather than a single day. */
  range: {
    type: Boolean,
    default: false
  },
  bordered: {
    type: Boolean,
    default: false
  },
  ariaLabel: {
    type: String,
    default: 'Choose a date'
  }
})

const emit = defineEmits(['update:modelValue'])

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const DAY_MS = 86400000

/** `YYYY-MM-DD` for a year/month/day triple, zero-padded. */
function iso(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** `YYYY-MM-DD` for an instant at UTC midnight. */
function isoOf(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

const selectedFrom = computed(() =>
  props.range ? (props.modelValue?.from ?? null) : (props.modelValue ?? null)
)
const selectedTo = computed(() => (props.range ? (props.modelValue?.to ?? null) : null))

/** Whether the grid is drawn in Jalali months. */
const persian = computed(() => isPersianCalendar(displayLocale.value))

/** The month on screen, in the calendar on screen. Starts on the selection, or today. */
function anchorFor(isoDate) {
  if (isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number)
    if (persian.value) {
      const jalali = jalaliOf(Date.UTC(y, m - 1, d), displayLocale.value)
      return { year: jalali.year, month: jalali.month }
    }
    return { year: y, month: m }
  }
  const today = Temporal.Now.plainDateISO()
  if (persian.value) {
    const jalali = jalaliOf(Date.UTC(today.year, today.month - 1, today.day), displayLocale.value)
    return { year: jalali.year, month: jalali.month }
  }
  return { year: today.year, month: today.month }
}

const anchor = ref(anchorFor(selectedFrom.value))

/** A locale (or digits) change redraws the grid in the new calendar, on the same selection. */
watch(displayLocale, () => {
  anchor.value = anchorFor(selectedFrom.value)
})

const monthStart = computed(() =>
  Temporal.PlainDate.from({ year: anchor.value.year, month: anchor.value.month, day: 1 })
)

/** The Gregorian instant (UTC midnight) of the 1st of the month on screen, Jalali months only. */
const monthStartMs = computed(() =>
  persian.value ? gregorianOfJalali(anchor.value.year, anchor.value.month, 1, displayLocale.value) : null
)

const daysInMonth = computed(() =>
  persian.value
    ? daysInJalaliMonth(anchor.value.year, anchor.value.month, displayLocale.value)
    : monthStart.value.daysInMonth
)

/** How many blanks precede the 1st, so it lands under its own column. */
const leadingBlanks = computed(() => {
  if (persian.value) {
    const weekday = new Date(monthStartMs.value).getUTCDay()
    return (weekday - firstDayOfWeek(displayLocale.value) + 7) % 7
  }
  /** `dayOfWeek` is 1 (Monday) to 7 (Sunday). */
  return monthStart.value.dayOfWeek - 1
})

const monthLabel = computed(() =>
  persian.value
    ? new Intl.DateTimeFormat(displayLocale.value, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(monthStartMs.value))
    : monthStart.value.toLocaleString(displayLocale.value, { month: 'long', year: 'numeric' })
)

/** Weekday names from the locale's own first day; the Gregorian grid keeps its two-letter set. */
const weekdayLabels = computed(() => {
  if (!persian.value) {
    return WEEKDAYS
  }
  /** 2026-12-26 is a Saturday; walk a week from the locale's first day. */
  const saturday = Date.UTC(2026, 11, 26)
  const start = saturday + ((firstDayOfWeek(displayLocale.value) - 6 + 7) % 7) * DAY_MS
  const format = new Intl.DateTimeFormat(displayLocale.value, { weekday: 'short', timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(start + i * DAY_MS)))
})

/** Back and forward point the way the reader reads. */
const prevIcon = computed(() => (persian.value ? 'mdi:chevron-right' : 'mdi:chevron-left'))
const nextIcon = computed(() => (persian.value ? 'mdi:chevron-left' : 'mdi:chevron-right'))

function shiftMonth(delta) {
  if (persian.value) {
    const total = anchor.value.year * 12 + (anchor.value.month - 1) + delta
    anchor.value = { year: Math.floor(total / 12), month: (total % 12) + 1 }
    return
  }
  const next = monthStart.value.add({ months: delta })
  anchor.value = { year: next.year, month: next.month }
}

function dateOf(day) {
  if (persian.value) {
    return isoOf(monthStartMs.value + (day - 1) * DAY_MS)
  }
  return iso(anchor.value.year, anchor.value.month, day)
}

function labelFor(day) {
  if (persian.value) {
    return new Intl.DateTimeFormat(displayLocale.value, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(monthStartMs.value + (day - 1) * DAY_MS)
    )
  }
  return monthStart.value.with({ day }).toLocaleString(displayLocale.value, { dateStyle: 'long' })
}

/** A day number in the locale's digits. */
function dayText(day) {
  return new Intl.NumberFormat(displayLocale.value).format(day)
}

function isSelected(day) {
  const d = dateOf(day)
  return d === selectedFrom.value || d === selectedTo.value
}

/** Strictly inside the range -- the ends are drawn as the selected caps instead. */
function isInRange(day) {
  if (!props.range || !selectedFrom.value || !selectedTo.value) {
    return false
  }
  const d = dateOf(day)
  return d > selectedFrom.value && d < selectedTo.value
}

function dayClasses(day) {
  if (isSelected(day)) {
    return 'rounded bg-primary text-white'
  }
  if (isInRange(day)) {
    return 'bg-primary/15'
  }
  return 'rounded hover:bg-black/8 dark:hover:bg-white/14'
}

/**
 * Range selection is the usual two-click cycle: the first click starts a new range, the second
 * closes it, and a second click before the first date reverses the pair rather than rejecting it.
 */
function pick(day) {
  const d = dateOf(day)
  if (!props.range) {
    emit('update:modelValue', d)
    return
  }
  const { from, to } = props.modelValue ?? {}
  if (!from || to) {
    emit('update:modelValue', { from: d, to: null })
    return
  }
  emit('update:modelValue', d < from ? { from: d, to: from } : { from, to: d })
}
</script>
