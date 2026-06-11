// Інструменти AI-агента: операції над CRM та документами.
// Кожен інструмент: { name, description, params, run(adapter, args) }.

import { buildDocument, formatDocNumber } from '../domain/documents.js';
import { buildPayrollBatch, DEFAULT_TAX_RATES } from '../domain/payroll.js';

export const TOOLS = [
  {
    name: 'list_companies',
    description: 'Список компаній (контрагентів) у CRM. Можна фільтрувати за назвою/ЄДРПОУ.',
    params: { query: 'рядок пошуку (необовʼязково)' },
    async run(adapter, args) {
      return adapter.listCompanies(args?.query);
    },
  },
  {
    name: 'get_company',
    description: 'Знайти одну компанію за id або частиною назви.',
    params: { idOrName: 'id або частина назви компанії (обовʼязково)' },
    async run(adapter, args) {
      if (!args?.idOrName) throw new Error('Потрібен параметр idOrName');
      const c = await adapter.getCompany(args.idOrName);
      if (!c) throw new Error(`Компанію «${args.idOrName}» не знайдено в CRM`);
      return c;
    },
  },
  {
    name: 'create_company',
    description: 'Створити нову компанію (контрагента) в CRM.',
    params: { name: 'назва (обовʼязково)', edrpou: 'ЄДРПОУ', iban: 'IBAN', address: 'адреса', email: 'email', phone: 'телефон', notes: 'нотатки' },
    async run(adapter, args) {
      if (!args?.name) throw new Error('Потрібна назва компанії');
      return adapter.createCompany(args);
    },
  },
  {
    name: 'list_employees',
    description: 'Список працівників з посадами та окладами.',
    params: {},
    async run(adapter) {
      return adapter.listEmployees();
    },
  },
  {
    name: 'list_products',
    description: 'Список товарів/послуг з цінами (прайс).',
    params: {},
    async run(adapter) {
      return adapter.listProducts();
    },
  },
  {
    name: 'list_documents',
    description: 'Список виписаних документів (рахунки та акти).',
    params: { type: "'invoice' або 'act' (необовʼязково)" },
    async run(adapter, args) {
      return adapter.listDocuments(args?.type);
    },
  },
  {
    name: 'create_invoice',
    description: 'Виписати рахунок-фактуру компанії. items: [{name, qty, price, unit}]. Якщо ціни немає — візьми з прайсу (list_products).',
    params: { company: 'id або назва компанії-покупця (обовʼязково)', items: 'масив позицій [{name, qty, price, unit}] (обовʼязково)', date: 'дата YYYY-MM-DD (необовʼязково)', note: 'примітка' },
    async run(adapter, args) {
      return createDoc(adapter, 'invoice', args);
    },
  },
  {
    name: 'create_act',
    description: 'Сформувати акт виконаних робіт для компанії. items: [{name, qty, price, unit}].',
    params: { company: 'id або назва компанії-замовника (обовʼязково)', items: 'масив позицій [{name, qty, price, unit}] (обовʼязково)', date: 'дата YYYY-MM-DD (необовʼязково)', note: 'примітка' },
    async run(adapter, args) {
      return createDoc(adapter, 'act', args);
    },
  },
  {
    name: 'create_payroll',
    description: 'Сформувати відомість та платіжки на зарплату за період (виплати працівникам + ПДФО, ВЗ, ЄСВ). Якщо employeeIds не вказано — для всіх працівників.',
    params: { period: "період, напр. 'червень 2026' (обовʼязково)", employeeIds: 'масив id працівників (необовʼязково)' },
    async run(adapter, args) {
      if (!args?.period) throw new Error('Вкажіть період, напр. «червень 2026»');
      let employees = await adapter.listEmployees();
      if (Array.isArray(args.employeeIds) && args.employeeIds.length) {
        employees = employees.filter((e) => args.employeeIds.includes(e.id));
      }
      if (!employees.length) throw new Error('Не знайдено працівників для відомості');
      const payer = await adapter.getMyCompany();
      const batch = buildPayrollBatch({ employees, period: args.period, rates: DEFAULT_TAX_RATES, payer });
      const saved = await adapter.savePayrollBatch(batch);
      return {
        ...summaryOfBatch(saved),
        printUrl: `/print/payroll/${saved.id}`,
      };
    },
  },
];

async function createDoc(adapter, type, args) {
  if (!args?.company) throw new Error('Вкажіть компанію');
  if (!Array.isArray(args.items) || !args.items.length) throw new Error('Вкажіть позиції (items)');
  const buyer = await adapter.getCompany(args.company);
  if (!buyer) throw new Error(`Компанію «${args.company}» не знайдено в CRM. Спершу створіть її (create_company).`);
  // Якщо в позиції немає ціни — шукаємо в прайсі.
  const products = await adapter.listProducts();
  const items = args.items.map((it) => {
    if (it.price === undefined || it.price === null || it.price === '') {
      const p = products.find((x) => x.name.toLowerCase().includes(String(it.name).toLowerCase())
        || String(it.name).toLowerCase().includes(x.name.toLowerCase()));
      if (!p) throw new Error(`Не знайдено ціну для «${it.name}» — вкажіть price або додайте в прайс`);
      return { ...it, price: p.price, unit: it.unit || p.unit };
    }
    return it;
  });
  const seller = await adapter.getMyCompany();
  const year = new Date().getFullYear();
  const seq = await adapter.nextNumber(type, year);
  const number = formatDocNumber(type, year, seq);
  const doc = buildDocument({ type, number, date: args.date, seller, buyer, items, note: args.note || '' });
  const saved = await adapter.saveDocument(doc);
  return {
    id: saved.id,
    type: saved.type,
    number: saved.number,
    date: saved.date,
    buyer: saved.buyer.name,
    total: saved.total,
    totalInWords: saved.totalInWords,
    printUrl: `/print/doc/${saved.id}`,
  };
}

function summaryOfBatch(b) {
  return {
    id: b.id,
    period: b.period,
    employees: b.lines.length,
    totals: b.totals,
    payments: b.payments.map((p) => ({ recipient: p.recipient, amount: p.amount })),
  };
}

export function toolsDescription() {
  return TOOLS.map((t) => {
    const params = Object.entries(t.params).map(([k, v]) => `      - ${k}: ${v}`).join('\n');
    return `  • ${t.name} — ${t.description}\n${params || '      (без параметрів)'}`;
  }).join('\n');
}

export async function runTool(adapter, name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Невідомий інструмент: ${name}`);
  return tool.run(adapter, args || {});
}
