// Інтеграційні тести HTTP API воркера (повний цикл запит → відповідь).
import { describe, it, expect, beforeEach } from 'bun:test';
import worker from '../src/index.js';
import { makeKv, makeFakeAI } from './helpers.js';

let env;

beforeEach(() => {
  env = { DB: makeKv(), AI: makeFakeAI([{ reply: 'ок' }]) };
});

function req(path, options = {}) {
  options.headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  return worker.fetch(new Request('https://portal.test' + path, options), env);
}

describe('статика', () => {
  it('віддає головну сторінку', async () => {
    const res = await req('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('БізнесПортал');
    expect(html).toContain('app.js');
  });
  it('віддає app.js та styles.css', async () => {
    expect((await req('/app.js')).status).toBe(200);
    expect((await req('/styles.css')).status).toBe(200);
  });
});

describe('код доступу', () => {
  it('блокує API без коду, пропускає з кодом', async () => {
    env.ACCESS_CODE = 'secret1';
    expect((await req('/api/state')).status).toBe(401);
    const ok = await req('/api/state', { headers: { 'x-access-code': 'secret1' } });
    expect(ok.status).toBe(200);
  });
  it('без ACCESS_CODE доступ відкритий', async () => {
    expect((await req('/api/state')).status).toBe(200);
  });
});

describe('стан та налаштування', () => {
  it('GET /api/state повертає режим та LLM', async () => {
    const data = await (await req('/api/state')).json();
    expect(data.mode).toBe('demo');
    expect(data.llm.provider).toBe('workers-ai');
    expect(data.myCompany.name).toBeTruthy();
  });
  it('PUT /api/settings зберігає та маскує секрети', async () => {
    const res = await req('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ mode: 'rest', rest: { baseUrl: 'https://crm.example.com/api', apiToken: 'token12345' } }),
    });
    const data = await res.json();
    expect(data.mode).toBe('rest');
    expect(data.rest.apiToken).toContain('••••');
    expect(data.rest.apiToken).not.toContain('token1');
  });
  it('повторне збереження з маскованим токеном не затирає секрет', async () => {
    await req('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ mode: 'rest', rest: { baseUrl: 'https://x.com', apiToken: 'realtoken99' } }),
    });
    await req('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ mode: 'rest', rest: { baseUrl: 'https://x.com', apiToken: '••••en99' } }),
    });
    const raw = JSON.parse(await env.DB.get('settings:integration'));
    expect(raw.rest.apiToken).toBe('realtoken99');
  });
});

describe('CRM API', () => {
  it('список та пошук контрагентів', async () => {
    const all = await (await req('/api/companies')).json();
    expect(all.length).toBe(3);
    const found = await (await req('/api/companies?query=Будінвест')).json();
    expect(found.length).toBe(1);
  });
  it('створення контрагента та валідація', async () => {
    const bad = await req('/api/companies', { method: 'POST', body: JSON.stringify({}) });
    expect(bad.status).toBe(400);
    const ok = await req('/api/companies', { method: 'POST', body: JSON.stringify({ name: 'ТОВ «Новий»', edrpou: '99999999' }) });
    expect(ok.status).toBe(201);
    const all = await (await req('/api/companies')).json();
    expect(all.length).toBe(4);
  });
  it('працівники: створення з валідацією', async () => {
    const bad = await req('/api/employees', { method: 'POST', body: JSON.stringify({ name: 'Тест', salary: 0 }) });
    expect(bad.status).toBe(400);
    const ok = await req('/api/employees', { method: 'POST', body: JSON.stringify({ name: 'Тест Т.Т.', salary: 20000 }) });
    expect(ok.status).toBe(201);
  });
});

describe('документи', () => {
  it('створює рахунок і віддає друковану форму', async () => {
    const companies = await (await req('/api/companies')).json();
    const res = await req('/api/documents/invoice', {
      method: 'POST',
      body: JSON.stringify({ buyerId: companies[0].id, items: [{ name: 'Послуга', qty: 2, price: 500 }] }),
    });
    expect(res.status).toBe(201);
    const doc = await res.json();
    expect(doc.total).toBe(1000);
    expect(doc.number).toMatch(/^ІНВ-/);
    const print = await req('/print/doc/' + doc.id);
    expect(print.status).toBe(200);
    expect(await print.text()).toContain(doc.number);
  });
  it('нумерація послідовна', async () => {
    const companies = await (await req('/api/companies')).json();
    const make = () => req('/api/documents/act', {
      method: 'POST',
      body: JSON.stringify({ buyerId: companies[0].id, items: [{ name: 'A', qty: 1, price: 1 }] }),
    });
    const d1 = await (await make()).json();
    const d2 = await (await make()).json();
    expect(d1.number).toBe('АКТ-' + new Date().getFullYear() + '-0001');
    expect(d2.number).toBe('АКТ-' + new Date().getFullYear() + '-0002');
  });
});

describe('зарплата', () => {
  it('формує відомість і друковану форму', async () => {
    const res = await req('/api/payroll', { method: 'POST', body: JSON.stringify({ period: 'червень 2026' }) });
    expect(res.status).toBe(201);
    const batch = await res.json();
    expect(batch.lines.length).toBe(3);
    expect(batch.payments.length).toBe(6);
    const print = await req('/print/payroll/' + batch.id);
    expect(print.status).toBe(200);
    expect(await print.text()).toContain('червень 2026');
  });
  it('валідує період', async () => {
    const res = await req('/api/payroll', { method: 'POST', body: JSON.stringify({}) });
    expect(res.status).toBe(400);
  });
});

describe('AI-агент через HTTP', () => {
  it('відповідає на повідомлення', async () => {
    const res = await req('/api/agent/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Привіт' }] }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.reply).toBe('ок');
  });
  it('агент створює документ через інструмент', async () => {
    env.AI = makeFakeAI([
      { tool: 'create_invoice', args: { company: 'Будінвест', items: [{ name: 'Розробка вебсайту', qty: 1 }] } },
      { reply: 'Готово! Рахунок створено.' },
    ]);
    const res = await req('/api/agent/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Випиши рахунок' }] }),
    });
    const data = await res.json();
    expect(data.steps[0].ok).toBe(true);
    expect(data.steps[0].result.total).toBe(85000);
    const docs = await (await req('/api/documents?type=invoice')).json();
    expect(docs.length).toBe(1);
  });
});

describe('демо-скидання', () => {
  it('відновлює початкові дані', async () => {
    await req('/api/companies', { method: 'POST', body: JSON.stringify({ name: 'Зайвий' }) });
    await req('/api/demo/reset', { method: 'POST' });
    const all = await (await req('/api/companies')).json();
    expect(all.length).toBe(3);
  });
});
