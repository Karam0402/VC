import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { createSqlServerAdapter, PrismaClient, withJsonColumns } from "@erp/database";
import { ENV, type Env } from "../config/env";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: createSqlServerAdapter(env.DATABASE_URL) });
    // SQL Server keeps JSON columns as text; the extension parses/serialises them (see @erp/database).
    // Returning the extended client from the constructor makes Nest inject it everywhere.
    const extended = withJsonColumns(this as PrismaClient) as unknown as PrismaService;
    extended.onModuleDestroy = () => this.$disconnect();
    return extended;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
