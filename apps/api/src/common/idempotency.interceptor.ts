import { type CallHandler, type ExecutionContext, HttpStatus, Injectable, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { from, type Observable, of, throwError } from "rxjs";
import { catchError, mergeMap } from "rxjs/operators";
import type { AuthContext } from "../auth/auth-context";
import { IDEMPOTENT } from "./decorators";
import { AppException } from "./errors";
import { RedisService } from "./redis";

const TTL_SECONDS = 24 * 60 * 60;
const LOCK_SECONDS = 60;

interface StoredResponse {
  status: number;
  body: unknown;
  fingerprint: string;
}

/**
 * For handlers marked @Idempotent(): the first request with a given
 * Idempotency-Key runs; concurrent duplicates get 409; later duplicates get the
 * stored response replayed (24 h). Reusing a key with a different body is a 422.
 * Keys are namespaced per user and route. The database still enforces its own
 * unique keys (orders, POS sales, stock movements) as the last line of defence.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const enabled = this.reflector.getAllAndOverride<boolean>(IDEMPOTENT, [context.getHandler(), context.getClass()]);
    if (!enabled) return next.handle();

    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const res = context.switchToHttp().getResponse<Response>();
    const key = req.header("idempotency-key");
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      throw new AppException("IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header (8-128 chars) is required", HttpStatus.BAD_REQUEST);
    }
    const scope = req.auth?.userId ?? req.ip ?? "anon";
    const route = `${req.method}:${req.route?.path ?? req.path}`;
    const base = `idem:${scope}:${route}:${key}`;
    const fingerprint = createHash("sha256").update(JSON.stringify(req.body ?? {})).digest("hex");

    return from(this.redis.get(`${base}:res`)).pipe(
      mergeMap((cached) => {
        if (cached) {
          const stored = JSON.parse(cached) as StoredResponse;
          if (stored.fingerprint !== fingerprint) {
            throw new AppException("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was used with a different request");
          }
          res.status(stored.status).setHeader("Idempotent-Replayed", "true");
          return of(stored.body);
        }
        return from(this.redis.set(`${base}:lock`, "1", "EX", LOCK_SECONDS, "NX")).pipe(
          mergeMap((locked) => {
            if (locked !== "OK") {
              throw AppException.conflict("REQUEST_IN_PROGRESS", "The same request is already being processed");
            }
            return next.handle().pipe(
              mergeMap((body) => {
                const stored: StoredResponse = { status: res.statusCode, body, fingerprint };
                return from(
                  this.redis.multi().set(`${base}:res`, JSON.stringify(stored), "EX", TTL_SECONDS).del(`${base}:lock`).exec(),
                ).pipe(mergeMap(() => of(body)));
              }),
              catchError((err: unknown) => from(this.redis.del(`${base}:lock`)).pipe(mergeMap(() => throwError(() => err)))),
            );
          }),
        );
      }),
    );
  }
}
