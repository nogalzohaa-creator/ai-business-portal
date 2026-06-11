// Цикл AI-агента: модель ↔ інструменти CRM (ReAct через JSON-протокол).
// Працює з будь-якою LLM (Workers AI / OpenAI-сумісні), бо не залежить
// від нативного function calling — відповідь парситься як JSON.

import { chatCompletion } from './llm.js';
import { toolsDescription, runTool } from './tools.js';

const MAX_STEPS = 8;

export function systemPrompt(myCompany) {
  return `Ти — AI-асистент бухгалтера та менеджера на бізнес-порталі компанії «${myCompany?.name || 'компанія'}».
Ти маєш доступ до CRM і вмієш виконувати реальні дії: виписувати рахунки, формувати акти виконаних робіт, готувати платіжки на зарплату, шукати та створювати контрагентів.

ДОСТУПНІ ІНСТРУМЕНТИ:
${toolsDescription()}

ПРАВИЛА ВІДПОВІДІ (СУВОРО):
Відповідай ЛИШЕ одним JSON-обʼєктом без жодного тексту довкола, у одному з двох форматів:
1) Виклик інструмента: {"tool": "назва_інструмента", "args": { ... }}
2) Фінальна відповідь користувачу: {"reply": "текст українською"}

ПРИНЦИПИ:
- Перед створенням документа перевір, що компанія існує (get_company). Якщо ні — запитай користувача або створи (create_company), якщо він надав реквізити.
- Якщо у позиції немає ціни — подивись прайс (list_products) і використай ціну звідти.
- Суми та податки НЕ рахуй сам — інструменти роблять це точно.
- Якщо бракує критичних даних (компанія, період, позиції) — постав уточнювальне питання через {"reply": "..."}.
- У фінальній відповіді коротко підсумуй результат і додай посилання на друк (printUrl), якщо воно є в результаті інструмента.
- Відповідай українською.

Сьогодні: ${new Date().toISOString().slice(0, 10)}.`;
}

// Витягає перший повний JSON-обʼєкт з тексту (модель може додати зайве).
export function extractJson(text) {
  if (typeof text !== 'string') text = text == null ? '' : String(text);
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

// history: [{role:'user'|'assistant', content}] — діалог з фронтенду.
// Повертає { reply, steps: [{tool, args, ok, result|error}] }
export async function runAgent({ env, adapter, history, model }) {
  const myCompany = await adapter.getMyCompany().catch(() => null);
  const messages = [
    { role: 'system', content: systemPrompt(myCompany) },
    ...history.slice(-20),
  ];
  const steps = [];

  for (let i = 0; i < MAX_STEPS; i++) {
    const raw = String((await chatCompletion(env, messages, model)) ?? '');
    const parsed = extractJson(raw);

    if (!parsed) {
      // Модель відповіла текстом — вважаємо це фінальною відповіддю.
      return { reply: raw.trim() || 'Не вдалося отримати відповідь від моделі.', steps };
    }

    if (parsed.reply !== undefined) {
      return { reply: String(parsed.reply), steps };
    }

    if (parsed.tool) {
      let observation;
      let ok = true;
      try {
        const result = await runTool(adapter, parsed.tool, parsed.args);
        observation = result;
        steps.push({ tool: parsed.tool, args: parsed.args || {}, ok: true, result });
      } catch (e) {
        ok = false;
        observation = { error: e.message };
        steps.push({ tool: parsed.tool, args: parsed.args || {}, ok: false, error: e.message });
      }
      messages.push({ role: 'assistant', content: JSON.stringify(parsed) });
      messages.push({
        role: 'user',
        content: `РЕЗУЛЬТАТ ІНСТРУМЕНТА ${parsed.tool} (${ok ? 'успіх' : 'помилка'}):\n${JSON.stringify(observation).slice(0, 6000)}\n\nПродовжуй. Відповідай лише JSON.`,
      });
      continue;
    }

    return { reply: 'Не зрозумів відповідь моделі. Спробуйте переформулювати запит.', steps };
  }

  return {
    reply: 'Перевищено ліміт кроків агента. Частину дій виконано — перевірте журнал дій нижче.',
    steps,
  };
}
