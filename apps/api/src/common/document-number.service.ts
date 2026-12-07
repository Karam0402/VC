import { Injectable } from "@nestjs/common";
import type { DocumentType, Prisma } from "@erp/database";

const DEFAULT_PREFIX: Record<DocumentType, string> = {
  ORDER: "ORD",
  POS_BILL: "BILL",
  INVOICE: "INV",
  CREDIT_NOTE: "CN",
  PURCHASE_ORDER: "PO",
  GOODS_RECEIPT: "GRN",
  PRODUCTION_ORDER: "PRD",
  STOCK_TRANSFER: "TRF",
};

/** Indian financial year (April to March) in IST, e.g. "2026-27". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * Gap-free document numbers per branch, document type and financial year,
 * e.g. INV/MAIN/2026-27/000042. MUST be called inside the transaction that
 * creates the document: the sequence row is locked until commit, so a rolled
 * back document gives its number back and numbers never skip or repeat.
 */
@Injectable()
export class DocumentNumberService {
  async next(tx: Prisma.TransactionClient, branchId: string, type: DocumentType, at = new Date()): Promise<string> {
    const fy = financialYear(at);
    const prefix = DEFAULT_PREFIX[type];
    const rows = await tx.$queryRaw<{ value: number; prefix: string; code: string }[]>`
      WITH seq AS (
        INSERT INTO document_sequences (id, branch_id, document_type, financial_year, prefix, next_value, updated_at)
        VALUES (gen_random_uuid(), ${branchId}::uuid, ${type}::"DocumentType", ${fy}, ${prefix}, 2, now())
        ON CONFLICT (branch_id, document_type, financial_year)
        DO UPDATE SET next_value = document_sequences.next_value + 1, updated_at = now()
        RETURNING next_value - 1 AS value, prefix
      )
      SELECT seq.value, seq.prefix, b.code FROM seq JOIN branches b ON b.id = ${branchId}::uuid`;
    const row = rows[0];
    if (!row) throw new Error("Branch not found for document numbering");
    return `${row.prefix}/${row.code}/${fy}/${String(row.value).padStart(6, "0")}`;
  }
}
