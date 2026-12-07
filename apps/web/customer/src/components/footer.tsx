import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-stone-200 bg-cream-50">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-sm text-stone-600 sm:grid-cols-3">
        <div>
          <p className="font-display text-lg font-semibold text-choco-500">{process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen"}</p>
          <p className="mt-2">Fresh cakes, bakes and meals, made to order.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Link href="/menu/bakery">Bakery menu</Link>
          <Link href="/menu/food">Food menu</Link>
          <Link href="/cakes/custom">Design your cake</Link>
        </div>
        <div className="flex flex-col gap-2">
          <Link href="/account">My account</Link>
          <Link href="/account/addresses">Saved addresses</Link>
          <Link href="/account/rewards">Rewards & referrals</Link>
        </div>
      </div>
    </footer>
  );
}
