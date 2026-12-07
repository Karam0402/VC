import { z } from "zod";
import { email, indianMobile, moneyString, pagination, password, patchOf, timeOfDay } from "./common";

const isoDate = z.iso.date();
const optionalText = (max: number) => z.string().trim().max(max).optional();

// ------------------------------------------------------------------- staff

/** A new staff account: sign-in details, job details and roles. The owner shares the first password in person. */
export const createStaffSchema = z
  .object({
    fullName: z.string().trim().min(2).max(80),
    email: email.optional(),
    phone: indianMobile.optional(),
    password,
    branchId: z.uuid(),
    designation: z.string().trim().min(2).max(60),
    joiningDate: isoDate.optional(),
    monthlySalary: moneyString.optional(),
    emergencyContact: optionalText(80),
    roles: z
      .array(z.object({ roleId: z.uuid(), branchId: z.uuid().nullable().default(null) }))
      .min(1, "Give at least one role")
      .max(20),
  })
  .refine((v) => v.email || v.phone, { path: ["email"], message: "Enter an email or a mobile number to sign in with" });

export const updateStaffSchema = patchOf(
  z.object({
    fullName: z.string().trim().min(2).max(80),
    email: email.nullable(),
    phone: indianMobile.nullable(),
    branchId: z.uuid(),
    designation: z.string().trim().min(2).max(60),
    joiningDate: isoDate.nullable(),
    monthlySalary: moneyString.nullable(),
    emergencyContact: z.string().trim().max(80).nullable(),
  }),
);

export const staffQuerySchema = pagination.extend({
  branchId: z.uuid().optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

export const setStaffPasswordSchema = z.object({ password });

// ------------------------------------------------------------------ roster

/** Add the same shift for several people on several days (a week's roster in one go). */
export const createShiftsSchema = z
  .object({
    staffIds: z.array(z.uuid()).min(1).max(100),
    dates: z.array(isoDate).min(1).max(31),
    name: z.string().trim().max(40).optional(),
    startTime: timeOfDay,
    endTime: timeOfDay,
    notes: optionalText(200),
  })
  .refine((v) => v.startTime !== v.endTime, { path: ["endTime"], message: "The shift must end at a different time" });

export const updateShiftSchema = patchOf(
  z.object({
    name: z.string().trim().max(40).nullable(),
    date: isoDate,
    startTime: timeOfDay,
    endTime: timeOfDay,
    notes: z.string().trim().max(200).nullable(),
    status: z.enum(["SCHEDULED", "CANCELLED"]),
  }),
);

export const rosterQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  staffId: z.uuid().optional(),
});

// -------------------------------------------------------------- attendance

export const markAttendanceSchema = z.object({
  staffId: z.uuid(),
  date: isoDate,
  status: z.enum(["PRESENT", "ABSENT", "HALF_DAY", "LEAVE", "HOLIDAY"]),
  checkIn: timeOfDay.optional(),
  checkOut: timeOfDay.optional(),
  notes: optionalText(200),
});

export const attendanceQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  staffId: z.uuid().optional(),
});

// ------------------------------------------------------------------- tasks

export const taskSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: optionalText(1000),
  assigneeId: z.uuid().nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  dueAt: z.iso.datetime({ offset: true }).optional(),
});
export const updateTaskSchema = patchOf(taskSchema).extend({ status: z.enum(["TODO", "IN_PROGRESS", "DONE", "CANCELLED"]).optional() });
export const taskStatusSchema = z.object({ status: z.enum(["TODO", "IN_PROGRESS", "DONE"]) });
export const taskQuerySchema = pagination.extend({
  status: z.enum(["OPEN", "TODO", "IN_PROGRESS", "DONE", "CANCELLED"]).optional(),
  assigneeId: z.uuid().optional(),
});

// ---------------------------------------------------------------- expenses

export const expenseSchema = z.object({
  categoryId: z.uuid(),
  amount: moneyString.refine((v) => Number(v) > 0, "Must be more than 0"),
  taxAmount: moneyString.default("0"),
  expenseDate: isoDate,
  method: z.enum(["CASH", "UPI", "CARD", "NET_BANKING", "WALLET", "OTHER"]),
  paidTo: optionalText(120),
  reference: optionalText(60),
  notes: optionalText(500),
  receiptUrl: z.url().max(500).optional(),
});
export const updateExpenseSchema = patchOf(expenseSchema);
export const expenseQuerySchema = pagination.extend({
  from: isoDate.optional(),
  to: isoDate.optional(),
  categoryId: z.uuid().optional(),
});
export const expenseCategorySchema = z.object({ name: z.string().trim().min(2).max(60) });

// ----------------------------------------------------------------- reports

export const reportQuerySchema = z
  .object({
    from: isoDate,
    to: isoDate,
    groupBy: z.enum(["day", "week", "month"]).default("day"),
    format: z.enum(["json", "csv", "xlsx", "pdf"]).default("json"),
  })
  .refine((v) => v.from <= v.to, { path: ["from"], message: "The start date must be before the end date" })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, { path: ["to"], message: "Choose a range of a year or less" });

// ----------------------------------------------------------- notifications

export const broadcastSchema = z.object({
  title: z.string().trim().min(3).max(65),
  body: z.string().trim().min(3).max(240),
  audience: z.enum(["ALL_CUSTOMERS", "ORDERED_LAST_30_DAYS", "NOT_ORDERED_60_DAYS", "BIRTHDAY_THIS_MONTH"]),
  channels: z.array(z.enum(["IN_APP", "PUSH"])).min(1),
  /** A page inside the app, e.g. /products/plum-cake. Outside links are not allowed in announcements. */
  link: z
    .string()
    .trim()
    .max(200)
    .regex(/^\/(?![/\\])[\w\-./?=&%#]*$/, "Use a page of your shop, starting with /")
    .optional(),
});

export const alertSettingsSchema = patchOf(
  z.object({
    lowStock: z.boolean(),
    expiry: z.boolean(),
    production: z.boolean(),
    dailySummary: z.boolean(),
    emailTo: z.array(email).max(10),
  }),
);
