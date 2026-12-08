import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { Redis } from "ioredis";
import { ENV, type Env } from "../config/env";

/** Shared Redis connection: cache, rate limits, OTP throttling, idempotency. */
@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  }

  async onModuleDestroy(): Promise<void> {
    await this.quit();
  }

  /** Fixed-window counter. Returns the count after increment. */
  async hit(key: string, windowSeconds: number): Promise<number> {
    const [[, count]] = (await this.multi().incr(key).expire(key, windowSeconds, "NX").exec()) as [[null, number]];
    return count;
  }
}
