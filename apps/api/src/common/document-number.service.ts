import { randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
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

/**
 * GST tax documents (Rule 46: at most 16 characters, unique per financial year) use a short form:
 * BRANCH/{letter}{yy}/{number}, e.g. MAIN/B26/000042 for bill 42 of 2026-27 at MAIN.
 * Internal documents keep the longer, easier to read INV-style form.
 */
export const TAX_LETTER: Partial<Record<DocumentType, string>> = { POS_BILL: "B", INVOICE: "I", CREDIT_NOTE: "C" };
export const GST_NUMBER_MAX = 16;

export function formatDocumentNumber(type: DocumentType, prefix: string, branchCode: string, fy: string, value: number): string {
  const letter = TAX_LETTER[type];
  if (letter) return `${branchCode}/${letter}${fy.slice(2, 4)}/${String(value).padStart(6, "0")}`;
  return `${prefix}/${branchCode}/${fy}/${String(value).padStart(6, "0")}`;
}

/** Indian financial year (April to March) in IST, e.g. "2026-27". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * Gap-free document numbers per branch, document type and financial year,
 * e.g. PO/MAIN/2026-27/000042 or MAIN/I26/000042 for a tax invoice. MUST be called inside the transaction that
 * creates the document: the sequence row is locked until commit, so a rolled
 * back document gives its number back and numbers never skip or repeat.
 */
@Injectable()
export class DocumentNumberService {
  private readonly logger = new Logger("DocumentNumbers");
  private readonly warned = new Set<string>();

  async next(tx: Prisma.TransactionClient, branchId: string, type: DocumentType, at = new Date()): Promise<string> {
    const fy = financialYear(at);
    const prefix = DEFAULT_PREFIX[type];
    const rows = await tx.$queryRaw<{ value: number; prefix: string; code: string }[]>`
      SET NOCOUNT ON;
      DECLARE @seq TABLE (value INT, prefix NVARCHAR(16));
      MERGE document_sequences WITH (HOLDLOCK) AS t
      USING (SELECT ${branchId} AS branch_id, ${type} AS document_type, ${fy} AS financial_year) AS s
        ON t.branch_id = s.branch_id AND t.document_type = s.document_type AND t.financial_year = s.financial_year
      WHEN MATCHED THEN UPDATE SET next_value = t.next_value + 1, updated_at = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (id, branch_id, document_type, financial_year, prefix, next_value, updated_at)
        VALUES (${randomUUID()}, s.branch_id, s.document_type, s.financial_year, ${prefix}, 2, SYSUTCDATETIME())
      OUTPUT inserted.next_value - 1, inserted.prefix INTO @seq;
      SELECT seq.value, seq.prefix, b.code FROM @seq seq JOIN branches b ON b.id = ${branchId};`;
    const row = rows[0];
    if (!row) throw new Error("Branch not found for document numbering");
    const number = formatDocumentNumber(type, row.prefix, row.code, fy, row.value);
    if (TAX_LETTER[type] && number.length > GST_NUMBER_MAX && !this.warned.has(row.code)) {
      this.warned.add(row.code);
      this.logger.warn(`Branch code "${row.code}" makes GST numbers longer than ${GST_NUMBER_MAX} characters (${number}). Use a branch code of 5 characters or fewer.`);
    }
    return number;
  }
}
