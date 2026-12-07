import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { api } from "./api";

/** Download the GST invoice with the signed-in session and open the share sheet (save to Files, WhatsApp, print…). */
export async function shareInvoice(orderId: string, invoiceNumber: string): Promise<void> {
  const blob = await api.orders.invoice(orderId);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const file = new File(Paths.cache, `invoice-${invoiceNumber.replace(/[^\w-]+/g, "-")}.pdf`);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Invoice" });
}
