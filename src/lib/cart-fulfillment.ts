import {
  CAFE_TIME_ZONE,
  addCafeCalendarDays,
  cafeWallTimeToUtc,
  cafeYmd,
  getCafeZonedParts,
} from "@/lib/cafe-time";

export type FulfillmentMode = "pickup" | "delivery";
export type PickupTimeMode = "asap" | "scheduled";

export type TimeSlot = {
  /** ISO datetime string */
  id: string;
  label: string;
  dayLabel: string;
  timeLabel: string;
};

const DEFAULT_OPEN = 8;
const DEFAULT_CLOSE = 22;
const ASAP_MINUTES = 30;
const SLOT_STEP_MIN = 15;

export const STALE_PICKUP_TIME_ERROR =
  "Выбранное время уже недоступно — выберите другое";

/** Shorten cafe address for the logistics row. */
export const shortPickupLabel = (address: string, brand = "Денисов"): string => {
  const cleaned = String(address || "")
    .replace(/^Санкт-Петербург,?\s*/i, "")
    .trim();
  if (!cleaned) return brand;
  return `${brand} · ${cleaned}`;
};

export const formatScheduledLabel = (iso: string | null): string => {
  if (!iso) return "Выберите время";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Выберите время";

  const now = new Date();
  const slotDay = cafeYmd(date);
  const today = cafeYmd(now);
  const tomorrow = cafeYmd(
    cafeWallTimeToUtc(
      addCafeCalendarDays(now, 1).year,
      addCafeCalendarDays(now, 1).month,
      addCafeCalendarDays(now, 1).day,
      12,
      0,
    ),
  );
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: CAFE_TIME_ZONE,
  });
  if (slotDay === today) return `Сегодня, ${time}`;
  if (slotDay === tomorrow) return `Завтра, ${time}`;
  const day = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: CAFE_TIME_ZONE,
  });
  return `${day}, ${time}`;
};

const parseHourRange = (
  hours: string,
): { openMin: number; closeMin: number } => {
  const match = String(hours || "").match(
    /(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?\s*[–\-—]\s*(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?/,
  );
  if (!match) {
    return { openMin: DEFAULT_OPEN * 60, closeMin: DEFAULT_CLOSE * 60 };
  }
  const openHour = Number(match[1]);
  const openMinute = match[2] ? Number(match[2]) : 0;
  const closeHour = Number(match[3]);
  const closeMinute = match[4] ? Number(match[4]) : 0;
  const openMin = openHour * 60 + openMinute;
  const closeMin = closeHour * 60 + closeMinute;
  if (
    !Number.isFinite(openMin) ||
    !Number.isFinite(closeMin) ||
    openHour > 23 ||
    closeHour > 23 ||
    openMinute > 59 ||
    closeMinute > 59 ||
    openMin >= closeMin
  ) {
    return { openMin: DEFAULT_OPEN * 60, closeMin: DEFAULT_CLOSE * 60 };
  }
  return { openMin, closeMin };
};

const roundUpCafeMinutes = (
  date: Date,
  stepMin: number,
): { year: number; month: number; day: number; minutes: number } => {
  const parts = getCafeZonedParts(date);
  const total = parts.hour * 60 + parts.minute;
  const rounded =
    parts.second > 0 || date.getMilliseconds() > 0
      ? total + 1
      : total;
  const rem = rounded % stepMin;
  const next = rem === 0 ? rounded : rounded + (stepMin - rem);
  if (next < 24 * 60) {
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      minutes: next,
    };
  }
  const tomorrow = addCafeCalendarDays(date, 1);
  return {
    year: tomorrow.year,
    month: tomorrow.month,
    day: tomorrow.day,
    minutes: 0,
  };
};

const dayLabelFor = (
  year: number,
  month: number,
  day: number,
  now: Date,
): string => {
  const slotDay = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (slotDay === cafeYmd(now)) return "Сегодня";
  const tomorrow = addCafeCalendarDays(now, 1);
  const tomorrowDay = `${tomorrow.year}-${String(tomorrow.month).padStart(2, "0")}-${String(tomorrow.day).padStart(2, "0")}`;
  if (slotDay === tomorrowDay) return "Завтра";
  return cafeWallTimeToUtc(year, month, day, 12, 0).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: CAFE_TIME_ZONE,
  });
};

const buildDaySlots = (
  year: number,
  month: number,
  day: number,
  openMin: number,
  closeMin: number,
  earliestMs: number,
  now: Date,
): TimeSlot[] => {
  const slots: TimeSlot[] = [];
  const dayLabel = dayLabelFor(year, month, day, now);

  for (let minutes = openMin; minutes < closeMin; minutes += SLOT_STEP_MIN) {
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const instant = cafeWallTimeToUtc(year, month, day, hour, minute);
    if (instant.getTime() < earliestMs) continue;
    const timeLabel = instant.toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: CAFE_TIME_ZONE,
    });
    slots.push({
      id: instant.toISOString(),
      label: `${dayLabel}, ${timeLabel}`,
      dayLabel,
      timeLabel,
    });
  }
  return slots;
};

/** Generate pickup time slots for today + tomorrow within cafe hours (Moscow). */
export const buildPickupTimeSlots = (
  hours: string,
  now: Date = new Date(),
): TimeSlot[] => {
  const { openMin, closeMin } = parseHourRange(hours);
  const earliest = new Date(now.getTime() + ASAP_MINUTES * 60_000);
  const rounded = roundUpCafeMinutes(earliest, SLOT_STEP_MIN);
  const earliestMs = cafeWallTimeToUtc(
    rounded.year,
    rounded.month,
    rounded.day,
    Math.floor(rounded.minutes / 60),
    rounded.minutes % 60,
  ).getTime();

  const today = getCafeZonedParts(now);
  const tomorrow = addCafeCalendarDays(now, 1);
  return [
    ...buildDaySlots(
      today.year,
      today.month,
      today.day,
      openMin,
      closeMin,
      earliestMs,
      now,
    ),
    ...buildDaySlots(
      tomorrow.year,
      tomorrow.month,
      tomorrow.day,
      openMin,
      closeMin,
      earliestMs,
      now,
    ),
  ];
};

export const isScheduledPickupAvailable = (
  iso: string | null | undefined,
  hours: string,
  now: Date = new Date(),
): boolean => {
  if (!iso) return false;
  const scheduled = new Date(iso);
  if (Number.isNaN(scheduled.getTime())) return false;
  const target = scheduled.getTime();
  return buildPickupTimeSlots(hours, now).some(
    (slot) => new Date(slot.id).getTime() === target,
  );
};

export const ASAP_LABEL = "Как можно скорее";

/** True when the cafe is open right now (hours are Moscow wall clock). */
export const isCafeOpenNow = (hours: string, now: Date = new Date()): boolean => {
  const { openMin, closeMin } = parseHourRange(hours);
  const parts = getCafeZonedParts(now);
  const minutes = parts.hour * 60 + parts.minute;
  return minutes >= openMin && minutes < closeMin;
};
export const CHANGE_TIME_LABEL = "Изменить время получения";
