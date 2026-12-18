import { NextResponse } from 'next/server';

export function json<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function fail(error: string, status = 400, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'cache-control': 'no-store' } });
}

export async function body<T extends Record<string, unknown>>(request: Request): Promise<Partial<T>> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Partial<T>;
  } catch {
    return {};
  }
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0];
    if (first) return first.trim();
  }
  return request.headers.get('x-real-ip') ?? 'unknown';
}
