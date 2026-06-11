// Формування документів: рахунок-фактура (invoice) та акт виконаних робіт (act).

import { round2, formatMoney, moneyToWordsUk } from './money.js';

export const DOC_TYPES = { invoice: 'Рахунок-фактура', act: 'Акт виконаних робіт' };

// Номер документа: ІНВ-2026-0001 / АКТ-2026-0001
export function formatDocNumber(type, year, seq) {
  const prefix = type === 'invoice' ? 'ІНВ' : type === 'act' ? 'АКТ' : 'ДОК';
  return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
}

export function calcItems(items, { vatRate = 0 } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Документ має містити хоча б одну позицію');
  }
  const lines = items.map((it, i) => {
    const qty = Number(it.qty ?? 1);
    const price = round2(it.price);
    if (!it.name) throw new Error(`Позиція ${i + 1}: відсутня назва`);
    if (!(qty > 0)) throw new Error(`Позиція ${i + 1}: кількість має бути > 0`);
    if (!(price >= 0)) throw new Error(`Позиція ${i + 1}: некоректна ціна`);
    return { n: i + 1, name: it.name, unit: it.unit || 'послуга', qty, price, sum: round2(qty * price) };
  });
  const subtotal = round2(lines.reduce((a, l) => a + l.sum, 0));
  const vat = round2(subtotal * vatRate);
  const total = round2(subtotal + vat);
  return { lines, subtotal, vatRate, vat, total };
}

export function buildDocument({ type, number, date, seller, buyer, items, vatRate = 0, note = '' }) {
  if (!DOC_TYPES[type]) throw new Error(`Невідомий тип документа: ${type}`);
  if (!seller?.name) throw new Error('Не вказано постачальника (seller)');
  if (!buyer?.name) throw new Error('Не вказано покупця (buyer)');
  const calc = calcItems(items, { vatRate });
  return {
    type,
    number,
    date: date || new Date().toISOString().slice(0, 10),
    seller,
    buyer,
    ...calc,
    totalInWords: moneyToWordsUk(calc.total),
    note,
    createdAt: new Date().toISOString(),
  };
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function partyBlock(title, p) {
  return `<div class="party"><div class="party-title">${esc(title)}</div>
    <div><b>${esc(p.name)}</b></div>
    ${p.edrpou ? `<div>ЄДРПОУ/РНОКПП: ${esc(p.edrpou)}</div>` : ''}
    ${p.iban ? `<div>IBAN: ${esc(p.iban)}</div>` : ''}
    ${p.bank ? `<div>Банк: ${esc(p.bank)}</div>` : ''}
    ${p.address ? `<div>Адреса: ${esc(p.address)}</div>` : ''}
    ${p.vatStatus ? `<div>${esc(p.vatStatus)}</div>` : ''}
  </div>`;
}

// Друкована форма документа (HTML, готова до друку/PDF через браузер).
export function renderDocumentHtml(doc) {
  const title = DOC_TYPES[doc.type] || 'Документ';
  const isAct = doc.type === 'act';
  const rows = doc.lines.map((l) =>
    `<tr><td>${l.n}</td><td class="l">${esc(l.name)}</td><td>${esc(l.unit)}</td><td>${l.qty}</td><td class="r">${formatMoney(l.price)}</td><td class="r">${formatMoney(l.sum)}</td></tr>`
  ).join('');
  const vatRow = doc.vatRate > 0
    ? `<tr><td colspan="5" class="r b">ПДВ (${Math.round(doc.vatRate * 100)}%):</td><td class="r b">${formatMoney(doc.vat)}</td></tr>`
    : `<tr><td colspan="5" class="r">Без ПДВ</td><td class="r">—</td></tr>`;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8">
<title>${esc(title)} № ${esc(doc.number)}</title>
<style>
  body{font-family:'DejaVu Sans',Arial,sans-serif;font-size:13px;color:#111;max-width:800px;margin:24px auto;padding:0 16px}
  h1{font-size:18px;text-align:center;margin:18px 0 4px}
  .sub{text-align:center;color:#444;margin-bottom:20px}
  .parties{display:flex;gap:24px;margin:16px 0}
  .party{flex:1;border:1px solid #bbb;border-radius:6px;padding:10px 12px}
  .party-title{font-size:11px;text-transform:uppercase;color:#666;margin-bottom:6px}
  table{width:100%;border-collapse:collapse;margin:14px 0}
  th,td{border:1px solid #999;padding:6px 8px;text-align:center}
  th{background:#f1f1f1}
  td.l{text-align:left} td.r{text-align:right} .b{font-weight:bold}
  .words{margin:10px 0;font-style:italic}
  .sign{display:flex;gap:40px;margin-top:40px}
  .sign div{flex:1;border-top:1px solid #333;padding-top:6px;text-align:center;font-size:12px}
  @media print {.noprint{display:none}}
  .noprint{margin:16px 0;text-align:right}
  .noprint button{padding:8px 16px;cursor:pointer}
</style></head><body>
<div class="noprint"><button onclick="window.print()">🖨 Друк / Зберегти PDF</button></div>
<h1>${esc(title)} № ${esc(doc.number)}</h1>
<div class="sub">від ${esc(doc.date)}</div>
<div class="parties">
  ${partyBlock(isAct ? 'Виконавець' : 'Постачальник', doc.seller)}
  ${partyBlock(isAct ? 'Замовник' : 'Покупець', doc.buyer)}
</div>
<table>
  <thead><tr><th>№</th><th>${isAct ? 'Найменування робіт (послуг)' : 'Найменування товару (послуги)'}</th><th>Од.</th><th>К-сть</th><th>Ціна</th><th>Сума</th></tr></thead>
  <tbody>${rows}
  <tr><td colspan="5" class="r b">Разом:</td><td class="r b">${formatMoney(doc.subtotal)}</td></tr>
  ${vatRow}
  <tr><td colspan="5" class="r b">Всього до сплати:</td><td class="r b">${formatMoney(doc.total)}</td></tr>
  </tbody>
</table>
<div class="words"><b>Всього на суму:</b> ${esc(doc.totalInWords)}</div>
${isAct ? '<p>Сторони претензій одна до одної не мають. Роботи (послуги) виконані в повному обсязі та належної якості.</p>' : ''}
${doc.note ? `<p>${esc(doc.note)}</p>` : ''}
<div class="sign">
  <div>${isAct ? 'Виконавець' : 'Постачальник'}: ${esc(doc.seller.director || '_____________')}</div>
  <div>${isAct ? 'Замовник' : 'Покупець'}: ${esc(doc.buyer.director || '_____________')}</div>
</div>
</body></html>`;
}

// Друкована форма пакета платіжок на ЗП.
export function renderPayrollHtml(batch) {
  const lineRows = batch.lines.map((l, i) =>
    `<tr><td>${i + 1}</td><td class="l">${esc(l.name)}</td><td class="l">${esc(l.position)}</td><td class="r">${formatMoney(l.gross)}</td><td class="r">${formatMoney(l.pdfo)}</td><td class="r">${formatMoney(l.vz)}</td><td class="r">${formatMoney(l.net)}</td><td class="r">${formatMoney(l.esv)}</td></tr>`
  ).join('');
  const payRows = batch.payments.map((p, i) =>
    `<tr><td>${i + 1}</td><td class="l">${esc(p.recipient)}</td><td class="l">${esc(p.recipientIban || '—')}</td><td class="r">${formatMoney(p.amount)}</td><td class="l">${esc(p.purpose)}</td></tr>`
  ).join('');
  const t = batch.totals;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8">
<title>Відомість та платіжки на ЗП — ${esc(batch.period)}</title>
<style>
  body{font-family:'DejaVu Sans',Arial,sans-serif;font-size:12px;color:#111;max-width:900px;margin:24px auto;padding:0 16px}
  h1{font-size:17px;text-align:center} h2{font-size:14px;margin-top:28px}
  table{width:100%;border-collapse:collapse;margin:10px 0}
  th,td{border:1px solid #999;padding:5px 7px;text-align:center}
  th{background:#f1f1f1} td.l{text-align:left} td.r{text-align:right} .b{font-weight:bold}
  @media print {.noprint{display:none}}
  .noprint{margin:16px 0;text-align:right}
  .noprint button{padding:8px 16px;cursor:pointer}
</style></head><body>
<div class="noprint"><button onclick="window.print()">🖨 Друк / Зберегти PDF</button></div>
<h1>Розрахунково-платіжна відомість за ${esc(batch.period)}</h1>
${batch.payer ? `<p><b>Платник:</b> ${esc(batch.payer.name)}${batch.payer.edrpou ? `, ЄДРПОУ ${esc(batch.payer.edrpou)}` : ''}${batch.payer.iban ? `, IBAN ${esc(batch.payer.iban)}` : ''}</p>` : ''}
<table>
  <thead><tr><th>№</th><th>ПІБ</th><th>Посада</th><th>Нараховано</th><th>ПДФО (${Math.round(batch.rates.pdfo * 100)}%)</th><th>ВЗ (${Math.round(batch.rates.vz * 100)}%)</th><th>До виплати</th><th>ЄСВ (${Math.round(batch.rates.esv * 100)}%)</th></tr></thead>
  <tbody>${lineRows}
  <tr class="b"><td colspan="3" class="r">Разом:</td><td class="r">${formatMoney(t.gross)}</td><td class="r">${formatMoney(t.pdfo)}</td><td class="r">${formatMoney(t.vz)}</td><td class="r">${formatMoney(t.net)}</td><td class="r">${formatMoney(t.esv)}</td></tr>
  </tbody>
</table>
<h2>Платіжні доручення</h2>
<table>
  <thead><tr><th>№</th><th>Отримувач</th><th>IBAN отримувача</th><th>Сума</th><th>Призначення платежу</th></tr></thead>
  <tbody>${payRows}</tbody>
</table>
<p><b>Загальні витрати роботодавця:</b> ${formatMoney(t.employerCost)}</p>
</body></html>`;
}
