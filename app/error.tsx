'use client';

export default function PageError({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-lg px-4 py-16"><div className="card space-y-3 p-6">
    <h1 className="text-xl font-bold">مش قادر أفتح الصفحة دلوقتي</h1>
    <p className="text-sm text-black/60">جرّب تاني. لو المشكلة مستمرة، ارجع للمتجر.</p>
    <div className="flex gap-2"><button className="btn-primary" onClick={reset}>جرّب تاني</button><a className="btn-ghost" href="/">المتجر</a></div>
  </div></main>;
}
