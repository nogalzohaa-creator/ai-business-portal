// Вхідна точка Cloudflare Worker: маршрутизація API + статичний фронтенд.

import { createAdapter, loadSettings, saveSettings } from './adapters/index.js';
import { runAgent } from './agent/agent.js';
import { getProviderInfo } from './agent/llm.js';
import { buildDocument, formatDocNumber, renderDocumentHtml, renderPayrollHtml } from './domain/documents.js';
import { buildPayrollBatch, DEFAULT_TAX_RATES } from './domain/payroll.js';
import { ASSETS } from './ui/assets.gen.js';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function html(body, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function err(message, status = 400) {
  return json({ error: message }, status);
}

function maskSettings(s) {
  // Не віддаємо секрети на фронтенд у відкритому вигляді.
  return {
    ...s,
    rest: { ...s.rest, apiToken: s.rest.apiToken ? '••••' + s.rest.apiToken.slice(-4) : '' },
    odata1c: { ...s.odata1c, password: s.odata1c.password ? '••••' : '' },
  };
}

function checkAccess(request, env) {
  if (!env.ACCESS_CODE) return true;
  const code = request.headers.get('x-access-code') || new URL(request.url).searchParams.get('code');
  return code === env.ACCESS_CODE;
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (e) {
      return err(e.message || 'Внутрішня помилка', 500);
    }
  },
};

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Статика (без коду доступу — сторінка сама попросить код).
  if (method === 'GET' && (path === '/' || path === '/index.html')) {
    return html(ASSETS['index.html']);
  }
  if (method === 'GET' && ASSETS[path.slice(1)]) {
    const name = path.slice(1);
    const type = name.endsWith('.js') ? 'application/javascript; charset=utf-8'
      : name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/plain; charset=utf-8';
    return new Response(ASSETS[name], { headers: { 'Content-Type': type } });
  }

  // Перевірка доступу для API та друкованих форм.
  if (!checkAccess(request, env)) {
    return path.startsWith('/api/') ? err('Невірний код доступу', 401) : html('<h3>401 — потрібен код доступу (?code=...)</h3>', 401);
  }

  const settings = await loadSettings(env.DB);
  const adapter = createAdapter(env.DB, settings);

  // --- Стан ---
  if (method === 'GET' && path === '/api/state') {
    return json({
      mode: settings.mode,
      llm: getProviderInfo(env, settings.aiModel),
      myCompany: await adapter.getMyCompany(),
      accessProtected: Boolean(env.ACCESS_CODE),
    });
  }

  // --- Налаштування інтеграцій ---
  if (method === 'GET' && path === '/api/settings') {
    return json(maskSettings(settings));
  }
  if (method === 'PUT' && path === '/api/settings') {
    const body = await request.json();
    // Якщо секрет прийшов замаскованим — зберігаємо старий.
    if (body?.rest?.apiToken?.startsWith('••••')) body.rest.apiToken = settings.rest.apiToken;
    if (body?.odata1c?.password === '••••') body.odata1c.password = settings.odata1c.password;
    const saved = await saveSettings(env.DB, { ...settings, ...body });
    return json(maskSettings(saved));
  }
  if (method === 'PUT' && path === '/api/my-company') {
    const body = await request.json();
    return json(await adapter.updateMyCompany(body));
  }
  if (method === 'POST' && path === '/api/integration/test') {
    const body = await request.json().catch(() => ({}));
    const testSettings = { ...settings, ...body };
    try {
      const testAdapter = createAdapter(env.DB, testSettings);
      const companies = await testAdapter.listCompanies();
      return json({ ok: true, companiesFound: Array.isArray(companies) ? companies.length : 0 });
    } catch (e) {
      return json({ ok: false, error: e.message });
    }
  }

  // --- CRM ---
  if (method === 'GET' && path === '/api/companies') {
    return json(await adapter.listCompanies(url.searchParams.get('query') || ''));
  }
  if (method === 'POST' && path === '/api/companies') {
    const body = await request.json();
    if (!body?.name) return err('Потрібна назва компанії');
    return json(await adapter.createCompany(body), 201);
  }
  if (method === 'GET' && path === '/api/employees') {
    return json(await adapter.listEmployees());
  }
  if (method === 'POST' && path === '/api/employees') {
    const body = await request.json();
    if (!body?.name || !(Number(body?.salary) > 0)) return err('Потрібні імʼя та оклад > 0');
    return json(await adapter.createEmployee({ ...body, salary: Number(body.salary) }), 201);
  }
  if (method === 'GET' && path === '/api/products') {
    return json(await adapter.listProducts());
  }

  // --- Документи ---
  if (method === 'GET' && path === '/api/documents') {
    return json(await adapter.listDocuments(url.searchParams.get('type') || ''));
  }
  if (method === 'POST' && (path === '/api/documents/invoice' || path === '/api/documents/act')) {
    const type = path.endsWith('invoice') ? 'invoice' : 'act';
    const body = await request.json();
    const buyer = body.buyerId ? await adapter.getCompany(body.buyerId) : body.buyer;
    if (!buyer) return err('Не знайдено компанію-контрагента');
    const seller = await adapter.getMyCompany();
    const year = new Date().getFullYear();
    const seq = await adapter.nextNumber(type, year);
    const doc = buildDocument({
      type,
      number: formatDocNumber(type, year, seq),
      date: body.date,
      seller,
      buyer,
      items: body.items,
      vatRate: Number(body.vatRate || 0),
      note: body.note || '',
    });
    const saved = await adapter.saveDocument(doc);
    return json(saved, 201);
  }
  if (method === 'GET' && path.startsWith('/print/doc/')) {
    const doc = await adapter.getDocument(path.split('/').pop());
    if (!doc) return html('<h3>Документ не знайдено</h3>', 404);
    return html(renderDocumentHtml(doc));
  }

  // --- Зарплата ---
  if (method === 'GET' && path === '/api/payroll') {
    return json(await adapter.listPayrollBatches());
  }
  if (method === 'POST' && path === '/api/payroll') {
    const body = await request.json();
    if (!body?.period) return err('Вкажіть період (напр. «червень 2026»)');
    let employees = await adapter.listEmployees();
    if (Array.isArray(body.employeeIds) && body.employeeIds.length) {
      employees = employees.filter((e) => body.employeeIds.includes(e.id));
    }
    if (!employees.length) return err('Не знайдено працівників');
    const payer = await adapter.getMyCompany();
    const batch = buildPayrollBatch({ employees, period: body.period, rates: DEFAULT_TAX_RATES, payer });
    return json(await adapter.savePayrollBatch(batch), 201);
  }
  if (method === 'GET' && path.startsWith('/print/payroll/')) {
    const batch = await adapter.getPayrollBatch(path.split('/').pop());
    if (!batch) return html('<h3>Відомість не знайдено</h3>', 404);
    return html(renderPayrollHtml(batch));
  }

  // --- AI-агент ---
  if (method === 'POST' && path === '/api/agent/chat') {
    const body = await request.json();
    const history = Array.isArray(body?.messages) ? body.messages : [];
    if (!history.length) return err('Порожнє повідомлення');
    const result = await runAgent({ env, adapter, history, model: settings.aiModel });
    return json(result);
  }

  // --- Демо ---
  if (method === 'POST' && path === '/api/demo/reset') {
    await adapter.reset();
    return json({ ok: true });
  }

  if (path.startsWith('/api/')) return err('Не знайдено', 404);
  // SPA fallback
  return html(ASSETS['index.html']);
}
