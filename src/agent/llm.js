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
    return extractAiText(out);
  }

  throw new Error('LLM не налаштовано: потрібен binding AI (Workers AI) або OPENAI_API_KEY');
}

// Різні моделі Workers AI повертають різні формати відповіді —
// нормалізуємо все до рядка.
export function extractAiText(out) {
  if (out == null) return '';
  if (typeof out === 'string') return out;
  const r = out.response;
  if (typeof r === 'string') return r;
  if (r != null && typeof r === 'object') return JSON.stringify(r);
  const choice = out.choices?.[0];
  const content = choice?.message?.content ?? choice?.text;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('');
  }
  if (typeof out.result === 'string') return out.result;
  if (typeof out.result?.response === 'string') return out.result.response;
  return JSON.stringify(out);
}
