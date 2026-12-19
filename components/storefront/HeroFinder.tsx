'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function HeroFinder({ categories, brands }: { categories: { id: string; label: string }[]; brands: string[] }) {
  const router = useRouter();
  const [cat, setCat] = useState('');
  const [brand, setBrand] = useState('');
  const [q, setQ] = useState('');

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        if (cat) params.set('cat', cat);
        if (brand) params.set('brand', brand);
        if (q.trim()) params.set('q', q.trim());
        router.push(`/shop${params.size ? `?${params.toString()}` : ''}`);
      }}
      className="grid gap-2 rounded-[10px] border border-black/5 bg-white p-2 shadow-pop sm:grid-cols-[1fr_1fr_1.1fr_auto]"
    >
      <label className="sr-only" htmlFor="finder-cat">القسم</label>
      <select id="finder-cat" value={cat} onChange={(event) => setCat(event.target.value)} className="h-10 rounded-[6px] border border-[#e8e8e8] bg-white px-3 text-[12.5px] text-black/70 outline-none focus:border-leaf-200">
        <option value="">كل الأقسام</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
      </select>
      <label className="sr-only" htmlFor="finder-brand">الماركة</label>
      <select id="finder-brand" value={brand} onChange={(event) => setBrand(event.target.value)} className="h-10 rounded-[6px] border border-[#e8e8e8] bg-white px-3 text-[12.5px] text-black/70 outline-none focus:border-leaf-200">
        <option value="">كل الماركات</option>
        {brands.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <label className="sr-only" htmlFor="finder-q">اسم الصنف</label>
      <input id="finder-q" value={q} onChange={(event) => setQ(event.target.value)} placeholder="اسم الصنف أو العلامة…" className="h-10 rounded-[6px] border border-[#e8e8e8] px-3 text-[12.5px] outline-none placeholder:text-black/35 focus:border-leaf-200" />
      <button type="submit" className="h-10 rounded-[6px] bg-leaf-500 px-6 text-[13px] font-bold text-white transition hover:bg-leaf-600">اتسوق</button>
    </form>
  );
}
