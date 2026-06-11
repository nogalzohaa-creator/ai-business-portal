// Генерує src/ui/assets.gen.js зі статичних файлів public/.
// Запуск: bun scripts/build.js  (або: bun run build)

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const outFile = join(root, 'src', 'ui', 'assets.gen.js');

const assets = {};
for (const name of readdirSync(publicDir)) {
  assets[name] = readFileSync(join(publicDir, name), 'utf8');
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(
  outFile,
  '// ЗГЕНЕРОВАНО АВТОМАТИЧНО з public/ — не редагуйте вручну. Запустіть: bun run build\n' +
  'export const ASSETS = ' + JSON.stringify(assets) + ';\n',
);
console.log(`✔ Зібрано ${Object.keys(assets).length} файлів у src/ui/assets.gen.js`);
