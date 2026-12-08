import { Injectable } from "@nestjs/common";
import { hash, verify } from "@node-rs/argon2";

// OWASP recommended argon2id parameters (19 MiB, 2 iterations, 1 lane).
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(plain: string): Promise<string> {
    return hash(plain, OPTIONS);
  }

  async verify(hashValue: string | null | undefined, plain: string): Promise<boolean> {
    if (!hashValue) {
      // Spend the same time as a real check so response time does not reveal unknown accounts.
      this.dummyHash ??= hash("timing-equaliser-password", OPTIONS);
      await verify(await this.dummyHash, plain).catch(() => false);
      return false;
    }
    try {
      return await verify(hashValue, plain);
    } catch {
      return false;
    }
  }
}
