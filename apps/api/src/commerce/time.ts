/** IST helpers. India has no daylight saving, so a fixed +05:30 offset is exact. */
export const IST_OFFSET_MIN = 330;

/** "2026-12-07" for the IST calendar day containing `at`. */
export function istDate(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** IST wall-clock date + "HH:mm" → instant. */
export function istInstant(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

/** 0 = Sunday, for an IST calendar date. */
export function istDayOfWeek(date: string): number {
  return new Date(`${date}T12:00:00+05:30`).getUTCDay();
}

export function istStartOfDay(date: string): Date {
  return istInstant(date, "00:00");
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
