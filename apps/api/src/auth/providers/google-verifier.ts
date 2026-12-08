import { Inject, Injectable } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";
import { ENV, type Env } from "../../config/env";

export const GOOGLE_VERIFIER = Symbol("GOOGLE_VERIFIER");

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleProfile | null>;
}

/** Verifies Google ID tokens (signature, expiry, issuer, audience = our web/Android/iOS client ids). */
@Injectable()
export class GoogleIdTokenVerifier implements GoogleVerifier {
  private readonly client = new OAuth2Client();

  constructor(@Inject(ENV) private readonly env: Env) {}

  async verify(idToken: string): Promise<GoogleProfile | null> {
    if (this.env.GOOGLE_OAUTH_CLIENT_IDS.length === 0) return null;
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.env.GOOGLE_OAUTH_CLIENT_IDS });
      const p = ticket.getPayload();
      if (!p?.sub) return null;
      return {
        sub: p.sub,
        email: p.email?.toLowerCase() ?? null,
        emailVerified: p.email_verified === true,
        name: p.name ?? null,
        picture: p.picture ?? null,
      };
    } catch {
      return null;
    }
  }
}
