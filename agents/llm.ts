// agents/llm.ts: any OpenAI-compatible chat endpoint (OpenAI, OpenRouter, Groq, a local server).
import { env } from '../shared/config';

export async function chatJSON(system: string, user: string): Promise<unknown> {
  const r = await fetch(`${env('LLM_BASE_URL')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env('LLM_API_KEY')}` },
    body: JSON.stringify({
      model: env('LLM_MODEL'), temperature: 0.2, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  if (!r.ok) throw new Error(`LLM ${r.status}: ${await r.text()}`);
  const j: any = await r.json();
  return JSON.parse(j.choices[0].message.content);
}
