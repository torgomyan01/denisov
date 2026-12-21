export const CAFE_TIME_ZONE = "Europe/Moscow";

export type CafeZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const partNumber = (
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number => Number(parts.find((part) => part.type === type)?.value ?? "0");

export const getCafeZonedParts = (
  date: Date,
  timeZone: string = CAFE_TIME_ZONE,
): CafeZonedParts => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  return {
    year: partNumber(parts, "year"),
    month: partNumber(parts, "month"),
    day: partNumber(parts, "day"),
    hour: partNumber(parts, "hour") % 24,
    minute: partNumber(parts, "minute"),
    second: partNumber(parts, "second"),
  };
};

const cafeOffsetMs = (date: Date, timeZone: string): number => {
  const parts = getCafeZonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - date.getTime();
};

/** Convert a cafe-local wall clock into the matching UTC instant. */
export const cafeWallTimeToUtc = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string = CAFE_TIME_ZONE,
): Date => {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const firstPass = new Date(
    utcGuess - cafeOffsetMs(new Date(utcGuess), timeZone),
  );
  return new Date(utcGuess - cafeOffsetMs(firstPass, timeZone));
};

export const cafeYmd = (
  date: Date,
  timeZone: string = CAFE_TIME_ZONE,
): string => {
  const parts = getCafeZonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
};

export const addCafeCalendarDays = (
  date: Date,
  days: number,
  timeZone: string = CAFE_TIME_ZONE,
): CafeZonedParts => {
  const parts = getCafeZonedParts(date, timeZone);
  const shifted = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0, 0),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
};

/** iiko completeBefore is restaurant-local time without a zone suffix. */
export const formatCafeDateTimeForIiko = (
  date: Date,
  timeZone: string = CAFE_TIME_ZONE,
): string => {
  const parts = getCafeZonedParts(date, timeZone);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return (
    `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ` +
    `${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}.000`
  );
};

export const parseHmToMinutes = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
};

export const cafeStartOfDay = (
  date: Date,
  timeZone: string = CAFE_TIME_ZONE,
): Date => {
  const parts = getCafeZonedParts(date, timeZone);
  return cafeWallTimeToUtc(parts.year, parts.month, parts.day, 0, 0, timeZone);
};

export const cafeEndOfDay = (
  date: Date,
  timeZone: string = CAFE_TIME_ZONE,
): Date => {
  const next = addCafeCalendarDays(date, 1, timeZone);
  return new Date(
    cafeWallTimeToUtc(next.year, next.month, next.day, 0, 0, timeZone).getTime() -
      1,
  );
};

/** Parse `YYYY-MM-DD` as a Moscow calendar day (noon, to stay inside the day). */
export const parseCafeYmd = (ymd: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const noon = cafeWallTimeToUtc(year, month, day, 12, 0);
  if (cafeYmd(noon) !== `${match[1]}-${match[2]}-${match[3]}`) return null;
  return noon;
};
