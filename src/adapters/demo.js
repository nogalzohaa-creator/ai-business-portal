// Демо-адаптер: повноцінна міні-CRM на Cloudflare KV.
// Дозволяє клієнту протестувати портал і AI-агента без підключення зовнішніх систем.

const SEED = {
  myCompany: {
    name: 'ТОВ «Приклад Сервіс»',
    edrpou: '12345678',
    iban: 'UA213223130000026007233566001',
    bank: 'АТ «ПриватБанк»',
    address: 'м. Київ, вул. Хрещатик, 1',
    director: 'Шевченко Т.Г.',
    vatStatus: 'Платник єдиного податку 3 група, без ПДВ',
  },
  companies: [
    { id: 'c1', name: 'ТОВ «Будінвест Плюс»', edrpou: '31256789', iban: 'UA903052992990004149123456789', bank: 'АТ «Ощадбанк»', address: 'м. Львів, пр. Свободи, 12', director: 'Коваленко І.П.', email: 'office@budinvest.example', phone: '+380671112233', notes: 'Постійний клієнт, будівельні послуги' },
    { id: 'c2', name: 'ФОП Мельник Олена Василівна', edrpou: '3211456789', iban: 'UA123456780000026001234567890', bank: 'АТ «Монобанк»', address: 'м. Дніпро, вул. Січеславська, 5', director: 'Мельник О.В.', email: 'olena@melnyk.example', phone: '+380502223344', notes: 'Дизайн-послуги, щомісячний абонемент' },
    { id: 'c3', name: 'ТОВ «АгроТех Південь»', edrpou: '40987654', iban: 'UA563071230000026005678901234', bank: 'АТ «Райффайзен Банк»', address: 'м. Одеса, вул. Дерибасівська, 20', director: 'Бондаренко С.М.', email: 'info@agrotech.example', phone: '+380933334455', notes: 'Нові, перший договір на ІТ-підтримку' },
  ],
  employees: [
    { id: 'e1', name: 'Іваненко Петро Олексійович', position: 'Менеджер з продажу', salary: 35000, iban: 'UA111111110000026200000000001', taxId: '3001234567' },
    { id: 'e2', name: 'Сидоренко Марія Іванівна', position: 'Бухгалтер', salary: 42000, iban: 'UA222222220000026200000000002', taxId: '3009876543' },
    { id: 'e3', name: 'Гриценко Андрій Васильович', position: 'Розробник', salary: 78000, iban: 'UA333333330000026200000000003', taxId: '3005554433' },
  ],
  products: [
    { id: 'p1', name: 'ІТ-підтримка (місяць)', unit: 'послуга', price: 25000 },
    { id: 'p2', name: 'Розробка вебсайту', unit: 'послуга', price: 85000 },
    { id: 'p3', name: 'Консультація (година)', unit: 'год', price: 1500 },
    { id: 'p4', name: 'Дизайн макета', unit: 'шт', price: 8000 },
  ],
  documents: [],
  payrollBatches: [],
  counters: {},
};

export class DemoAdapter {
  constructor(kv) {
    this.kv = kv;
  }

  async _data() {
    if (!this._cache) {
      const raw = await this.kv.get('crm:data');
      this._cache = raw ? JSON.parse(raw) : structuredClone(SEED);
      if (!raw) await this._save();
    }
    return this._cache;
  }

  async _save() {
    await this.kv.put('crm:data', JSON.stringify(this._cache));
  }

  async reset() {
    this._cache = structuredClone(SEED);
    await this._save();
    return { ok: true };
  }

  async getMyCompany() {
    return (await this._data()).myCompany;
  }

  async updateMyCompany(patch) {
    const d = await this._data();
    d.myCompany = { ...d.myCompany, ...patch };
    await this._save();
    return d.myCompany;
  }

  async listCompanies(query) {
    const d = await this._data();
    if (!query) return d.companies;
    const q = String(query).toLowerCase();
    return d.companies.filter((c) =>
      [c.name, c.edrpou, c.email, c.notes].some((v) => v && String(v).toLowerCase().includes(q)));
  }

  async getCompany(idOrName) {
    const d = await this._data();
    const s = String(idOrName).toLowerCase();
    const norm = (x) => String(x).toLowerCase().replace(/[«»"'’]/g, ' ').replace(/\s+/g, ' ').trim();
    const ns = norm(idOrName);
    return d.companies.find((c) => c.id === idOrName)
      || d.companies.find((c) => c.name.toLowerCase().includes(s))
      || d.companies.find((c) => norm(c.name).includes(ns))
      // токенний пошук: усі слова запиту присутні в назві ("ТОВ Будінвест Плюс" → «Будінвест Плюс»)
      || d.companies.find((c) => {
        const name = norm(c.name);
        const legal = ['тов', 'фоп', 'пп', 'прат', 'кп', 'ат'];
        const tokens = ns.split(' ').filter((t) => t.length > 1 && !legal.includes(t));
        return tokens.length > 0 && tokens.every((t) => name.includes(t));
      })
      || null;
  }

  async createCompany(company) {
    const d = await this._data();
    const item = { id: 'c' + crypto.randomUUID().slice(0, 8), ...company };
    d.companies.push(item);
    await this._save();
    return item;
  }

  async listEmployees() {
    return (await this._data()).employees;
  }

  async createEmployee(emp) {
    const d = await this._data();
    const item = { id: 'e' + crypto.randomUUID().slice(0, 8), ...emp };
    d.employees.push(item);
    await this._save();
    return item;
  }

  async listProducts() {
    return (await this._data()).products;
  }

  async listDocuments(type) {
    const d = await this._data();
    const docs = d.documents.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return type ? docs.filter((x) => x.type === type) : docs;
  }

  async getDocument(id) {
    const d = await this._data();
    return d.documents.find((x) => x.id === id) || null;
  }

  async saveDocument(doc) {
    const d = await this._data();
    const item = { id: 'd' + crypto.randomUUID().slice(0, 8), ...doc };
    d.documents.push(item);
    await this._save();
    return item;
  }

  async nextNumber(type, year) {
    const d = await this._data();
    const key = `${type}:${year}`;
    d.counters[key] = (d.counters[key] || 0) + 1;
    await this._save();
    return d.counters[key];
  }

  async listPayrollBatches() {
    const d = await this._data();
    return d.payrollBatches.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async getPayrollBatch(id) {
    const d = await this._data();
    return d.payrollBatches.find((x) => x.id === id) || null;
  }

  async savePayrollBatch(batch) {
    const d = await this._data();
    const item = { id: 'pr' + crypto.randomUUID().slice(0, 8), ...batch };
    d.payrollBatches.push(item);
    await this._save();
    return item;
  }
}
