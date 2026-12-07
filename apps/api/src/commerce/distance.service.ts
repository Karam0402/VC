import { Inject, Injectable, Logger } from "@nestjs/common";
import { haversineKm } from "@erp/shared-types";
import { ENV, type Env } from "../config/env";

export interface LatLng {
  lat: number;
  lng: number;
}

/** Road distance with Google Distance Matrix when configured, else straight line × 1.3 (typical city detour). */
@Injectable()
export class DistanceService {
  private readonly logger = new Logger("Distance");
  static readonly DETOUR_FACTOR = 1.3;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async km(from: LatLng, to: LatLng): Promise<{ km: number; source: "google" | "estimate" }> {
    if (this.env.GOOGLE_MAPS_SERVER_KEY) {
      try {
        const url = new URL("https://maps.googleapis.com/maps/api/distancematrix/json");
        url.searchParams.set("origins", `${from.lat},${from.lng}`);
        url.searchParams.set("destinations", `${to.lat},${to.lng}`);
        url.searchParams.set("mode", "driving");
        url.searchParams.set("key", this.env.GOOGLE_MAPS_SERVER_KEY);
        const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
        const json = (await res.json()) as { rows?: Array<{ elements?: Array<{ status: string; distance?: { value: number } }> }> };
        const el = json.rows?.[0]?.elements?.[0];
        if (el?.status === "OK" && el.distance) return { km: Math.round(el.distance.value / 10) / 100, source: "google" };
      } catch (e) {
        this.logger.warn(`Distance Matrix failed, using estimate: ${(e as Error).message}`);
      }
    }
    return { km: Math.round(haversineKm(from, to) * DistanceService.DETOUR_FACTOR * 100) / 100, source: "estimate" };
  }

  /** Address text → coordinates (Google Geocoding). Null when not configured or not found. */
  async geocode(address: string): Promise<LatLng | null> {
    if (!this.env.GOOGLE_MAPS_SERVER_KEY) return null;
    try {
      const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      url.searchParams.set("address", address);
      url.searchParams.set("region", "in");
      url.searchParams.set("key", this.env.GOOGLE_MAPS_SERVER_KEY);
      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      const json = (await res.json()) as { results?: Array<{ geometry: { location: LatLng } }> };
      return json.results?.[0]?.geometry.location ?? null;
    } catch {
      return null;
    }
  }
}
