import { geminiProvider } from './gemini';
import { mockProvider } from './mock';
import type { AssistantProvider } from './types';

/**
 * Provider selection lives here and nowhere else: the route and the UI only know the
 * AssistantProvider interface, so swapping Gemini for another model is one file.
 */
export function assistantProvider(): AssistantProvider {
  const key = process.env.GEMINI_API_KEY?.trim();
  const choice = (process.env.ASSISTANT_PROVIDER ?? '').trim().toLowerCase();
  if (choice === 'mock' || !key) return mockProvider;
  return geminiProvider(key);
}
