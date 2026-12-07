/**
 * Back-office people and business endpoints: staff, roster, attendance, tasks, expenses,
 * reports and the notification centre. Money comes back as decimal strings.
 */
import type { z } from "zod";
import type {
  alertSettingsSchema,
  broadcastSchema,
  createShiftsSchema,
  createStaffSchema,
  expenseSchema,
  markAttendanceSchema,
  taskSchema,
  updateExpenseSchema,
  updateShiftSchema,
  updateStaffSchema,
  updateTaskSchema,
} from "@erp/validation";
import type { HttpClient } from "./client";
import type { PageMeta } from "./types";

type Data<T> = { data: T };
type In<S extends z.ZodType> = z.input<S>;

export interface StaffMember {
  id: string;
  userId: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  employeeCode: string;
  designation: string;
  branch: { id: string; name: string; code: string };
  joiningDate: string | null;
  /** Only for people who can manage staff. */
  monthlySalary: string | null;
  emergencyContact: string | null;
  active: boolean;
  lastLoginAt: string | null;
  roles: Array<{ roleId: string; code: string; name: string; branch: { id: string; name: string } | null }>;
}

export type ShiftStatus = "SCHEDULED" | "STARTED" | "COMPLETED" | "MISSED" | "CANCELLED";
export interface Shift {
  id: string;
  staff: { id: string; name: string | null; designation: string };
  name: string | null;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  status: ShiftStatus;
  notes: string | null;
}

export type AttendanceStatus = "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE" | "HOLIDAY";
export interface AttendanceDay {
  date: string;
  status: AttendanceStatus | null;
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number | null;
  shift: { start: string; end: string } | null;
  late: boolean;
  notes: string | null;
  marked: boolean;
}
export interface AttendanceRow {
  staff: { id: string; name: string | null; designation: string };
  days: AttendanceDay[];
  summary: { present: number; absent: number; leave: number; late: number; workedMinutes: number };
}

export type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE" | "CANCELLED";
export type TaskPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export interface StaffTask {
  id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: string | null;
  overdue: boolean;
  completedAt: string | null;
  assignee: { id: string; name: string | null } | null;
  createdBy: string | null;
  createdAt: string;
}

export interface MyDay {
  today: string;
  staff: { id: string; designation: string; employeeCode: string };
  attendance: { date: string; status: AttendanceStatus; checkIn: string | null; checkOut: string | null; workedMinutes: number | null } | null;
  canCheckIn: boolean;
  canCheckOut: boolean;
  shifts: Array<{ id: string; date: string; name: string | null; startTime: string; endTime: string; status: ShiftStatus }>;
  tasks: StaffTask[];
  work: { productionToday: number | null; kitchenOpen: number | null; tillOpen: string | null };
}

export type ExpenseMethod = "CASH" | "UPI" | "CARD" | "NET_BANKING" | "WALLET" | "OTHER";
export interface Expense {
  id: string;
  category: { id: string; name: string };
  amount: string;
  taxAmount: string;
  total: string;
  expenseDate: string;
  method: ExpenseMethod;
  paidTo: string | null;
  reference: string | null;
  notes: string | null;
  receiptUrl: string | null;
  createdAt: string;
}

export type ReportCellType = "text" | "number" | "money" | "percent" | "date";
export type ReportCell = string | number | null;
export interface ReportSection {
  title: string;
  columns: Array<{ key: string; label: string; type: ReportCellType }>;
  rows: Array<Record<string, ReportCell>>;
  totals?: Record<string, ReportCell>;
}
export interface Report {
  key: string;
  title: string;
  from: string;
  to: string;
  groupBy: ReportGroupBy;
  generatedAt: string;
  branch: string | null;
  summary: Array<{ label: string; value: ReportCell; type: ReportCellType; hint?: string }>;
  sections: ReportSection[];
  notes: string[];
}
export type ReportGroupBy = "day" | "week" | "month";
export type ReportFormat = "csv" | "xlsx" | "pdf";
export interface ReportInfo {
  key: string;
  title: string;
  description: string;
  financial: boolean;
}

export interface AlertSettings {
  lowStock: boolean;
  expiry: boolean;
  production: boolean;
  dailySummary: boolean;
  emailTo: string[];
  pushEnabled: boolean;
}
export type BroadcastAudience = "ALL_CUSTOMERS" | "ORDERED_LAST_30_DAYS" | "NOT_ORDERED_60_DAYS" | "BIRTHDAY_THIS_MONTH";
export interface Broadcast {
  id: string;
  title: string;
  body: string;
  audience: BroadcastAudience;
  audienceLabel: string;
  sentAt: string;
  inbox: number;
  read: number;
  push: { status: string; result: string | null } | null;
}

export function createPeopleApi(http: HttpClient) {
  const unwrap = <T>(p: Promise<Data<T>>) => p.then((r) => r.data);
  const get = <T>(path: string, query?: Record<string, string | number | undefined>) => unwrap(http.request<Data<T>>(path, { query }));
  const send = <T>(method: "POST" | "PATCH" | "PUT", path: string, body: unknown = {}) => unwrap(http.request<Data<T>>(path, { method, body }));

  return {
    staff: {
      list: (query: { q?: string; status?: "active" | "inactive" | "all"; branchId?: string; page?: number; pageSize?: number } = {}) =>
        http.request<{ data: StaffMember[]; meta: PageMeta }>("/staff", { query }),
      get: (id: string) => get<StaffMember>(`/staff/${id}`),
      create: (body: In<typeof createStaffSchema>) => send<StaffMember>("POST", "/staff", body),
      update: (id: string, body: In<typeof updateStaffSchema>) => send<StaffMember>("PATCH", `/staff/${id}`, body),
      deactivate: (id: string) => send<StaffMember>("POST", `/staff/${id}/deactivate`),
      reactivate: (id: string) => send<StaffMember>("POST", `/staff/${id}/reactivate`),
      setPassword: (id: string, password: string) => http.request<void>(`/staff/${id}/password`, { method: "POST", body: { password } }),
      /** Replaces the person's roles (same endpoint as Roles & access). */
      setRoles: (userId: string, roles: Array<{ roleId: string; branchId: string | null }>) => http.request<unknown>(`/users/${userId}/roles`, { method: "PUT", body: { roles } }),
    },
    roster: {
      list: (query: { from: string; to: string; staffId?: string }) => get<Shift[]>("/staff/shifts", query),
      create: (body: In<typeof createShiftsSchema>) => send<Shift[]>("POST", "/staff/shifts", body),
      update: (id: string, body: In<typeof updateShiftSchema>) => send<Shift>("PATCH", `/staff/shifts/${id}`, body),
      remove: (id: string) => http.request<void>(`/staff/shifts/${id}`, { method: "DELETE" }),
    },
    attendance: {
      grid: (query: { from: string; to: string; staffId?: string }) => http.request<{ data: AttendanceRow[]; meta: { days: string[] } }>("/staff/attendance", { query }),
      mark: (body: In<typeof markAttendanceSchema>) => send<AttendanceRow[]>("PUT", "/staff/attendance", body),
    },
    tasks: {
      list: (query: { status?: "OPEN" | TaskStatus; assigneeId?: string; q?: string; page?: number; pageSize?: number } = {}) =>
        http.request<{ data: StaffTask[]; meta: PageMeta }>("/staff/tasks", { query }),
      create: (body: In<typeof taskSchema>) => send<StaffTask>("POST", "/staff/tasks", body),
      update: (id: string, body: In<typeof updateTaskSchema>) => send<StaffTask>("PATCH", `/staff/tasks/${id}`, body),
    },
    myDay: {
      get: () => get<MyDay>("/staff/me/dashboard"),
      checkIn: () => send<MyDay>("POST", "/staff/attendance/check-in"),
      checkOut: () => send<MyDay>("POST", "/staff/attendance/check-out"),
      setTaskStatus: (id: string, status: "TODO" | "IN_PROGRESS" | "DONE") => send<MyDay>("POST", `/staff/me/tasks/${id}/status`, { status }),
    },
    expenses: {
      categories: () => get<Array<{ id: string; name: string }>>("/expense-categories"),
      addCategory: (name: string) => send<{ id: string; name: string }>("POST", "/expense-categories", { name }),
      list: (query: { from?: string; to?: string; categoryId?: string; q?: string; page?: number; pageSize?: number } = {}) =>
        http.request<{ data: Expense[]; meta: PageMeta & { total: string } }>("/expenses", { query }),
      create: (body: In<typeof expenseSchema>) => send<Expense>("POST", "/expenses", body),
      update: (id: string, body: In<typeof updateExpenseSchema>) => send<Expense>("PATCH", `/expenses/${id}`, body),
      remove: (id: string) => http.request<void>(`/expenses/${id}`, { method: "DELETE" }),
    },
    reports: {
      list: () => http.request<{ data: ReportInfo[]; meta: { canExport: boolean } }>("/reports"),
      get: (key: string, query: { from: string; to: string; groupBy?: ReportGroupBy }) => get<Report>(`/reports/${key}`, query),
      download: (key: string, query: { from: string; to: string; groupBy?: ReportGroupBy; format: ReportFormat }) => http.blob(`/reports/${key}`, { query }),
    },
    notificationCentre: {
      settings: () => get<AlertSettings>("/notifications/settings"),
      saveSettings: (body: In<typeof alertSettingsSchema>) => send<AlertSettings>("PUT", "/notifications/settings", body),
      runAlerts: () => send<{ lowStock: number; expiry: number; production: number; dailySummary: number }>("POST", "/notifications/alerts/run"),
      audience: (audience: BroadcastAudience) => get<{ audience: BroadcastAudience; label: string; customers: number; withApp: number }>(`/notifications/audience/${audience}`),
      broadcast: (body: In<typeof broadcastSchema>) => send<{ id: string; recipients: number; channels: string[] }>("POST", "/notifications/broadcast", body),
      history: (page = 1) => http.request<{ data: Broadcast[]; meta: PageMeta }>("/notifications/broadcasts", { query: { page } }),
    },
  };
}
