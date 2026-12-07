import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { attendanceQuerySchema, createShiftsSchema, markAttendanceSchema, rosterQuerySchema, taskQuerySchema, taskSchema, taskStatusSchema, updateShiftSchema, updateTaskSchema } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { branchFor } from "../inventory/branch";

/** Minutes after the shift start that still count as on time. */
const GRACE_MINUTES = 10;

/** India date (YYYY-MM-DD) of an instant. */
export const istDate = (d = new Date()) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
/** "2026-12-08" + "09:30" → that moment in India. */
const at = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
const dbDate = (date: string) => new Date(`${date}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hhmm = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(11, 16) : null);

/** Shift times for a day; an end time before the start means the shift runs past midnight. */
function shiftWindow(date: string, start: string, end: string) {
  const startsAt = at(date, start);
  let endsAt = at(date, end);
  if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 86_400_000);
  return { startsAt, endsAt };
}

type ShiftRow = Prisma.StaffShiftGetPayload<{ include: { staff: { select: { id: true; designation: true; user: { select: { fullName: true } } } } } }>;

/** Rota, attendance, tasks and each person's own day. */
@ApiTags("staff")
@UserTypes("STAFF", "ADMIN")
@Controller("staff")
export class WorkController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async me(auth: AuthContext) {
    const s = await this.prisma.staffProfile.findUnique({ where: { userId: auth.userId }, select: { id: true, branchId: true, isActive: true, designation: true, employeeCode: true } });
    if (!s || !s.isActive) throw AppException.forbidden("You don't have a staff profile yet. Ask the owner to add you under Staff.", "NO_STAFF_PROFILE");
    return s;
  }

  private presentShift(s: ShiftRow) {
    return { id: s.id, staff: { id: s.staff.id, name: s.staff.user.fullName, designation: s.staff.designation }, name: s.name, date: istDate(s.startsAt), startTime: hhmm(s.startsAt), endTime: hhmm(s.endsAt), startsAt: s.startsAt, endsAt: s.endsAt, status: s.status, notes: s.notes };
  }

  // ------------------------------------------------------------------ roster

  @Get("shifts")
  @RequirePermissions(PERMISSIONS.STAFF_VIEW)
  @ApiZodQuery(rosterQuerySchema)
  async shifts(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(rosterQuerySchema)) q: z.infer<typeof rosterQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const rows = await this.prisma.staffShift.findMany({
      where: { branchId, startsAt: { gte: at(q.from, "00:00"), lt: new Date(at(q.to, "00:00").getTime() + 86_400_000) }, ...(q.staffId ? { staffId: q.staffId } : {}) },
      include: { staff: { select: { id: true, designation: true, user: { select: { fullName: true } } } } },
      orderBy: [{ startsAt: "asc" }],
    });
    return { data: rows.map((s) => this.presentShift(s)) };
  }

  @Post("shifts")
  @RequirePermissions(PERMISSIONS.SHIFTS_MANAGE)
  @ApiZodBody(createShiftsSchema)
  async addShifts(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(createShiftsSchema)) b: z.infer<typeof createShiftsSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const staff = await this.prisma.staffProfile.findMany({ where: { id: { in: b.staffIds }, isActive: true, deletedAt: null }, select: { id: true, user: { select: { fullName: true } } } });
    if (staff.length !== new Set(b.staffIds).size) throw AppException.validation([{ path: "staffIds", message: "Someone in the list isn't an active staff member" }]);
    const rows = b.staffIds.flatMap((staffId) => b.dates.map((date) => ({ staffId, branchId, name: b.name ?? null, notes: b.notes ?? null, ...shiftWindow(date, b.startTime, b.endTime) })));
    // Nobody works two overlapping shifts.
    const clash = await this.prisma.staffShift.findFirst({
      where: { status: { not: "CANCELLED" }, OR: rows.map((r) => ({ staffId: r.staffId, startsAt: { lt: r.endsAt }, endsAt: { gt: r.startsAt } })) },
      include: { staff: { select: { user: { select: { fullName: true } } } } },
    });
    if (clash) throw AppException.conflict("SHIFT_CLASH", `${clash.staff.user.fullName ?? "Someone"} already has a shift on ${istDate(clash.startsAt)} from ${hhmm(clash.startsAt)} to ${hhmm(clash.endsAt)}`);
    await this.prisma.staffShift.createMany({ data: rows });
    await this.audit.log({ actorId: auth.userId, branchId, action: "shift.create", entityType: "staff_shift", after: { staff: b.staffIds.length, dates: b.dates, startTime: b.startTime, endTime: b.endTime } });
    return this.shifts(auth, { from: [...b.dates].sort()[0]!, to: [...b.dates].sort().at(-1)! });
  }

  @Patch("shifts/:id")
  @RequirePermissions(PERMISSIONS.SHIFTS_MANAGE)
  @ApiZodBody(updateShiftSchema)
  async updateShift(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateShiftSchema)) b: z.infer<typeof updateShiftSchema>) {
    const s = await this.prisma.staffShift.findUnique({ where: { id } });
    if (!s) throw AppException.notFound("Shift");
    if (s.status === "STARTED" || s.status === "COMPLETED") throw AppException.conflict("SHIFT_STARTED", "This shift has already started");
    const date = b.date ?? istDate(s.startsAt);
    const win = b.date || b.startTime || b.endTime ? shiftWindow(date, b.startTime ?? hhmm(s.startsAt)!, b.endTime ?? hhmm(s.endsAt)!) : null;
    if (win) {
      const clash = await this.prisma.staffShift.findFirst({ where: { id: { not: id }, staffId: s.staffId, status: { not: "CANCELLED" }, startsAt: { lt: win.endsAt }, endsAt: { gt: win.startsAt } } });
      if (clash) throw AppException.conflict("SHIFT_CLASH", `They already have a shift from ${hhmm(clash.startsAt)} to ${hhmm(clash.endsAt)} that day`);
    }
    await this.prisma.staffShift.update({ where: { id }, data: { ...(win ?? {}), ...(b.name !== undefined ? { name: b.name } : {}), ...(b.notes !== undefined ? { notes: b.notes } : {}), ...(b.status ? { status: b.status } : {}) } });
    await this.audit.log({ actorId: auth.userId, action: "shift.update", entityType: "staff_shift", entityId: id, after: b });
    const row = await this.prisma.staffShift.findUniqueOrThrow({ where: { id }, include: { staff: { select: { id: true, designation: true, user: { select: { fullName: true } } } } } });
    return { data: this.presentShift(row) };
  }

  @Delete("shifts/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.SHIFTS_MANAGE)
  async removeShift(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.prisma.staffShift.deleteMany({ where: { id, status: "SCHEDULED", attendance: { none: {} } } });
    if (n.count !== 1) throw AppException.conflict("SHIFT_STARTED", "Only a shift that hasn't started can be removed. Cancel it instead.");
    await this.audit.log({ actorId: auth.userId, action: "shift.delete", entityType: "staff_shift", entityId: id });
  }

  // -------------------------------------------------------------- attendance

  private async todaysShift(staffId: string, now: Date) {
    // The shift that is on now, or the next one today, or the last one that started today.
    return this.prisma.staffShift.findFirst({
      where: { staffId, status: { in: ["SCHEDULED", "STARTED"] }, startsAt: { lte: new Date(now.getTime() + 3 * 3_600_000) }, endsAt: { gte: new Date(now.getTime() - 3_600_000) } },
      orderBy: { startsAt: "asc" },
    });
  }

  @Post("attendance/check-in")
  @HttpCode(HttpStatus.OK)
  async checkIn(@CurrentUser() auth: AuthContext) {
    const me = await this.me(auth);
    const now = new Date();
    const today = istDate(now);
    const existing = await this.prisma.staffAttendance.findUnique({ where: { staffId_date: { staffId: me.id, date: dbDate(today) } } });
    if (existing?.checkInAt) throw AppException.conflict("ALREADY_CHECKED_IN", `You checked in at ${hhmm(existing.checkInAt)}`);
    const shift = await this.todaysShift(me.id, now);
    await this.prisma.$transaction(async (tx) => {
      await tx.staffAttendance.upsert({
        where: { staffId_date: { staffId: me.id, date: dbDate(today) } },
        create: { staffId: me.id, branchId: shift?.branchId ?? me.branchId, shiftId: shift?.id ?? null, date: dbDate(today), status: "PRESENT", checkInAt: now },
        update: { status: "PRESENT", checkInAt: now, shiftId: shift?.id ?? null },
      });
      if (shift) await tx.staffShift.update({ where: { id: shift.id }, data: { status: "STARTED" } });
    });
    return this.myDay(auth);
  }

  @Post("attendance/check-out")
  @HttpCode(HttpStatus.OK)
  async checkOut(@CurrentUser() auth: AuthContext) {
    const me = await this.me(auth);
    const now = new Date();
    // Night shifts check out the next morning: look at today's and yesterday's record.
    const rec = await this.prisma.staffAttendance.findFirst({ where: { staffId: me.id, checkInAt: { not: null }, checkOutAt: null, date: { in: [dbDate(istDate(now)), dbDate(istDate(new Date(now.getTime() - 86_400_000)))] } }, orderBy: { date: "desc" } });
    if (!rec) throw AppException.conflict("NOT_CHECKED_IN", "You haven't checked in");
    const worked = Math.max(0, Math.round((now.getTime() - rec.checkInAt!.getTime()) / 60_000));
    await this.prisma.$transaction(async (tx) => {
      await tx.staffAttendance.update({ where: { id: rec.id }, data: { checkOutAt: now, workedMinutes: worked, status: worked < 4 * 60 ? "HALF_DAY" : "PRESENT" } });
      if (rec.shiftId) await tx.staffShift.update({ where: { id: rec.shiftId }, data: { status: "COMPLETED" } });
    });
    return this.myDay(auth);
  }

  @Get("attendance")
  @RequirePermissions(PERMISSIONS.STAFF_VIEW)
  @ApiZodQuery(attendanceQuerySchema)
  async attendance(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(attendanceQuerySchema)) q: z.infer<typeof attendanceQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const [rows, shifts, staff] = await Promise.all([
      this.prisma.staffAttendance.findMany({ where: { branchId, date: { gte: dbDate(q.from), lte: dbDate(q.to) }, ...(q.staffId ? { staffId: q.staffId } : {}) }, include: { shift: true }, orderBy: [{ date: "asc" }] }),
      this.prisma.staffShift.findMany({ where: { branchId, status: { not: "CANCELLED" }, startsAt: { gte: at(q.from, "00:00"), lt: new Date(at(q.to, "00:00").getTime() + 86_400_000) }, ...(q.staffId ? { staffId: q.staffId } : {}) } }),
      this.prisma.staffProfile.findMany({ where: { deletedAt: null, OR: [{ branchId, isActive: true }, { attendance: { some: { branchId, date: { gte: dbDate(q.from), lte: dbDate(q.to) } } } }], ...(q.staffId ? { id: q.staffId } : {}) }, select: { id: true, designation: true, user: { select: { fullName: true } } }, orderBy: { user: { fullName: "asc" } } }),
    ]);
    const now = new Date();
    const days: string[] = [];
    for (let d = dbDate(q.from); d <= dbDate(q.to); d = new Date(d.getTime() + 86_400_000)) days.push(ymd(d));
    return {
      data: staff.map((s) => {
        const mine = rows.filter((r) => r.staffId === s.id);
        const cells = days.map((day) => {
          const r = mine.find((x) => ymd(x.date) === day);
          const shift = shifts.find((x) => x.staffId === s.id && istDate(x.startsAt) === day);
          const late = !!(r?.checkInAt && shift && r.checkInAt.getTime() > shift.startsAt.getTime() + GRACE_MINUTES * 60_000);
          // A rostered shift that ended with no check-in counts as absent.
          const missed = !r && shift && shift.endsAt < now;
          return { date: day, status: r?.status ?? (missed ? "ABSENT" : null), checkIn: hhmm(r?.checkInAt ?? null), checkOut: hhmm(r?.checkOutAt ?? null), workedMinutes: r?.workedMinutes ?? null, shift: shift ? { start: hhmm(shift.startsAt), end: hhmm(shift.endsAt) } : null, late, notes: r?.notes ?? null, marked: !!r?.markedById };
        });
        const present = cells.filter((c) => c.status === "PRESENT").length + cells.filter((c) => c.status === "HALF_DAY").length / 2;
        return { staff: { id: s.id, name: s.user.fullName, designation: s.designation }, days: cells, summary: { present, absent: cells.filter((c) => c.status === "ABSENT").length, leave: cells.filter((c) => c.status === "LEAVE").length, late: cells.filter((c) => c.late).length, workedMinutes: cells.reduce((m, c) => m + (c.workedMinutes ?? 0), 0) } };
      }),
      meta: { days },
    };
  }

  /** A manager marks or corrects a day (leave, absence, forgotten check-out). */
  @Put("attendance")
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MANAGE)
  @ApiZodBody(markAttendanceSchema)
  async mark(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(markAttendanceSchema)) b: z.infer<typeof markAttendanceSchema>) {
    const staff = await this.prisma.staffProfile.findFirst({ where: { id: b.staffId, deletedAt: null } });
    if (!staff) throw AppException.notFound("Staff member");
    if (b.date > istDate()) throw AppException.validation([{ path: "date", message: "You can't mark a day that hasn't happened yet" }]);
    const working = b.status === "PRESENT" || b.status === "HALF_DAY";
    const checkInAt = working && b.checkIn ? at(b.date, b.checkIn) : null;
    let checkOutAt = working && b.checkOut ? at(b.date, b.checkOut) : null;
    if (checkInAt && checkOutAt && checkOutAt <= checkInAt) checkOutAt = new Date(checkOutAt.getTime() + 86_400_000);
    const worked = checkInAt && checkOutAt ? Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60_000) : null;
    const shift = await this.prisma.staffShift.findFirst({ where: { staffId: b.staffId, status: { not: "CANCELLED" }, startsAt: { gte: at(b.date, "00:00"), lt: new Date(at(b.date, "00:00").getTime() + 86_400_000) } } });
    const me = await this.prisma.staffProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    const before = await this.prisma.staffAttendance.findUnique({ where: { staffId_date: { staffId: b.staffId, date: dbDate(b.date) } } });
    const data = { status: b.status, checkInAt, checkOutAt, workedMinutes: worked, notes: b.notes ?? null, markedById: me?.id ?? auth.userId, shiftId: shift?.id ?? null };
    await this.prisma.staffAttendance.upsert({ where: { staffId_date: { staffId: b.staffId, date: dbDate(b.date) } }, create: { staffId: b.staffId, branchId: shift?.branchId ?? staff.branchId, date: dbDate(b.date), ...data }, update: data });
    if (shift && shift.status === "SCHEDULED" && shift.endsAt < new Date()) await this.prisma.staffShift.update({ where: { id: shift.id }, data: { status: working ? "COMPLETED" : "MISSED" } });
    await this.audit.log({ actorId: auth.userId, action: "attendance.mark", entityType: "staff_attendance", entityId: b.staffId, before: before ? { status: before.status, checkInAt: before.checkInAt, checkOutAt: before.checkOutAt } : undefined, after: b });
    return this.attendance(auth, { from: b.date, to: b.date, staffId: b.staffId });
  }

  // ------------------------------------------------------------------- tasks

  private presentTask(t: Prisma.StaffTaskGetPayload<{ include: { assignee: { select: { id: true; user: { select: { fullName: true } } } }; createdBy: { select: { user: { select: { fullName: true } } } } } }>) {
    return { id: t.id, title: t.title, description: t.description, priority: t.priority, status: t.status, dueAt: t.dueAt, overdue: !!t.dueAt && t.dueAt < new Date() && (t.status === "TODO" || t.status === "IN_PROGRESS"), completedAt: t.completedAt, assignee: t.assignee ? { id: t.assignee.id, name: t.assignee.user.fullName } : null, createdBy: t.createdBy?.user.fullName ?? null, createdAt: t.createdAt };
  }
  private readonly taskInclude = { assignee: { select: { id: true, user: { select: { fullName: true } } } }, createdBy: { select: { user: { select: { fullName: true } } } } } as const;

  @Get("tasks")
  @RequirePermissions(PERMISSIONS.TASKS_MANAGE)
  @ApiZodQuery(taskQuerySchema)
  async tasks(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(taskQuerySchema)) q: z.infer<typeof taskQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.StaffTaskWhereInput = {
      branchId,
      ...(q.status === "OPEN" ? { status: { in: ["TODO", "IN_PROGRESS"] } } : q.status ? { status: q.status } : {}),
      ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
      ...(q.q ? { title: { contains: q.q, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([this.prisma.staffTask.findMany({ where, include: this.taskInclude, orderBy: [{ status: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.staffTask.count({ where })]);
    return { data: rows.map((t) => this.presentTask(t)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Post("tasks")
  @RequirePermissions(PERMISSIONS.TASKS_MANAGE)
  @ApiZodBody(taskSchema)
  async addTask(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(taskSchema)) b: z.infer<typeof taskSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    if (b.assigneeId && !(await this.prisma.staffProfile.findFirst({ where: { id: b.assigneeId, isActive: true } }))) throw AppException.validation([{ path: "assigneeId", message: "Choose an active staff member" }]);
    const creator = await this.prisma.staffProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    const t = await this.prisma.staffTask.create({ data: { branchId, title: b.title, description: b.description ?? null, assigneeId: b.assigneeId ?? null, priority: b.priority, dueAt: b.dueAt ? new Date(b.dueAt) : null, createdById: creator?.id ?? null }, include: this.taskInclude });
    if (t.assigneeId) await this.notifyAssignee(t.assigneeId, t.title, t.id);
    return { data: this.presentTask(t) };
  }

  @Patch("tasks/:id")
  @RequirePermissions(PERMISSIONS.TASKS_MANAGE)
  @ApiZodBody(updateTaskSchema)
  async updateTask(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateTaskSchema)) b: z.infer<typeof updateTaskSchema>) {
    const t = await this.prisma.staffTask.findUnique({ where: { id } });
    if (!t) throw AppException.notFound("Task");
    const u = await this.prisma.staffTask.update({
      where: { id },
      data: {
        ...(b.title !== undefined ? { title: b.title } : {}),
        ...(b.description !== undefined ? { description: b.description || null } : {}),
        ...(b.assigneeId !== undefined ? { assigneeId: b.assigneeId } : {}),
        ...(b.priority !== undefined ? { priority: b.priority } : {}),
        ...(b.dueAt !== undefined ? { dueAt: b.dueAt ? new Date(b.dueAt) : null } : {}),
        ...(b.status !== undefined ? { status: b.status, completedAt: b.status === "DONE" ? (t.completedAt ?? new Date()) : null } : {}),
      },
      include: this.taskInclude,
    });
    if (b.assigneeId && b.assigneeId !== t.assigneeId) await this.notifyAssignee(b.assigneeId, u.title, u.id);
    return { data: this.presentTask(u) };
  }

  private async notifyAssignee(staffId: string, title: string, taskId: string) {
    const s = await this.prisma.staffProfile.findUnique({ where: { id: staffId }, select: { userId: true } });
    if (s) await this.prisma.notification.create({ data: { userId: s.userId, channel: "IN_APP", type: "TASK_ASSIGNED", title: "New task for you", body: title, data: { taskId, link: "/my-day" }, status: "SENT", sentAt: new Date() } });
  }

  @Post("me/tasks/:id/status")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(taskStatusSchema)
  async myTaskStatus(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(taskStatusSchema)) b: z.infer<typeof taskStatusSchema>) {
    const me = await this.me(auth);
    const n = await this.prisma.staffTask.updateMany({ where: { id, assigneeId: me.id, status: { not: "CANCELLED" } }, data: { status: b.status, completedAt: b.status === "DONE" ? new Date() : null } });
    if (n.count !== 1) throw AppException.notFound("Task");
    return this.myDay(auth);
  }

  // ------------------------------------------------------------------ my day

  /** What a staff member needs at the start of their day. */
  @Get("me/dashboard")
  async myDay(@CurrentUser() auth: AuthContext) {
    const me = await this.me(auth);
    const now = new Date();
    const today = istDate(now);
    const branchId = auth.branchId ?? me.branchId;
    const [shifts, record, tasks, production, tickets, till] = await Promise.all([
      this.prisma.staffShift.findMany({ where: { staffId: me.id, status: { not: "CANCELLED" }, startsAt: { gte: at(today, "00:00"), lt: new Date(at(today, "00:00").getTime() + 7 * 86_400_000) } }, orderBy: { startsAt: "asc" }, take: 7 }),
      this.prisma.staffAttendance.findFirst({ where: { staffId: me.id, date: { in: [dbDate(today), dbDate(istDate(new Date(now.getTime() - 86_400_000)))] } }, orderBy: { date: "desc" } }),
      this.prisma.staffTask.findMany({ where: { assigneeId: me.id, OR: [{ status: { in: ["TODO", "IN_PROGRESS"] } }, { status: "DONE", completedAt: { gte: at(today, "00:00") } }] }, include: this.taskInclude, orderBy: [{ status: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }], take: 50 }),
      auth.permissions.has(PERMISSIONS.PRODUCTION_VIEW) ? this.prisma.productionOrder.count({ where: { branchId, scheduledDate: dbDate(today), status: { in: ["PLANNED", "IN_PROGRESS"] } } }) : Promise.resolve(null),
      auth.permissions.has(PERMISSIONS.KITCHEN_VIEW) ? this.prisma.kitchenTicket.count({ where: { branchId, status: { in: ["QUEUED", "IN_PROGRESS"] } } }) : Promise.resolve(null),
      auth.permissions.has(PERMISSIONS.POS_ACCESS) ? this.prisma.posSession.findFirst({ where: { openedById: me.id, status: "OPEN" }, include: { terminal: { select: { name: true } } } }) : Promise.resolve(null),
    ]);
    // Yesterday's record only matters while still checked in (a night shift).
    const att = record && (ymd(record.date) === today || (record.checkInAt && !record.checkOutAt)) ? record : null;
    return {
      data: {
        today,
        staff: { id: me.id, designation: me.designation, employeeCode: me.employeeCode },
        attendance: att ? { date: ymd(att.date), status: att.status, checkIn: hhmm(att.checkInAt), checkOut: hhmm(att.checkOutAt), workedMinutes: att.workedMinutes } : null,
        canCheckIn: !att?.checkInAt,
        canCheckOut: !!att?.checkInAt && !att.checkOutAt,
        shifts: shifts.map((s) => ({ id: s.id, date: istDate(s.startsAt), name: s.name, startTime: hhmm(s.startsAt), endTime: hhmm(s.endsAt), status: s.status })),
        tasks: tasks.map((t) => this.presentTask(t)),
        work: { productionToday: production, kitchenOpen: tickets, tillOpen: till ? till.terminal.name : null },
      },
    };
  }
}
