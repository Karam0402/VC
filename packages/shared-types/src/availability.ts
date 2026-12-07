/**
 * "Can this product be ordered right now?" Shared by the API (authoritative)
 * and the apps (to grey out items). Times are branch-local "HH:mm"; the shop
 * runs in IST (UTC+05:30) unless another offset is passed.
 */
export interface AvailabilityRule {
  dayOfWeek: number | null; // 0 = Sunday, null = every day
  isAvailable: boolean;
  availableFrom: string | null;
  availableTo: string | null;
}

export interface AvailabilityInput {
  isActive: boolean;
  channelEnabled: boolean; // availableOnline or availableInPos, depending on the caller
  rules: AvailabilityRule[];
  outOfStockUntil: Date | null;
  now: Date;
  utcOffsetMinutes?: number;
}

export type AvailabilityReason = "INACTIVE" | "CHANNEL_DISABLED" | "SOLD_OUT" | "NOT_TODAY" | "OUTSIDE_HOURS";

export type AvailabilityResult = { available: true } | { available: false; reason: AvailabilityReason; availableAgainAt?: Date };

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function localClock(now: Date, utcOffsetMinutes = 330): { dayOfWeek: number; minutes: number } {
  const local = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  return { dayOfWeek: local.getUTCDay(), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

/** A day-specific rule overrides the every-day rule. No rule means always available. */
export function effectiveRule(rules: AvailabilityRule[], dayOfWeek: number): AvailabilityRule | undefined {
  return rules.find((r) => r.dayOfWeek === dayOfWeek) ?? rules.find((r) => r.dayOfWeek === null);
}

export function isWithinWindow(minutes: number, from: string, to: string): boolean {
  const start = toMinutes(from);
  const end = toMinutes(to);
  if (start === end) return true; // full day
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end; // crosses midnight
}

export function checkAvailability(input: AvailabilityInput): AvailabilityResult {
  if (!input.isActive) return { available: false, reason: "INACTIVE" };
  if (!input.channelEnabled) return { available: false, reason: "CHANNEL_DISABLED" };
  if (input.outOfStockUntil && input.outOfStockUntil > input.now) {
    return { available: false, reason: "SOLD_OUT", availableAgainAt: input.outOfStockUntil };
  }
  const { dayOfWeek, minutes } = localClock(input.now, input.utcOffsetMinutes);
  const rule = effectiveRule(input.rules, dayOfWeek);
  if (!rule) return { available: true };
  if (!rule.isAvailable) return { available: false, reason: "NOT_TODAY" };
  if (rule.availableFrom && rule.availableTo && !isWithinWindow(minutes, rule.availableFrom, rule.availableTo)) {
    return { available: false, reason: "OUTSIDE_HOURS" };
  }
  return { available: true };
}
