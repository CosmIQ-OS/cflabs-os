import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-white">
      <div className="w-full max-w-md space-y-4 text-center">
        <p className="text-xs font-medium text-orange-700">404 · Page not found</p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          We couldn&apos;t find that page
        </h1>
        <p className="text-sm text-slate-600 leading-6">
          The page you are looking for may have moved or no longer exists.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
