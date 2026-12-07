"use client";
import { useQuery } from "@tanstack/react-query";
import { saveBlob } from "@/lib/download";
import { pos, printReceipt } from "@/lib/pos";
import { ErrorText, Modal, Skeleton } from "../ui";

/** Receipt preview with browser print (thermal printers installed as a normal printer) and raw ESC/POS download. */
export function ReceiptModal({
  saleId,
  reprint,
  onClose,
  children,
}: {
  saleId: string | null;
  reprint?: boolean;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const q = useQuery({
    queryKey: ["pos-receipt", saleId, !!reprint],
    queryFn: () => pos.sales.receipt(saleId!, { reprint }),
    enabled: !!saleId,
  });
  return (
    <Modal
      open={!!saleId}
      title={reprint ? "Reprint receipt" : "Receipt"}
      onClose={onClose}
    >
      <ErrorText error={q.error} />
      {q.data ? (
        <>
          <pre
            data-testid="receipt-text"
            className="mx-auto w-fit overflow-x-auto rounded-lg border border-stone-200 bg-white p-3 font-mono text-[12px] leading-tight"
          >
            {q.data.text}
          </pre>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              autoFocus
              onClick={() => printReceipt(q.data.text, q.data.width)}
            >
              Print
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={async () =>
                saveBlob(
                  await pos.sales.escpos(saleId!, { reprint }),
                  `receipt-${saleId}.bin`,
                )
              }
            >
              Download for thermal printer
            </button>
            {children}
          </div>
        </>
      ) : q.isPending ? (
        <Skeleton h="h-64" />
      ) : null}
    </Modal>
  );
}
