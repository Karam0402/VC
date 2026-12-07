import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";

@ApiTags("health")
@Public()
@SkipThrottle()
@Controller("health")
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Process is up (container liveness probe). */
  @Get("live")
  live() {
    return { data: { status: "ok" } };
  }

  /** Dependencies reachable (load balancer readiness probe). */
  @Get("ready")
  async ready(@Res({ passthrough: true }) res: Response) {
    const check = async (fn: () => Promise<unknown>) => {
      const started = Date.now();
      try {
        await Promise.race([fn(), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000))]);
        return { status: "up", latencyMs: Date.now() - started };
      } catch {
        return { status: "down", latencyMs: Date.now() - started };
      }
    };
    const [database, redis] = await Promise.all([check(() => this.prisma.$queryRaw`SELECT 1`), check(() => this.redis.ping())]);
    const ok = database.status === "up" && redis.status === "up";
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { data: { status: ok ? "ok" : "degraded", checks: { database, redis } } };
  }
}
