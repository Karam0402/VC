import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { E2E } from "../playwright.config";

export const API = `http://localhost:${E2E.apiPort}/api/v1`;

export async function apiCall<T = unknown>(path: string, init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", "X-Client-Platform": "ANDROID", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

export const OWNER = { email: "owner@e2e.local", password: "OwnerPass1" };

export async function login(email: string, password: string): Promise<string> {
  const r = await apiCall<{ data: { accessToken: string } }>("/auth/login", { body: { email, password } });
  return r.data.accessToken;
}

export async function signIn(page: Page, email = OWNER.email, password = OWNER.password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByTestId("staff-name").waitFor();
}

export interface Fixture {
  customer: { id: string; email: string; password: string; name: string };
  orderId: string;
  orderNumber: string;
  productId: string;
}

export function fixture(): Fixture {
  return JSON.parse(readFileSync("e2e/.fixture.json", "utf8")) as Fixture;
}
