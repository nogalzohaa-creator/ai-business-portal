// Адаптер для 1С:Підприємство через стандартний інтерфейс OData.
//
// Як увімкнути OData в 1С: конфігуратор → "Стандартний інтерфейс OData",
// або обробкою: ПараметрыСтандартногоИнтерфейсаOData. Публікація бази на
// веб-сервері (Apache/IIS) дає URL виду: https://server/base/odata/standard.odata/
//
// Назви обʼєктів метаданих відрізняються між конфігураціями (БП, УТ, BAS),
// тому вони налаштовуються (settings.integration.entities). Значення за
// замовчуванням — типові для BAS Бухгалтерія / 1С:Бухгалтерія.

import { DemoAdapter } from './demo.js';

const DEFAULT_ENTITIES = {
  companies: 'Catalog_Контрагенты',
  companyFields: { id: 'Ref_Key', name: 'Description', edrpou: 'КодПоЕДРПОУ' },
  employees: 'Catalog_ФизическиеЛица',
  employeeFields: { id: 'Ref_Key', name: 'Description' },
  products: 'Catalog_Номенклатура',
  productFields: { id: 'Ref_Key', name: 'Description' },
};

export class OData1CAdapter {
  constructor(kv, config) {
    this.kv = kv;
    this.baseUrl = String(config.baseUrl || '').replace(/\/+$/, '');
    this.auth = 'Basic ' + btoa(`${config.username || ''}:${config.password || ''}`);
    this.entities = { ...DEFAULT_ENTITIES, ...(config.entities || {}) };
    this.local = new DemoAdapter(kv); // документи/лічильники/ЗП — локально
    if (!this.baseUrl) throw new Error('Не вказано baseUrl для 1С OData');
  }

  async _get(entity, params = {}) {
    const qs = new URLSearchParams({ $format: 'json', $top: '100', ...params });
    const res = await fetch(`${this.baseUrl}/${entity}?${qs}`, {
      headers: { Authorization: this.auth, Accept: 'application/json' },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`1С OData ${res.status}: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    return data.value || [];
  }

  _mapCompany(row) {
    const f = this.entities.companyFields;
    return {
      id: row[f.id],
      name: row[f.name],
      edrpou: row[f.edrpou] || row['КодПоЕДРПОУ'] || row['ИНН'] || '',
      address: row['Адрес'] || '',
      raw1c: true,
    };
  }

  async _tryRemote(fn, fallback) {
    try { return await fn(); } catch (e) { return fallback(); }
  }

  async getMyCompany() { return this.local.getMyCompany(); }
  async updateMyCompany(patch) { return this.local.updateMyCompany(patch); }
  async reset() { return this.local.reset(); }

  async listCompanies(query) {
    return this._tryRemote(async () => {
      const params = {};
      if (query) {
        const f = this.entities.companyFields;
        params['$filter'] = `substringof('${String(query).replace(/'/g, "''")}', ${f.name})`;
      }
      const rows = await this._get(this.entities.companies, params);
      return rows.filter((r) => !r.IsFolder).map((r) => this._mapCompany(r));
    }, () => this.local.listCompanies(query));
  }

  async getCompany(idOrName) {
    const list = await this.listCompanies();
    const s = String(idOrName).toLowerCase();
    return list.find((c) => c.id === idOrName)
      || list.find((c) => (c.name || '').toLowerCase().includes(s))
      || null;
  }

  async createCompany(company) { return this.local.createCompany(company); }

  async listEmployees() {
    return this._tryRemote(async () => {
      const f = this.entities.employeeFields;
      const rows = await this._get(this.entities.employees);
      return rows.filter((r) => !r.IsFolder).map((r) => ({
        id: r[f.id], name: r[f.name], position: '', salary: 0, raw1c: true,
      }));
    }, () => this.local.listEmployees());
  }

  async createEmployee(emp) { return this.local.createEmployee(emp); }

  async listProducts() {
    return this._tryRemote(async () => {
      const f = this.entities.productFields;
      const rows = await this._get(this.entities.products);
      return rows.filter((r) => !r.IsFolder).map((r) => ({
        id: r[f.id], name: r[f.name], unit: 'шт', price: Number(r['Цена'] || 0), raw1c: true,
      }));
    }, () => this.local.listProducts());
  }

  async listDocuments(type) { return this.local.listDocuments(type); }
  async getDocument(id) { return this.local.getDocument(id); }
  async saveDocument(doc) { return this.local.saveDocument(doc); }
  async nextNumber(type, year) { return this.local.nextNumber(type, year); }
  async listPayrollBatches() { return this.local.listPayrollBatches(); }
  async getPayrollBatch(id) { return this.local.getPayrollBatch(id); }
  async savePayrollBatch(batch) { return this.local.savePayrollBatch(batch); }
}
