import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { Shell } from "@/components/shell";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

export const metadata: Metadata = {
  title: { default: `Back office | ${STORE_NAME}`, template: `%s | ${STORE_NAME} back office` },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#F26F1D", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={inter.variable}>
      <body className="font-sans antialiased">
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
