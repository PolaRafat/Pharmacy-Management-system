/** The title block every page starts with, so hierarchy is the same everywhere. */
export function PageHeader({ title, description, actions }: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0">
      <h2 className="page-title">{title}</h2>
      {description && <p className="mt-1 max-w-2xl text-sm text-black/55">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}
