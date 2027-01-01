/** Calendar helpers. The tracker day always follows Europe/Madrid. */

export const TZ = "Europe/Madrid";

const isoFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayISO(now = new Date()) {
  return isoFmt.format(now);
}

export function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export function addDays(iso, n) {
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function compareISO(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function weekdayMon0(iso) {
  const { y, m, d } = parseISO(iso);
  const utc = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (utc + 6) % 7;
}

export function startOfYear(year) {
  return `${year}-01-01`;
}

export function endOfYear(year) {
  return `${year}-12-31`;
}

export function yearOf(iso) {
  return Number(iso.slice(0, 4));
}

export function formatLong(iso) {
  const { y, m, d } = parseISO(iso);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const text = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatShort(iso) {
  const { y, m, d } = parseISO(iso);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

export function formatMonth(year, monthIndex) {
  const date = new Date(Date.UTC(year, monthIndex, 1, 12));
  return new Intl.DateTimeFormat("es-ES", {
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

export function nowStamp(now = new Date()) {
  return now.toISOString();
}

export function yearGrid(year) {
  const first = startOfYear(year);
  const last = endOfYear(year);
  const start = addDays(first, -weekdayMon0(first));
  const end = addDays(last, 6 - weekdayMon0(last));
  const weeks = [];
  for (let day = start; day <= end; day = addDays(day, 7)) {
    const week = [];
    for (let i = 0; i < 7; i++) week.push(addDays(day, i));
    weeks.push(week);
  }
  return weeks;
}

export const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
