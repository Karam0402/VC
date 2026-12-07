import { Inject, Injectable } from "@nestjs/common";
import type { Branch, BusinessHour, DeliveryTimeSlot } from "@erp/database";
import { deliveryCharge, rupeesToPaise, type DeliveryQuote } from "@erp/shared-types";
import { ENV, type Env } from "../config/env";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { DistanceService } from "./distance.service";
import { addDays, istDate, istDayOfWeek, istInstant, istStartOfDay } from "./time";

export interface SlotView {
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
  extraCharge: string;
  available: boolean;
  reason?: "FULL" | "TOO_SOON" | "CLOSED";
}

/** Branch-level rules for online orders: opening hours, slots, delivery area. */
@Injectable()
export class StoreService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly distance: DistanceService,
  ) {}

  async onlineBranch(): Promise<Branch & { businessHours: BusinessHour[]; deliverySlots: DeliveryTimeSlot[] }> {
    const branch = await this.prisma.branch.findFirst({
      where: { code: this.env.DEFAULT_BRANCH_CODE, deletedAt: null, isActive: true },
      include: { businessHours: true, deliverySlots: { where: { isActive: true }, orderBy: { startsAt: "asc" } } },
    });
    if (!branch) throw new AppException("STORE_UNAVAILABLE", "The store is not taking online orders right now", 503);
    return branch;
  }

  /** Open at `at`? No hours configured = always open (a new store that hasn't set hours yet). */
  isOpen(hours: BusinessHour[], at: Date = new Date()): boolean {
    if (!hours.length) return true;
    const date = istDate(at);
    const day = istDayOfWeek(date);
    return hours.some((h) => h.dayOfWeek === day && !h.isClosed && at >= istInstant(date, h.opensAt) && at < istInstant(date, h.closesAt));
  }

  async holiday(branchId: string, date: string) {
    return this.prisma.branchHoliday.findUnique({ where: { branchId_date: { branchId, date: new Date(`${date}T00:00:00Z`) } } });
  }

  /** Slots for one IST date, with capacity and lead time applied. */
  async slotsFor(branch: Awaited<ReturnType<StoreService["onlineBranch"]>>, date: string, earliest: Date): Promise<SlotView[]> {
    const holiday = await this.holiday(branch.id, date);
    const day = istDayOfWeek(date);
    const closedAllDay = branch.businessHours.length > 0 && !branch.businessHours.some((h) => h.dayOfWeek === day && !h.isClosed);
    const counts = await this.prisma.order.groupBy({
      by: ["deliverySlotId"],
      where: { branchId: branch.id, scheduledFor: { gte: istStartOfDay(date), lt: istStartOfDay(addDays(date, 1)) }, status: { not: "CANCELLED" }, deliverySlotId: { not: null } },
      _count: { _all: true },
    });
    return branch.deliverySlots.map((s) => {
      const base = { id: s.id, label: s.label, startsAt: s.startsAt, endsAt: s.endsAt, extraCharge: s.extraCharge.toFixed(2) };
      if ((holiday && !holiday.acceptPreorders) || closedAllDay) return { ...base, available: false, reason: "CLOSED" as const };
      if (istInstant(date, s.startsAt) < earliest) return { ...base, available: false, reason: "TOO_SOON" as const };
      const used = counts.find((c) => c.deliverySlotId === s.id)?._count._all ?? 0;
      if (s.maxOrders !== null && used >= s.maxOrders) return { ...base, available: false, reason: "FULL" as const };
      return { ...base, available: true };
    });
  }

  /** Distance and charge for delivering `orderValue` (paise) to an address. */
  async deliveryQuote(branch: Branch, address: { latitude: unknown; longitude: unknown; addressLine1: string; city: string; pincode: string }, orderValue: number): Promise<DeliveryQuote & { source?: string }> {
    if (!branch.deliveryEnabled) return { deliverable: false, reason: "OUT_OF_RANGE", message: "Delivery is paused right now. You can choose pickup." };
    if (branch.latitude === null || branch.longitude === null) {
      return { deliverable: false, reason: "OUT_OF_RANGE", message: "Delivery isn't set up yet. You can choose pickup." };
    }
    let to = address.latitude != null && address.longitude != null ? { lat: Number(address.latitude), lng: Number(address.longitude) } : null;
    to ??= await this.distance.geocode(`${address.addressLine1}, ${address.city} ${address.pincode}, India`);
    if (!to) return { deliverable: false, reason: "OUT_OF_RANGE", message: "We couldn't locate this address. Edit it and use your current location, or choose pickup." };
    const { km, source } = await this.distance.km({ lat: Number(branch.latitude), lng: Number(branch.longitude) }, to);
    const rules = await this.prisma.deliveryChargeRule.findMany({ where: { branchId: branch.id, isActive: true } });
    const quote = deliveryCharge({
      distanceKm: km,
      orderValue,
      radiusKm: Number(branch.deliveryRadiusKm),
      rules: rules.map((r) => ({ maxDistanceKm: Number(r.maxDistanceKm), charge: rupeesToPaise(r.charge.toFixed(2)), minOrderValue: rupeesToPaise(r.minOrderValue.toFixed(2)) })),
      freeDeliveryAbove: branch.freeDeliveryAbove ? rupeesToPaise(branch.freeDeliveryAbove.toFixed(2)) : null,
    });
    return { ...quote, source };
  }
}
