import Link from 'next/link';

export function StoreFooter({ pharmacy }: { pharmacy: { name: string; branch: string; phone: string; email: string; address: string; license: string } }) {
  return (
    <footer id="contact" className="border-t border-line bg-page pb-20 sm:pb-6">
      <div className="sf-container grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="grid size-9 place-items-center rounded-control bg-brand-600 text-white">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-4.6 7-10a7 7 0 1 0-14 0c0 5.4 7 10 7 10Z" /><path d="M12 8v6M9 11h6" /></svg>
            </span>
            <div>
              <p className="text-sm font-bold">{pharmacy.name}</p>
              <p className="text-[11px] text-black/50">{pharmacy.branch}</p>
            </div>
          </div>
          <p dir="ltr" className="mt-3 text-right text-xs leading-relaxed text-black/55">{pharmacy.address}</p>
          {pharmacy.license ? <p className="mt-1 text-[11px] text-black/40">ترخيص {pharmacy.license}</p> : null}
        </div>
        <div>
          <p className="text-xs font-bold text-black/70">الموقع</p>
          <ul className="mt-3 space-y-2 text-xs text-black/55">
            <li><Link className="hover:text-brand-800" href="/shop">كل المنتجات</Link></li>
            <li><Link className="hover:text-brand-800" href="/cart">السلة</Link></li>
            <li><Link className="hover:text-brand-800" href="/account">طلباتي</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-xs font-bold text-black/70">تواصل معانا</p>
          <ul className="mt-3 space-y-2 text-xs text-black/55">
            {pharmacy.phone ? <li>تليفون: <span dir="ltr" className="num">{pharmacy.phone}</span></li> : null}
            {pharmacy.email ? <li>إيميل: <span dir="ltr">{pharmacy.email}</span></li> : null}
            <li>ساعات العمل غير محددة في إعدادات النموذج.</li>
          </ul>
        </div>
        <div>
          <p className="text-xs font-bold text-black/70">قبل ما تطلب</p>
          <p className="mt-3 text-xs leading-relaxed text-black/55">
            ده نموذج تعليمي. الطلبات بتتحفظ كبيانات تجريبية، ومفيش توصيل ولا دفع حقيقي، والرقم بيتحفظ مقنّع والعنوان مش بيتحفظ.
          </p>
        </div>
      </div>
      <div className="border-t border-line py-4 text-center text-[11px] text-black/45">
        {pharmacy.name} · نموذج تعليمي · البيانات تجريبية · لا يوجد دفع أونلاين
      </div>
    </footer>
  );
}
