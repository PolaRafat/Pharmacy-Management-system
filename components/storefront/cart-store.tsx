'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Product } from '@/lib/types';

const KEY = 'pharmacy-demo-cart';

interface CartApi {
  items: Record<string, number>;
  count: number;
  add: (id: string) => void;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  addMany: (next: Record<string, number>) => void;
  ready: boolean;
}

const CartContext = createContext<CartApi | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const clean: Record<string, number> = {};
          for (const [id, qty] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) clean[id] = Math.floor(qty);
          }
          setItems(clean);
        }
      }
    } catch { /* a broken store just means an empty cart */ }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage may be blocked */ }
  }, [items, ready]);

  const add = useCallback((id: string) => {
    setItems((current) => ({ ...current, [id]: Math.min(99, (current[id] ?? 0) + 1) }));
  }, []);
  const setQty = useCallback((id: string, qty: number) => {
    setItems((current) => {
      const next = { ...current };
      const value = Math.max(0, Math.min(99, Math.floor(qty)));
      if (value === 0) delete next[id];
      else next[id] = value;
      return next;
    });
  }, []);
  const remove = useCallback((id: string) => {
    setItems((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);
  const clear = useCallback(() => setItems({}), []);
  const addMany = useCallback((next: Record<string, number>) => {
    setItems((current) => {
      const merged = { ...current };
      for (const [id, qty] of Object.entries(next)) {
        if (!Number.isFinite(qty) || qty <= 0) continue;
        merged[id] = Math.min(99, (merged[id] ?? 0) + Math.floor(qty));
      }
      return merged;
    });
  }, []);

  const count = useMemo(() => Object.values(items).reduce((sum, qty) => sum + qty, 0), [items]);
  const value = useMemo<CartApi>(() => ({ items, count, add, setQty, remove, clear, addMany, ready }), [items, count, add, setQty, remove, clear, addMany, ready]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartApi {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}

/** Prices the stored cart against the catalogue, dropping ids the catalogue no longer has. */
export function useCartLines(products: Product[]) {
  const { items, setQty, remove, count } = useCart();
  const lines = useMemo(() => {
    const byId = new Map(products.map((product) => [product.id, product]));
    return Object.entries(items)
      .map(([id, qty]) => ({ product: byId.get(id), qty }))
      .filter((line): line is { product: Product; qty: number } => Boolean(line.product));
  }, [items, products]);
  return { lines, setQty, remove, count };
}
