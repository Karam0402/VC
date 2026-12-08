import { Inject, Injectable, Logger } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { UploadSignInput } from "@erp/validation";
import { ENV, type Env } from "../config/env";
import { AppException } from "../common/errors";

const FOLDERS: Record<UploadSignInput["purpose"], string> = {
  PRODUCT_IMAGE: "products",
  CATEGORY_IMAGE: "categories",
  BANNER: "banners",
  CAKE_OPTION: "cake-options",
  CAKE_REFERENCE: "cake-references",
  REVIEW_IMAGE: "reviews",
  AVATAR: "avatars",
};

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function parseCloudinaryUrl(url: string | undefined): CloudinaryConfig | null {
  if (!url) return null;
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@([\w-]+)$/.exec(url.trim());
  return m ? { apiKey: m[1]!, apiSecret: m[2]!, cloudName: m[3]! } : null;
}

/** Cloudinary signature: SHA-1 of the alphabetically sorted params plus the API secret. */
export function cloudinarySignature(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

/**
 * Direct-to-Cloudinary signed uploads. The API secret never leaves the server;
 * clients receive a short-lived signature for one file in one folder.
 */
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly config: CloudinaryConfig | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.config = parseCloudinaryUrl(env.CLOUDINARY_URL);
  }

  get configured(): boolean {
    return this.config !== null;
  }

  folderFor(purpose: UploadSignInput["purpose"]): string {
    return `${this.env.MEDIA_FOLDER_PREFIX}/${FOLDERS[purpose]}`;
  }

  sign(input: UploadSignInput, ownerId: string) {
    if (!this.config) {
      throw new AppException("UPLOADS_NOT_CONFIGURED", "Image uploads are not configured on this server", 503);
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = this.folderFor(input.purpose);
    const publicId = `${ownerId.slice(0, 8)}-${randomUUID()}`;
    const params = { allowed_formats: "jpg,png,webp", folder, public_id: publicId, timestamp };
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/upload`,
      fields: { ...params, api_key: this.config.apiKey, signature: cloudinarySignature(params, this.config.apiSecret) },
      storageKey: `${folder}/${publicId}`,
      expiresAt: new Date((timestamp + 3600) * 1000).toISOString(),
      maxBytes: 5 * 1024 * 1024,
    };
  }

  /**
   * Accept only images that live in our Cloudinary account and folder. Without
   * Cloudinary (local development) any https URL is accepted.
   */
  assertOwnedImage(url: string, storageKey: string, purpose: UploadSignInput["purpose"]): void {
    if (!this.config) {
      if (this.env.NODE_ENV === "production") throw new AppException("UPLOADS_NOT_CONFIGURED", "Image uploads are not configured", 503);
      return;
    }
    const prefix = `https://res.cloudinary.com/${this.config.cloudName}/image/upload/`;
    const folder = this.folderFor(purpose);
    if (!url.startsWith(prefix) || !storageKey.startsWith(`${folder}/`) || !url.includes(storageKey)) {
      throw AppException.validation([{ path: "url", message: "Upload the image through /uploads/sign first" }]);
    }
  }

  /** Best effort: a failed delete leaves an orphan file, never a broken product. */
  async destroy(storageKey: string): Promise<void> {
    if (!this.config) return;
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { public_id: storageKey, timestamp };
    const body = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      api_key: this.config.apiKey,
      signature: cloudinarySignature(params, this.config.apiSecret),
    });
    try {
      const res = await fetch(`https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/destroy`, { method: "POST", body });
      if (!res.ok) this.logger.warn({ storageKey, status: res.status }, "Cloudinary destroy failed");
    } catch (err) {
      this.logger.warn({ err, storageKey }, "Cloudinary destroy failed");
    }
  }
}
