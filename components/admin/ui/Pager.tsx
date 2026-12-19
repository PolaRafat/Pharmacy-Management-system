import Link from 'next/link';

/** Shared pagination: the same control on every list. */
export function Pager({ page, pages, params }: { page: number; pages: number; params: Record<string, string | undefined> }) {
  const link = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...params, page: String(target) })) {
      if (value) search.set(key, value);
    }
    return `/admin?${search.toString()}`;
  };
  if (pages <= 1) return null;
  return <div className="flex items-center justify-between text-sm">
    <span className="text-black/50">صفحة {page} من {pages}</span>
    <div className="flex gap-2">
      {page > 1 ? <Link className="btn-secondary btn-sm" href={link(page - 1)}>السابق</Link> : <span className="btn-secondary btn-sm opacity-40">السابق</span>}
      {page < pages ? <Link className="btn-secondary btn-sm" href={link(page + 1)}>التالي</Link> : <span className="btn-secondary btn-sm opacity-40">التالي</span>}
    </div>
  </div>;
}
