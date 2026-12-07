import type { Metadata } from "next";
import { CakeBuilder } from "@/components/cake-builder";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = { title: "Design your cake", description: "Choose flavour, weight, shape and design, add a message or a photo, and see the price instantly." };

type Props = { searchParams: Promise<{ product?: string }> };

export default async function CustomCakePage({ searchParams }: Props) {
  const [{ product }, options, list] = await Promise.all([searchParams, serverApi.catalog.cakeOptions(), serverApi.catalog.products({ customCake: "true", catalogType: "BAKERY", pageSize: 20 })]);
  const bases = await Promise.all(list.data.map((p) => serverApi.catalog.product(p.slug)));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-choco-700">Design your cake</h1>
        <p className="text-stone-600">Build it step by step. The price updates as you choose.</p>
      </header>
      <CakeBuilder options={options} bases={bases} initialBase={product} />
    </div>
  );
}
