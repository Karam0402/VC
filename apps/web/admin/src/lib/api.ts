"use client";
import { createApi } from "@erp/api-client";

/** Same-origin /api/v1 (proxied to the API); the refresh token stays in an httpOnly cookie. */
export const api = createApi({ baseUrl: "/api/v1", platform: "WEB" });
export const admin = api.admin;
