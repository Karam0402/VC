import { readFileSync } from "node:fs";
import { E2E } from "../playwright.config";

export const API = `http://localhost:${E2E.apiPort}/api/v1`;

export async function apiCall<T = unknown>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", "X-Client-Platform": "ANDROID", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function ownerToken(): Promise<string> {
  const r = await apiCall<{ data: { accessToken: string } }>("/auth/login", { body: { email: "owner@e2e.local", password: "OwnerPass1" } });
  return r.data.accessToken;
}

export function randomPhone(): string {
  return `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

/** The console SMS provider logs "OTP for +9198765*****10 (LOGIN): 123456". */
export async function otpFor(phone: string): Promise<string> {
  const masked = `+91${phone.slice(0, 2)}*****${phone.slice(-2)}`; // matches the provider's masking of +91XXXXXXXXXX
  for (let i = 0; i < 40; i++) {
    const lines = readFileSync(E2E.apiLog, "utf8").split("\n").filter((l) => l.includes(`OTP for ${masked}`));
    const m = lines.length ? /: (\d{6})/.exec(lines.at(-1)!) : null;
    if (m) return m[1]!;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No OTP logged for ${phone}`);
}

/** A customer with an email + password, created through the API (fast path for tests that aren't about sign-in). */
export async function createCustomer() {
  const phone = randomPhone();
  const email = `c${Date.now()}${Math.floor(Math.random() * 1000)}@e2e.local`;
  const password = "Customer1pass";
  await apiCall("/auth/register", { body: { fullName: "Riya Sharma", email, phone, password } });
  return { phone, email, password };
}

export interface Catalogue {
  cakeSlug: string;
  cakeId: string;
  samosaSlug: string;
  customCakeSlug: string;
  bakeryCategorySlug: string;
}

export function catalogue(): Catalogue {
  return JSON.parse(readFileSync("e2e/.catalogue.json", "utf8")) as Catalogue;
}
