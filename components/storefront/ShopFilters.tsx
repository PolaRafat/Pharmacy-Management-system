'use client';

export interface FilterState {
  cat: string;
  brands: string[];
  forms: string[];
  min: number;
  max: number;
  stockOnly: boolean;
}

interface Props {
  state: FilterState;
  bounds: { min: number; max: number };
  categories: { id: string; label: string; count: number }[];
  brands: { value: string; count: number }[];
  forms: { value: string; count: number }[];
  total: number;
  onCat: (id: string) => void;
  onToggleBrand: (brand: string) => void;
  onToggleForm: (form: string) => void;
  onPrice: (edge: 'min' | 'max', value: number) => void;
  onStockOnly: (value: boolean) => void;
  onReset: () => void;
}

function CheckRow({ label, count, checked, onChange }: { label: string; count: number; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 px-4 py-[7px] text-[12.5px] text-black/70 transition hover:bg-[#fafafa]">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-3.5 shrink-0 accent-leaf-500" />
      <span className="flex-1 leading-tight">{label}</span>
      <span className="num text-[11px] text-black/35">{count}</span>
    </label>
  );
}

export function ShopFilters(props: Props) {
  const { state, bounds, categories, brands, forms, total, onCat, onToggleBrand, onToggleForm, onPrice, onStockOnly, onReset } = props;
  const span = Math.max(bounds.max - bounds.min, 1);
  const lo = Math.round(((state.min - bounds.min) / span) * 100);
  const hi = Math.round(((state.max - bounds.min) / span) * 100);
  const active = (state.cat !== 'all' ? 1 : 0) + state.brands.length + state.forms.length + (state.stockOnly ? 1 : 0)
    + (state.min > bounds.min || state.max < bounds.max ? 1 : 0);

  return (
    <div className="rounded-[6px] border border-[#ececec] bg-white" data-testid="filters">
      <div className="hidden items-center justify-between border-b border-[#f0f0f0] px-4 py-3 lg:flex">
        <p className="text-[14px] font-bold">الفلاتر {active > 0 ? <span className="num ms-1 text-[11px] font-semibold text-leaf-600">({active})</span> : null}</p>
        <button type="button" onClick={onReset} data-testid="filters-reset" className="text-[11.5px] font-semibold text-leaf-700 transition hover:underline disabled:text-black/25" disabled={active === 0}>مسح الكل</button>
      </div>

      <section className="border-b border-[#f2f2f2] px-4 py-3.5">
        <p className="text-[12.5px] font-bold">السعر</p>
        <div className="relative mt-3 h-5" dir="rtl">
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#ededed]" />
          <div aria-hidden="true" className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-leaf-500" style={{ insetInlineStart: `${lo}%`, insetInlineEnd: `${100 - hi}%` }} />
          <input type="range" aria-label="أقل سعر" min={bounds.min} max={bounds.max} step={5} value={state.min} onChange={(event) => onPrice('min', Math.min(Number(event.target.value), state.max - 5))} className="sf-range" />
          <input type="range" aria-label="أعلى سعر" min={bounds.min} max={bounds.max} step={5} value={state.max} onChange={(event) => onPrice('max', Math.max(Number(event.target.value), state.min + 5))} className="sf-range" />
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <input type="number" aria-label="من" value={state.min} min={bounds.min} max={state.max} onChange={(event) => onPrice('min', Math.min(Number(event.target.value), state.max - 5))} className="num h-8 w-full rounded-[4px] border border-[#e8e8e8] px-2 text-center text-[12px] outline-none focus:border-leaf-200" />
          <span aria-hidden="true" className="text-black/25">—</span>
          <input type="number" aria-label="إلى" value={state.max} min={state.min} max={bounds.max} onChange={(event) => onPrice('max', Math.max(Number(event.target.value), state.min + 5))} className="num h-8 w-full rounded-[4px] border border-[#e8e8e8] px-2 text-center text-[12px] outline-none focus:border-leaf-200" />
        </div>
      </section>

      <section className="border-b border-[#f2f2f2] py-2">
        <p className="px-4 pb-1 pt-1.5 text-[12.5px] font-bold">القسم</p>
        <label className="flex cursor-pointer items-center gap-2 px-4 py-[7px] text-[12.5px] text-black/70 transition hover:bg-[#fafafa]">
          <input type="radio" name="cat" checked={state.cat === 'all'} onChange={() => onCat('all')} className="size-3.5 accent-leaf-500" />
          <span className="flex-1">كل الأقسام</span>
          <span className="num text-[11px] text-black/35">{total}</span>
        </label>
        {categories.map((category) => (
          <label key={category.id} className="flex cursor-pointer items-center gap-2 px-4 py-[7px] text-[12.5px] text-black/70 transition hover:bg-[#fafafa]">
            <input type="radio" name="cat" checked={state.cat === category.id} onChange={() => onCat(category.id)} className="size-3.5 accent-leaf-500" />
            <span className="flex-1 leading-tight">{category.label}</span>
            <span className="num text-[11px] text-black/35">{category.count}</span>
          </label>
        ))}
      </section>

      <section className="border-b border-[#f2f2f2] py-2">
        <p className="px-4 pb-1 pt-1.5 text-[12.5px] font-bold">الشكل الدوائي</p>
        {forms.map((form) => (
          <CheckRow key={form.value} label={form.value} count={form.count} checked={state.forms.includes(form.value)} onChange={() => onToggleForm(form.value)} />
        ))}
      </section>

      <section className="border-b border-[#f2f2f2] py-2">
        <p className="px-4 pb-1 pt-1.5 text-[12.5px] font-bold">الماركة</p>
        <div className="max-h-56 overflow-y-auto">
          {brands.map((brand) => (
            <CheckRow key={brand.value} label={brand.value} count={brand.count} checked={state.brands.includes(brand.value)} onChange={() => onToggleBrand(brand.value)} />
          ))}
        </div>
      </section>

      <label className="flex cursor-pointer items-center gap-2 px-4 py-3 text-[12.5px] text-black/70">
        <input type="checkbox" checked={state.stockOnly} onChange={(event) => onStockOnly(event.target.checked)} className="size-3.5 accent-leaf-500" />
        المتوفر بس
      </label>
    </div>
  );
}
