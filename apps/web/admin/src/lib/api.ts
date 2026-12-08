"use client";
import { createApi } from "@erp/api-client";

/**
 * Same-origin /api/v1 (proxied to the API); the refresh token stays in an httpOnly cookie.
 * X-Client-App gives the back office its own cookie, so signing in on the shop in the same browser
 * (cookies ignore ports, e.g. localhost:3000 and :3001) can't swap the admin session for a customer's.
 */
export const api = createApi({ baseUrl: "/api/v1", platform: "WEB", headers: { "X-Client-App": "admin" } });
export const admin = api.admin;
