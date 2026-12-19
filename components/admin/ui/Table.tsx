import type { ReactNode } from 'react';

/** The one table used across the admin: sticky head, quiet rows, a real empty state. */
export function Table({ columns, rows, empty = 'مفيش بيانات في القسم ده لسه.' }: {
  columns: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  if (!rows.length) return <div className="card p-8 text-center">
    <p className="text-sm font-semibold text-black/60">{empty}</p>
    <p className="mt-1 text-xs text-black/40">أول ما تبدأ الحركة هتلاقي البيانات هنا.</p>
  </div>;
  return <div className="card overflow-hidden">
    <div className="max-h-[70vh] overflow-auto">
      <table className="data-table">
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {columns.length > 4 && <p className="border-t border-line px-3 py-1.5 text-[11px] text-black/40 sm:hidden">
      اسحب الجدول أفقيًا لرؤية بقية الأعمدة.
    </p>}
  </div>;
}
