import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="text-6xl" aria-hidden>
        🧁
      </p>
      <h1 className="mt-4 font-display text-2xl font-bold text-choco-700">We couldn&rsquo;t find that page</h1>
      <p className="mt-2 text-stone-600">It may have been moved or is no longer on the menu.</p>
      <Link href="/" className="btn-primary mt-6">
        Back to home
      </Link>
    </div>
  );
}
