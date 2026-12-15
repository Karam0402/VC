import { type DynamicModule, Global, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { AuthStateService } from "./auth/auth-state.service";
import { JwtAuthGuard, PermissionsGuard } from "./auth/guards";
import { OtpService } from "./auth/otp.service";
import { PasswordService } from "./auth/password.service";
import { GOOGLE_VERIFIER, GoogleIdTokenVerifier } from "./auth/providers/google-verifier";
import { ConsoleMailProvider, DisabledMailProvider, MAIL_PROVIDER, SmtpMailProvider } from "./auth/providers/mail.provider";
import { ConsoleSmsProvider, Msg91SmsProvider, SMS_PROVIDER } from "./auth/providers/sms.provider";
import { TokenService } from "./auth/token.service";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { AuditService } from "./common/audit.service";
import { DocumentNumberService } from "./common/document-number.service";
import { IdempotencyInterceptor } from "./common/idempotency.interceptor";
import { PrismaService } from "./common/prisma.service";
import { RedisService } from "./common/redis";
import { RedisThrottlerStorage } from "./common/redis-throttler.storage";
import { ENV, type Env } from "./config/env";
import { AdminCategoriesController, PublicCategoriesController } from "./catalog/categories.controller";
import { CatalogCacheService } from "./catalog/catalog-cache.service";
import { MediaService } from "./catalog/media.service";
import { AdminMerchandisingController, PublicMerchandisingController } from "./catalog/merchandising.controller";
import { AdminProductsController, PublicProductsController } from "./catalog/products.controller";
import { ProductsService } from "./catalog/products.service";
import { AdminReviewsController, ProductReviewsController } from "./catalog/reviews.controller";
import { UploadsController } from "./catalog/uploads.controller";
import { HealthController } from "./health/health.controller";
import { AdminCustomersController } from "./admin/customers.controller";
import { AdminDashboardController } from "./admin/dashboard.controller";
import { AdminSettingsController } from "./admin/settings.controller";
import { RolesController } from "./roles/roles.controller";
import { MeController } from "./users/me.controller";
import { MeExtrasController } from "./users/me-extras.controller";
import { AdminCouponsController, AdminOrdersController, AdminStoreController, MyNotificationsController, PaymentWebhookController } from "./commerce/admin.controllers";
import { CartService } from "./commerce/cart.service";
import { CheckoutService } from "./commerce/checkout.service";
import { CartController, OrdersController, StoreController } from "./commerce/commerce.controllers";
import { CouponService } from "./commerce/coupon.service";
import { DistanceService } from "./commerce/distance.service";
import { InvoiceService } from "./commerce/invoice.service";
import { OrdersService } from "./commerce/orders.service";
import { PAYMENT_GATEWAY, RazorpayGateway } from "./commerce/payment-gateway";
import { PricingService } from "./commerce/pricing.service";
import { StoreService } from "./commerce/store.service";
import { NotificationService } from "./notifications/notification.service";
import { PosController } from "./pos/pos.controller";
import { PosService } from "./pos/pos.service";
import { InventoryController } from "./inventory/inventory.controller";
import { PurchasingController } from "./inventory/purchasing.controller";
import { StockService } from "./inventory/stock.service";
import { ProductionController } from "./production/production.controller";
import { KdsController } from "./kitchen/kds.controller";
import { StaffController } from "./staff/staff.controller";
import { WorkController } from "./staff/work.controller";
import { ExpensesController } from "./staff/expenses.controller";
import { ReportsController } from "./reports/reports.controller";
import { ReportsService } from "./reports/reports.service";
import { AlertsService } from "./notifications/alerts.service";
import { MyNotificationReadController, NotificationsController } from "./notifications/notifications.controller";
import { KdsGateway } from "./kitchen/kds.gateway";
import { KitchenService } from "./kitchen/kitchen.service";

/** Shared infrastructure available to every feature module. */
@Global()
@Module({})
class CoreModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: CoreModule,
      providers: [{ provide: ENV, useValue: env }, PrismaService, RedisService, AuditService, DocumentNumberService],
      exports: [ENV, PrismaService, RedisService, AuditService, DocumentNumberService],
    };
  }
}

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(env),
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.LOG_LEVEL,
            genReqId: (req: IncomingMessage, res: ServerResponse) => {
              const incoming = req.headers["x-request-id"];
              const id = typeof incoming === "string" && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
              res.setHeader("X-Request-Id", id);
              return id;
            },
            redact: {
              paths: [
                "req.headers.authorization",
                "req.headers.cookie",
                'res.headers["set-cookie"]',
                "req.body.password",
                "req.body.newPassword",
                "req.body.currentPassword",
                "req.body.code",
                "req.body.refreshToken",
                "req.body.idToken",
                "req.body.razorpaySignature",
              ],
              censor: "[redacted]",
            },
            autoLogging: { ignore: (req) => req.url?.startsWith("/api/v1/health") ?? false },
            transport: env.NODE_ENV === "development" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
          },
        }),
        JwtModule.register({ secret: env.JWT_ACCESS_SECRET, signOptions: { algorithm: "HS256", issuer: "erp-api" }, verifyOptions: { issuer: "erp-api" } }),
        ThrottlerModule.forRootAsync({
          inject: [RedisService],
          useFactory: (redis: RedisService) => ({
            throttlers: [{ name: "default", ttl: 60_000, limit: 120 }],
            storage: new RedisThrottlerStorage(redis),
            skipIf: () => !env.RATE_LIMIT_ENABLED,
          }),
        }),
      ],
      controllers: [
        HealthController,
        PosController,
        InventoryController,
        PurchasingController,
        ProductionController,
        KdsController,
        // Before StaffController: /staff/shifts etc. must not be taken for /staff/:id.
        WorkController,
        StaffController,
        ExpensesController,
        ReportsController,
        NotificationsController,
        MyNotificationReadController,
        AuthController,
        MeController,
        MeExtrasController,
        RolesController,
        AdminDashboardController,
        AdminCustomersController,
        AdminSettingsController,
        PublicCategoriesController,
        AdminCategoriesController,
        PublicProductsController,
        AdminProductsController,
        PublicMerchandisingController,
        AdminMerchandisingController,
        ProductReviewsController,
        AdminReviewsController,
        UploadsController,
        StoreController,
        CartController,
        OrdersController,
        AdminOrdersController,
        AdminCouponsController,
        AdminStoreController,
        PaymentWebhookController,
        MyNotificationsController,
      ],
      providers: [
        PosService,
        StockService,
        KitchenService,
        KdsGateway,
        AuthStateService,
        PasswordService,
        TokenService,
        OtpService,
        AuthService,
        CatalogCacheService,
        MediaService,
        ProductsService,
        DistanceService,
        StoreService,
        PricingService,
        CouponService,
        CartService,
        CheckoutService,
        OrdersService,
        InvoiceService,
        NotificationService,
        ReportsService,
        AlertsService,
        { provide: PAYMENT_GATEWAY, useClass: RazorpayGateway },
        env.SMS_PROVIDER === "msg91"
          ? { provide: SMS_PROVIDER, useValue: new Msg91SmsProvider({ authKey: env.MSG91_AUTH_KEY!, templateId: env.MSG91_TEMPLATE_ID!, otpVar: env.MSG91_OTP_VAR, sender: env.MSG91_SENDER }) }
          : { provide: SMS_PROVIDER, useClass: ConsoleSmsProvider },
        { provide: MAIL_PROVIDER, useClass: env.MAIL_PROVIDER === "smtp" ? SmtpMailProvider : env.MAIL_PROVIDER === "disabled" ? DisabledMailProvider : ConsoleMailProvider },
        { provide: GOOGLE_VERIFIER, useClass: GoogleIdTokenVerifier },
        // Order matters: rate limit -> authenticate -> authorise.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
