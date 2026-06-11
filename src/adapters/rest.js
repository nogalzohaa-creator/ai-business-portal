// Адаптер для власної (індивідуальної) CRM через REST API.
//
// Контракт API, який має реалізувати CRM клієнта (див. docs/CRM_API_CONTRACT.md):
//   GET    {baseUrl}/companies?query=...      -> [{id, name, edrpou, iban, bank, address, director, email, phone, notes}]
//   GET    {baseUrl}/companies/{id}           -> {...}
//   POST   {baseUrl}/companies                -> {...}
//   GET    {baseUrl}/employees                -> [{id, name, position, salary, iban, taxId}]
//   GET    {baseUrl}/products                 -> [{id, name, unit, price}]
//   GET    {baseUrl}/documents?type=...       -> [{...}]
//   GET    {baseUrl}/documents/{id}           -> {...}
//   POST   {baseUrl}/documents                -> {...}
//   POST   {baseUrl}/payroll-batches          -> {...}
//   GET    {baseUrl}/payroll-batches          -> [{...}]
// Авторизація: заголовок Authorization: Bearer {apiToken}.
//
// Документи та лічильники номерів зберігаються локально (KV), якщо CRM
// не реалізує відповідні ендпоїнти — портал працює в "гібридному" режимі.

import { DemoAdapter } from './demo.js';

export class RestCrmAdapter {
  constructor(kv, config) {
    this.kv = kv;
    this.baseUrl = String(config.baseUrl || '').replace(/\/+$/, '');
    this.token = config.apiToken || '';
    this.local = new DemoAdapter(kv); // локальний резерв для документів/лічильників
    if (!this.baseUrl) throw new Error('Не вказано baseUrl для CRM');
  }

  async _fetch(path, options = {}) {
    const res = await fetch(this.baseUrl + path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(options.headers || {}),
      },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`CRM API ${res.status}: ${text.slice(0, 300)}`);
    }
    return res.json();
  }

  async _tryRemote(fn, fallback) {
    try {
      const r = await fn();
      if (r !== null && r !== undefined) return r;
    } catch (e) {
      // CRM недоступна або ендпоїнт не реалізовано — використовуємо локальне сховище
    }
    return fallback();
  }

  async getMyCompany() { return this.local.getMyCompany(); }
  async updateMyCompany(patch) { return this.local.updateMyCompany(patch); }
  async reset() { return this.local.reset(); }

  async listCompanies(query) {
    const q = query ? `?query=${encodeURIComponent(query)}` : '';
    return this._tryRemote(() => this._fetch(`/companies${q}`), () => this.local.listCompanies(query));
  }

  async getCompany(idOrName) {
    return this._tryRemote(async () => {
      const byId = await this._fetch(`/companies/${encodeURIComponent(idOrName)}`);
      if (byId) return byId;
      const list = await this._fetch(`/companies?query=${encodeURIComponent(idOrName)}`);
      return Array.isArray(list) && list.length ? list[0] : null;
    }, () => this.local.getCompany(idOrName));
  }

  async createCompany(company) {
    return this._tryRemote(
      () => this._fetch('/companies', { method: 'POST', body: JSON.stringify(company) }),
      () => this.local.createCompany(company),
    );
  }

  async listEmployees() {
    return this._tryRemote(() => this._fetch('/employees'), () => this.local.listEmployees());
  }

  async createEmployee(emp) { return this.local.createEmployee(emp); }

  async listProducts() {
    return this._tryRemote(() => this._fetch('/products'), () => this.local.listProducts());
  }

  async listDocuments(type) {
    const q = type ? `?type=${encodeURIComponent(type)}` : '';
    return this._tryRemote(() => this._fetch(`/documents${q}`), () => this.local.listDocuments(type));
  }

  async getDocument(id) {
    return this._tryRemote(() => this._fetch(`/documents/${encodeURIComponent(id)}`), () => this.local.getDocument(id));
  }

  async saveDocument(doc) {
    // Завжди зберігаємо локально (для друкованих форм) і намагаємось продублювати у CRM.
    const saved = await this.local.saveDocument(doc);
    try {
      await this._fetch('/documents', { method: 'POST', body: JSON.stringify(saved) });
    } catch (e) { /* CRM може не приймати документи — це не помилка */ }
    return saved;
  }

  async nextNumber(type, year) { return this.local.nextNumber(type, year); }

  async listPayrollBatches() {
    return this._tryRemote(() => this._fetch('/payroll-batches'), () => this.local.listPayrollBatches());
  }

  async getPayrollBatch(id) { return this.local.getPayrollBatch(id); }

  async savePayrollBatch(batch) {
    const saved = await this.local.savePayrollBatch(batch);
    try {
      await this._fetch('/payroll-batches', { method: 'POST', body: JSON.stringify(saved) });
    } catch (e) { /* необовʼязковий ендпоїнт */ }
    return saved;
  }
}
