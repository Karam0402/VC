import { describe, expect, it } from "vitest";
import { financialYear, formatDocumentNumber, GST_NUMBER_MAX } from "../src/common/document-number.service";

describe("document numbers", () => {
  it("uses the April–March financial year in IST", () => {
    expect(financialYear(new Date("2027-03-31T18:29:00Z"))).toBe("2026-27"); // 23:59 IST on 31 March
    expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe("2027-28"); // midnight IST, 1 April
  });

  it("keeps GST bill, invoice and credit note numbers within 16 characters", () => {
    for (const type of ["POS_BILL", "INVOICE", "CREDIT_NOTE"] as const) {
      const n = formatDocumentNumber(type, "X", "BANER", "2026-27", 999_999);
      expect(n.length).toBeLessThanOrEqual(GST_NUMBER_MAX);
      expect(n).toMatch(/^[A-Z0-9/-]+$/); // only letters, digits, slash and hyphen are allowed
    }
    expect(formatDocumentNumber("POS_BILL", "BILL", "MAIN", "2026-27", 42)).toBe("MAIN/B26/000042");
    expect(formatDocumentNumber("INVOICE", "INV", "MAIN", "2026-27", 7)).toBe("MAIN/I26/000007");
    expect(formatDocumentNumber("CREDIT_NOTE", "CN", "MAIN", "2027-28", 1)).toBe("MAIN/C27/000001");
  });

  it("keeps the longer readable form for internal documents", () => {
    expect(formatDocumentNumber("PURCHASE_ORDER", "PO", "MAIN", "2026-27", 3)).toBe("PO/MAIN/2026-27/000003");
    expect(formatDocumentNumber("ORDER", "ORD", "MAIN", "2026-27", 3)).toBe("ORD/MAIN/2026-27/000003");
  });
});
