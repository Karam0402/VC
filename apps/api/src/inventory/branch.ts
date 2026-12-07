import type { AuthContext } from "../auth/auth-context";
import type { PrismaService } from "../common/prisma.service";

/** The branch a staff request acts on: the caller's branch, else the first active branch. */
export async function branchFor(prisma: PrismaService, auth: AuthContext): Promise<string> {
  if (auth.branchId) return auth.branchId;
  return (await prisma.branch.findFirstOrThrow({ where: { deletedAt: null, isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } })).id;
}

/** "2026-12-07" → start of that day in India (UTC instant). */
export const istDayStart = (d: string) => new Date(`${d}T00:00:00+05:30`);
