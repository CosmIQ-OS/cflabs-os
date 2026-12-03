import Link from "next/link";

export interface TabItem {
  href: string;
  label: string;
}

interface TabNavProps {
  items: readonly TabItem[];
  activeHref: string;
}

/** Simple section tabs used where two related screens share one nav item. */
export function TabNav({ items, activeHref }: TabNavProps) {
  return (
    <nav
      aria-label="Section"
      className="flex flex-wrap gap-1 border-b border-slate-200"
    >
      {items.map((item) => {
        const active = item.href === activeHref;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`min-h-10 inline-flex items-center rounded-t-md border-b-2 px-3.5 py-2 text-sm font-medium transition-colors ${
              active
                ? "border-orange-600 text-slate-900"
                : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
