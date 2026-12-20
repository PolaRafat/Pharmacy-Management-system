import { createHash } from 'node:crypto';
import { body, clientIp, fail, json } from '@/lib/http';
import { query } from '@/lib/db';
import { assistantProvider } from '@/lib/assistant';
import { classify, enforce } from '@/lib/assistant/guardrails';
import { findProducts } from '@/lib/assistant/retrieval';
import { DEMO_NOTE, SAFE_REPLY, type AssistantReply, type Turn } from '@/lib/assistant/types';

const MAX_MESSAGE = 300;
const SESSION_LIMIT = 20;
const IP_LIMIT = 60;
const WINDOW = '10 minutes';

interface ChatBody extends Record<string, unknown> {
  sessionId?: string;
  message?: string;
  history?: Turn[];
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

function cleanHistory(history: unknown): Turn[] {
  if (!Array.isArray(history)) return [];
  return history
    .filter((turn): turn is Turn => Boolean(turn) && typeof turn === 'object'
      && (turn as Turn).role !== undefined && typeof (turn as Turn).text === 'string')
    .filter((turn) => turn.role === 'user' || turn.role === 'assistant')
    .slice(-6)
    .map((turn) => ({ role: turn.role, text: String(turn.text).slice(0, MAX_MESSAGE) }));
}

export async function POST(request: Request): Promise<Response> {
  const input = await body<ChatBody>(request);
  const sessionId = String(input.sessionId ?? '').slice(0, 64);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(sessionId)) return fail('bad_session');

  const message = String(input.message ?? '').trim().slice(0, MAX_MESSAGE);
  if (message.length < 2) return fail('empty_message');

  const ipHash = hash(clientIp(request));
  const usage = await query<{ session: number; ip: number }>(
    `select
       (select count(*) from pharmacy.assistant_messages where session_id = $1 and role = 'user' and created_at > now() - interval '${WINDOW}')::int as session,
       (select count(*) from pharmacy.assistant_messages where ip_hash = $2 and role = 'user' and created_at > now() - interval '${WINDOW}')::int as ip`,
    [sessionId, ipHash],
  );
  const counts = usage[0] ?? { session: 0, ip: 0 };
  if (counts.session >= SESSION_LIMIT || counts.ip >= IP_LIMIT) {
    return fail('rate_limited', 429, { message_ar: 'بعتنى رسايل كتير في وقت قصير. جرّب تاني بعد شوية، أو كلّم الصيدلي على واتساب.' });
  }

  const products = await findProducts(message);
  const classification = classify(message, products);
  const history = cleanHistory(input.history);

  let reply: AssistantReply;
  try {
    reply = await assistantProvider().reply({ message, history, products, handoffOnly: classification.handoffOnly });
  } catch {
    reply = { text: SAFE_REPLY, productIds: [], handoff: 'whatsapp' };
  }
  const safe = enforce(reply, products, classification);
  const flagged = safe.text === SAFE_REPLY || safe.handoff !== 'none';

  const chosen = products.filter((product) => safe.productIds.includes(product.id));
  try {
    await query(
      `insert into pharmacy.assistant_messages (session_id, ip_hash, role, text, handoff, product_ids, flagged)
       values ($1,$2,'user',$3,null,null,$4), ($1,$2,'assistant',$5,$6,$7,$8)`,
      [sessionId, ipHash, message, flagged, safe.text, safe.handoff, safe.productIds, flagged],
    );
  } catch { /* the log must never cost the customer an answer */ }

  return json({
    reply: {
      text: safe.text,
      handoff: safe.handoff,
      products: chosen.map((product) => ({
        id: product.id,
        name: product.name,
        size: product.size,
        price: product.price,
        inStock: product.inStock,
      })),
    },
    disclaimer: DEMO_NOTE,
  });
}
