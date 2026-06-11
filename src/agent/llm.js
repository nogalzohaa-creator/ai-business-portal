// Провайдери LLM:
//  1) Workers AI (за замовчуванням, без зовнішніх ключів — binding AI у wrangler.toml)
//  2) Будь-який OpenAI-сумісний API (OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL)

const WORKERS_AI_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';

export function getProviderInfo(env, overrideModel) {
  if (env.OPENAI_API_KEY) {
    return { provider: 'openai-compatible', model: env.OPENAI_MODEL || 'gpt-4o-mini' };
  }
  if (env.AI) {
    return { provider: 'workers-ai', model: overrideModel || env.WORKERS_AI_MODEL || WORKERS_AI_MODEL };
  }
  return { provider: 'none', model: null };
}

// messages: [{role:'system'|'user'|'assistant', content:'...'}] -> текст відповіді
export async function chatCompletion(env, messages, overrideModel) {
  const info = getProviderInfo(env, overrideModel);
  if (info.provider === 'openai-compatible') {
    const baseUrl = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: info.model,
        messages,
        temperature: 0.2,
        max_tokens: 1200,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM API ${res.status}: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  if (info.provider === 'workers-ai') {
    const out = await env.AI.run(info.model, {
      messages,
      temperature: 0.2,
      max_tokens: 1200,
    });
    return out.response || '';
  }

  throw new Error('LLM не налаштовано: потрібен binding AI (Workers AI) або OPENAI_API_KEY');
}
