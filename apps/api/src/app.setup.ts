import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import type { Env } from "./config/env";

export const API_PREFIX = "api/v1";

/** HTTP-level configuration shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication, env: Env): void {
  const express = app as NestExpressApplication;
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX);
  if (env.TRUST_PROXY) express.set("trust proxy", 1); // correct client IP behind the load balancer
  express.disable("x-powered-by");
  express.useBodyParser("json", { limit: "1mb" });
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: env.NODE_ENV === "production" ? env.CORS_ORIGINS : env.CORS_ORIGINS.length ? env.CORS_ORIGINS : true,
    credentials: true,
    allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key", "X-Branch-Id", "X-Client-Platform", "X-Client-App", "X-Request-Id", "X-Cart-Token"],
    exposedHeaders: ["X-Request-Id", "Retry-After", "Idempotent-Replayed"],
  });
  app.enableShutdownHooks();

  if (env.SWAGGER_ENABLED) {
    const config = new DocumentBuilder()
      .setTitle("Food & Bakery ERP API")
      .setDescription("REST API for the customer apps, admin dashboard, POS and kitchen display. Contract: docs/api/API-SPEC.md")
      .setVersion("1")
      .addBearerAuth()
      .build();
    SwaggerModule.setup("api/docs", app, () => SwaggerModule.createDocument(app, config), {
      jsonDocumentUrl: "api/docs-json",
    });
  }
}
