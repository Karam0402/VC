import { Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@erp/database";
import { PrismaService } from "./prisma.service";

export interface AuditEntry {
  actorId?: string | null;
  branchId?: string | null;
  action: string; // "role.permissions_update", "auth.password_reset"
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/** Writes to the append-only audit_logs table. Pass `tx` to log inside a business transaction. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    try {
      await client.auditLog.create({
        data: {
          actorId: entry.actorId ?? null,
          branchId: entry.branchId ?? null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent?.slice(0, 512) ?? null,
          requestId: entry.requestId ?? null,
        },
      });
    } catch (err) {
      if (tx) throw err; // inside a transaction the audit row is part of the guarantee
      this.logger.error({ err, entry }, "Failed to write audit log");
    }
  }
}
