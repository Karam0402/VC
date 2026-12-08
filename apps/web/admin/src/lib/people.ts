"use client";
import { api } from "./api";

/** People and business endpoints: staff, roster, attendance, tasks, expenses, reports, notifications. */
export const staff = api.staff;
export const roster = api.roster;
export const attendance = api.attendance;
export const tasks = api.tasks;
export const myDay = api.myDay;
export const expenses = api.expenses;
export const reports = api.reports;
export const notificationCentre = api.notificationCentre;

/** Monday of the IST week containing `date` (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Mon 8 Dec" for a YYYY-MM-DD day. */
export function dayLabel(date: string, withMonth = true): string {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", ...(withMonth ? { month: "short" } : {}), timeZone: "Asia/Kolkata" });
}

export function hours(minutes: number | null | undefined): string {
  if (!minutes) return "0h";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const ATTENDANCE_LABEL: Record<string, string> = { PRESENT: "Present", ABSENT: "Absent", HALF_DAY: "Half day", LEAVE: "Leave", HOLIDAY: "Holiday" };
export const ATTENDANCE_TONE: Record<string, "green" | "red" | "amber" | "stone" | "brand"> = { PRESENT: "green", ABSENT: "red", HALF_DAY: "amber", LEAVE: "brand", HOLIDAY: "stone" };
export const TASK_STATUS_LABEL: Record<string, string> = { TODO: "To do", IN_PROGRESS: "In progress", DONE: "Done", CANCELLED: "Cancelled" };
export const PRIORITY_LABEL: Record<string, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };
export const METHOD_LABEL: Record<string, string> = { CASH: "Cash", UPI: "UPI", CARD: "Card", NET_BANKING: "Bank transfer", WALLET: "Wallet", OTHER: "Other" };
