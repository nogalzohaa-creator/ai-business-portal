import { describe, it, expect } from 'bun:test';
import { extractJson, runAgent } from '../src/agent/agent.js';
import { runTool } from '../src/agent/tools.js';
import { DemoAdapter } from '../src/adapters/demo.js';
import { makeKv, makeFakeAI } from './helpers.js';

describe('extractJson', () => {
  it('парсить чистий JSON', () => {
    expect(extractJson('{"reply":"ок"}')).toEqual({ reply: 'ок' });
  });
  it('парсить JSON у markdown-блоці', () => {
    expect(extractJson('```json\n{"tool":"list_companies","args":{}}\n```')).toEqual({ tool: 'list_companies', args: {} });
  });
  it('парсить JSON із зайвим текстом довкола', () => {
    expect(extractJson('Ось відповідь: {"reply":"готово"} дякую')).toEqual({ reply: 'готово' });
  });
  it('коректно обробляє вкладені дужки та лапки', () => {
    const obj = extractJson('{"tool":"create_invoice","args":{"company":"ТОВ {Тест}","items":[{"name":"A \\"x\\"","qty":1,"price":5}]}}');
    expect(obj.args.company).toBe('ТОВ {Тест}');
    expect(obj.args.items[0].name).toBe('A "x"');
  });
  it('повертає null для не-JSON', () => {
    expect(extractJson('просто текст')).toBeNull();
    expect(extractJson('')).toBeNull();
  });
});

describe('інструменти агента (runTool)', () => {
  it('list_companies / get_company', async () => {
    const adapter = new DemoAdapter(makeKv());
    const list = await runTool(adapter, 'list_companies', {});
    expect(list.length).toBeGreaterThan(0);
    const one = await runTool(adapter, 'get_company', { idOrName: 'Будінвест' });
    expect(one.name).toContain('Будінвест');
  });

  it('create_invoice бере ціну з прайсу, якщо не вказано', async () => {
    const adapter = new DemoAdapter(makeKv());
    const r = await runTool(adapter, 'create_invoice', {
      company: 'Будінвест',
      items: [{ name: 'ІТ-підтримка', qty: 1 }],
    });
    expect(r.total).toBe(25000);
    expect(r.number).toMatch(/^ІНВ-\d{4}-0001$/);
    expect(r.printUrl).toContain('/print/doc/');
  });

  it('create_act зберігає документ у CRM', async () => {
    const adapter = new DemoAdapter(makeKv());
    await runTool(adapter, 'create_act', {
      company: 'Мельник',
      items: [{ name: 'Консультація (година)', qty: 5 }],
    });
    const docs = await adapter.listDocuments('act');
    expect(docs.length).toBe(1);
    expect(docs[0].total).toBe(7500);
  });

  it('create_payroll формує платіжки для всіх працівників', async () => {
    const adapter = new DemoAdapter(makeKv());
    const r = await runTool(adapter, 'create_payroll', { period: 'червень 2026' });
    expect(r.employees).toBe(3);
    expect(r.payments.length).toBe(6); // 3 виплати + ПДФО + ВЗ + ЄСВ
    expect(r.printUrl).toContain('/print/payroll/');
  });

  it('помилка для невідомої компанії', async () => {
    const adapter = new DemoAdapter(makeKv());
    await expect(runTool(adapter, 'create_invoice', {
      company: 'Неіснуюча Компанія XYZ',
      items: [{ name: 'A', price: 1 }],
    })).rejects.toThrow(/не знайдено/i);
  });

  it('помилка для невідомого інструмента', async () => {
    const adapter = new DemoAdapter(makeKv());
    await expect(runTool(adapter, 'hack_the_bank', {})).rejects.toThrow(/Невідомий інструмент/);
  });
});

describe('runAgent (повний цикл з фейковою LLM)', () => {
  it('виконує інструмент і дає фінальну відповідь', async () => {
    const kv = makeKv();
    const adapter = new DemoAdapter(kv);
    const env = {
      AI: makeFakeAI([
        { tool: 'create_invoice', args: { company: 'Будінвест', items: [{ name: 'ІТ-підтримка', qty: 1 }] } },
        { reply: 'Рахунок виписано на 25 000 грн.' },
      ]),
      DB: kv,
    };
    const r = await runAgent({ env, adapter, history: [{ role: 'user', content: 'Випиши рахунок Будінвесту за ІТ-підтримку' }] });
    expect(r.reply).toContain('25 000');
    expect(r.steps.length).toBe(1);
    expect(r.steps[0].ok).toBe(true);
    expect(r.steps[0].tool).toBe('create_invoice');
    const docs = await adapter.listDocuments('invoice');
    expect(docs.length).toBe(1);
  });

  it('передає помилку інструмента назад у модель', async () => {
    const kv = makeKv();
    const adapter = new DemoAdapter(kv);
    const env = {
      AI: makeFakeAI([
        { tool: 'get_company', args: { idOrName: 'Невідома Фірма' } },
        { reply: 'Такої компанії немає в CRM. Створити її?' },
      ]),
      DB: kv,
    };
    const r = await runAgent({ env, adapter, history: [{ role: 'user', content: 'Знайди Невідому Фірму' }] });
    expect(r.steps[0].ok).toBe(false);
    expect(r.reply).toContain('CRM');
  });

  it('текстова відповідь без JSON вважається фінальною', async () => {
    const kv = makeKv();
    const adapter = new DemoAdapter(kv);
    const env = { AI: makeFakeAI(['Вітаю! Чим допомогти?']), DB: kv };
    const r = await runAgent({ env, adapter, history: [{ role: 'user', content: 'Привіт' }] });
    expect(r.reply).toBe('Вітаю! Чим допомогти?');
    expect(r.steps.length).toBe(0);
  });

  it('зупиняється на ліміті кроків', async () => {
    const kv = makeKv();
    const adapter = new DemoAdapter(kv);
    // Модель «зациклилась» — завжди викликає інструмент.
    const env = { AI: makeFakeAI([{ tool: 'list_companies', args: {} }]), DB: kv };
    const r = await runAgent({ env, adapter, history: [{ role: 'user', content: 'тест' }] });
    expect(r.steps.length).toBe(8);
    expect(r.reply).toContain('ліміт');
  });
});

describe('extractAiText (нормалізація відповідей Workers AI)', () => {
  it('обробляє всі відомі формати', async () => {
    const { extractAiText } = await import('../src/agent/llm.js');
    expect(extractAiText('текст')).toBe('текст');
    expect(extractAiText({ response: 'текст' })).toBe('текст');
    expect(extractAiText({ response: { reply: 'ок' } })).toBe('{"reply":"ок"}');
    expect(extractAiText({ choices: [{ message: { content: 'текст' } }] })).toBe('текст');
    expect(extractAiText({ choices: [{ message: { content: [{ text: 'а' }, { text: 'б' }] } }] })).toBe('аб');
    expect(extractAiText({ result: { response: 'текст' } })).toBe('текст');
    expect(extractAiText(null)).toBe('');
  });
});

describe('нечіткий пошук компаній', () => {
  it('знаходить компанію попри лапки та форму власності', async () => {
    const adapter = new DemoAdapter(makeKv());
    const c1 = await adapter.getCompany('ТОВ Будінвест Плюс');
    expect(c1?.name).toContain('Будінвест');
    const c2 = await adapter.getCompany('будінвест плюс');
    expect(c2?.name).toContain('Будінвест');
    expect(await adapter.getCompany('Неіснуюча Фірма')).toBeNull();
  });
});
