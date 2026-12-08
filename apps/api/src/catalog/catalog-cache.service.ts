import { Injectable } from "@nestjs/common";
import { RedisService } from "../common/redis";

const VERSION_KEY = "cache:catalog:version";

/**
 * Versioned cache for public catalogue reads (home feed, category tree, cake
 * options). Every admin write bumps the version, so stale entries are simply
 * never read again and expire on their own TTL.
 */
@Injectable()
export class CatalogCacheService {
  constructor(private readonly redis: RedisService) {}

  async bust(): Promise<void> {
    await this.redis.incr(VERSION_KEY);
  }

  async wrap<T>(name: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const version = (await this.redis.get(VERSION_KEY)) ?? "0";
    const key = `cache:catalog:${version}:${name}`;
    const hit = await this.redis.get(key);
    if (hit) return JSON.parse(hit) as T;
    const value = await load();
    await this.redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    return value;
  }
}
