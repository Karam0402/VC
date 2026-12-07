import { describe, expect, it } from "vitest";
import { checkAvailability, localClock } from "../src/availability";

// 2026-12-07 is a Monday. 04:30 UTC = 10:00 IST.
const at = (iso: string) => new Date(iso);
const base = { isActive: true, channelEnabled: true, rules: [], outOfStockUntil: null };

describe("availability", () => {
  it("uses IST for the local day and time", () => {
    expect(localClock(at("2026-12-07T04:30:00Z"))).toEqual({ dayOfWeek: 1, minutes: 600 });
    expect(localClock(at("2026-12-06T19:00:00Z")).dayOfWeek).toBe(1); // 00:30 IST Monday
  });

  it("is available with no rules", () => {
    expect(checkAvailability({ ...base, now: at("2026-12-07T04:30:00Z") })).toEqual({ available: true });
  });

  it("respects inactive, channel and sold-out flags in that order", () => {
    const now = at("2026-12-07T04:30:00Z");
    expect(checkAvailability({ ...base, isActive: false, now })).toMatchObject({ reason: "INACTIVE" });
    expect(checkAvailability({ ...base, channelEnabled: false, now })).toMatchObject({ reason: "CHANNEL_DISABLED" });
    const until = at("2026-12-07T18:29:00Z");
    expect(checkAvailability({ ...base, outOfStockUntil: until, now })).toEqual({ available: false, reason: "SOLD_OUT", availableAgainAt: until });
    expect(checkAvailability({ ...base, outOfStockUntil: at("2026-12-07T04:00:00Z"), now }).available).toBe(true);
  });

  it("applies time windows (breakfast items)", () => {
    const rules = [{ dayOfWeek: null, isAvailable: true, availableFrom: "07:00", availableTo: "11:00" }];
    expect(checkAvailability({ ...base, rules, now: at("2026-12-07T04:30:00Z") }).available).toBe(true); // 10:00
    expect(checkAvailability({ ...base, rules, now: at("2026-12-07T06:00:00Z") })).toMatchObject({ reason: "OUTSIDE_HOURS" }); // 11:30
  });

  it("supports windows that cross midnight", () => {
    const rules = [{ dayOfWeek: null, isAvailable: true, availableFrom: "22:00", availableTo: "02:00" }];
    expect(checkAvailability({ ...base, rules, now: at("2026-12-07T19:00:00Z") }).available).toBe(true); // 00:30 IST
    expect(checkAvailability({ ...base, rules, now: at("2026-12-07T04:30:00Z") }).available).toBe(false);
  });

  it("lets a day-specific rule override the every-day rule", () => {
    const rules = [
      { dayOfWeek: null, isAvailable: true, availableFrom: null, availableTo: null },
      { dayOfWeek: 1, isAvailable: false, availableFrom: null, availableTo: null },
    ];
    expect(checkAvailability({ ...base, rules, now: at("2026-12-07T04:30:00Z") })).toMatchObject({ reason: "NOT_TODAY" });
    expect(checkAvailability({ ...base, rules, now: at("2026-12-08T04:30:00Z") }).available).toBe(true); // Tuesday
  });
});
