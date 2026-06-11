// Грошові утиліти: форматування сум та сума прописом українською.

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatMoney(n, currency = 'грн') {
  const v = round2(n);
  const [int, frac] = v.toFixed(2).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped},${frac} ${currency}`;
}

// --- Сума прописом (українська) ---

const ONES_M = ['', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const ONES_F = ['', 'одна', 'дві', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const TEENS = ['десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять',
  "п'ятнадцять", 'шістнадцять', 'сімнадцять', 'вісімнадцять', "дев'ятнадцять"];
const TENS = ['', '', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят',
  'сімдесят', 'вісімдесят', "дев'яносто"];
const HUNDREDS = ['', 'сто', 'двісті', 'триста', 'чотириста', "п'ятсот", 'шістсот',
  'сімсот', 'вісімсот', "дев'ятсот"];

// Відмінювання: plural(n, ['гривня','гривні','гривень'])
export function plural(n, forms) {
  const abs = Math.abs(Math.trunc(n));
  const d10 = abs % 10;
  const d100 = abs % 100;
  if (d10 === 1 && d100 !== 11) return forms[0];
  if (d10 >= 2 && d10 <= 4 && (d100 < 10 || d100 >= 20)) return forms[1];
  return forms[2];
}

function tripletToWords(n, feminine) {
  const ones = feminine ? ONES_F : ONES_M;
  const words = [];
  const h = Math.trunc(n / 100);
  const rest = n % 100;
  if (h) words.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    words.push(TEENS[rest - 10]);
  } else {
    const t = Math.trunc(rest / 10);
    const o = rest % 10;
    if (t) words.push(TENS[t]);
    if (o) words.push(ones[o]);
  }
  return words.join(' ');
}

const SCALES = [
  null, // одиниці — без назви
  { forms: ['тисяча', 'тисячі', 'тисяч'], feminine: true },
  { forms: ['мільйон', 'мільйони', 'мільйонів'], feminine: false },
  { forms: ['мільярд', 'мільярди', 'мільярдів'], feminine: false },
];

export function intToWordsUk(n, feminine = false) {
  n = Math.trunc(Math.abs(Number(n)));
  if (n === 0) return 'нуль';
  const triplets = [];
  while (n > 0) {
    triplets.push(n % 1000);
    n = Math.trunc(n / 1000);
  }
  const parts = [];
  for (let i = triplets.length - 1; i >= 0; i--) {
    const t = triplets[i];
    if (!t) continue;
    const scale = SCALES[i];
    const fem = scale ? scale.feminine : feminine;
    parts.push(tripletToWords(t, fem));
    if (scale) parts.push(plural(t, scale.forms));
  }
  return parts.join(' ');
}

// "1234.56" -> "одна тисяча двісті тридцять чотири гривні 56 копійок"
export function moneyToWordsUk(amount) {
  const v = round2(amount);
  const grn = Math.trunc(v);
  const kop = Math.round((v - grn) * 100);
  const grnWords = intToWordsUk(grn, true); // гривня — жіночий рід
  const grnForm = plural(grn, ['гривня', 'гривні', 'гривень']);
  const kopForm = plural(kop, ['копійка', 'копійки', 'копійок']);
  const kopStr = String(kop).padStart(2, '0');
  const phrase = `${grnWords} ${grnForm} ${kopStr} ${kopForm}`;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}
