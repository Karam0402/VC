import { Controller, Get, Param, Query, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PERMISSIONS } from "@erp/shared-types";
import { reportQuerySchema } from "@erp/validation";
import type { Response } from "express";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { toCsv, toPdf, toXlsx } from "./report";
import { REPORTS, ReportsService } from "./reports.service";

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

@ApiTags("reports")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.REPORTS_VIEW)
@Controller("reports")
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly prisma: PrismaService,
  ) {}

  /** The reports this person may open. */
  @Get()
  list(@CurrentUser() auth: AuthContext) {
    return { data: REPORTS.filter((r) => auth.permissions.has(r.permission)).map(({ key, title, description }) => ({ key, title, description, financial: !!REPORTS.find((x) => x.key === key && x.permission === PERMISSIONS.REPORTS_FINANCIAL) })), meta: { canExport: auth.permissions.has(PERMISSIONS.REPORTS_EXPORT) } };
  }

  @Get(":key")
  @ApiZodQuery(reportQuerySchema)
  async show(@CurrentUser() auth: AuthContext, @Param("key") key: string, @Query(new ZodPipe(reportQuerySchema)) q: z.infer<typeof reportQuerySchema>, @Res() res: Response) {
    const def = REPORTS.find((r) => r.key === key);
    if (!def) throw AppException.notFound("Report");
    if (!auth.permissions.has(def.permission)) throw AppException.forbidden("You don't have access to this report");
    if (q.format !== "json" && !auth.permissions.has(PERMISSIONS.REPORTS_EXPORT)) throw AppException.forbidden("You don't have permission to download reports");

    const report = await this.reports.build(key, auth, q);
    if (q.format === "json") {
      res.json({ data: report });
      return;
    }
    const name = `${key}-${q.from}-to-${q.to}.${q.format}`;
    let body: Buffer | Uint8Array | string;
    if (q.format === "csv") body = toCsv(report);
    else if (q.format === "xlsx") body = await toXlsx(report);
    else {
      const biz = await this.prisma.businessSettings.findFirst({ select: { businessName: true } });
      body = await toPdf(report, biz?.businessName ?? "");
    }
    res.setHeader("Content-Type", TYPES[q.format]);
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.end(typeof body === "string" ? body : Buffer.from(body));
  }
}
