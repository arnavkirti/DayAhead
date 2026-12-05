// agents/llm.ts: any OpenAI-compatible chat endpoint (OpenAI, OpenRouter, Groq, a local server).
//
// One retry and a hard timeout, because the alternative showed up in an unattended run: a single failed decision was
// logged as `decide-failed` and that agent simply did not bid that day. A model that is briefly unavailable should cost
// a second, not a day.
import { env } from '../shared/config';

const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 45_000);
const ATTEMPTS = Number(process.env.LLM_ATTEMPTS ?? 3);

/** POST one chat completion with a timeout, and return the parsed JSON object the model was asked for. */
async function once(system: string, user: string, attempt: number): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${env('LLM_BASE_URL')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env('LLM_API_KEY')}` },
      body: JSON.stringify({
        model: env('LLM_MODEL'), temperature: 0.2, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
      signal: abort.signal,
    });
    if (!r.ok) throw new Error(`LLM ${r.status}: ${(await r.text()).slice(0, 160)}`);
    const j: any = await r.json();
    const content = j.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('LLM returned no content');
    try {
      return JSON.parse(content);
    } catch {
      // The zod schema upstream is the real validator; a parse failure here is a model that ignored the instruction,
      // and retrying with the same prompt is worth one attempt before the caller's own parsing gives up.
      throw new Error(`LLM returned non-JSON on attempt ${attempt}: ${content.slice(0, 120)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function chatJSON(system: string, user: string): Promise<unknown> {
  let last: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      return await once(system, user, attempt);
    } catch (e) {
      last = e;
      const why = String((e as Error).message).split('\n')[0];
      const retryable = !/LLM 4\d\d/.test(why);          // a 4xx is our request; a 429/5xx/abort is worth retrying
      console.warn(`llm attempt ${attempt}/${ATTEMPTS} failed (${why})${retryable && attempt < ATTEMPTS ? ' — retrying' : ''}`);
      if (!retryable || attempt === ATTEMPTS) break;
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}
