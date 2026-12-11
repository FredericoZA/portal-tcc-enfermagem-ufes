import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readPortalCss } from './testUtils/portalCss';
const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Lista de Defesas recebe o estado canônico da defesa no próprio botão do processo', () => {
  const home = read('src/pages/HomePage.tsx');
  assert.match(home, /<section id="public-calendar-cards-section"/);
  assert.match(home, /const defenseState = getDefenseState\(proc\)/);
  assert.match(home, /className=\{`\$\{defStyles\.firstColBtnClass\} portal-semantic-tone whitespace-nowrap`\}/);
  assert.match(home, /style=\{getPortalToneCssVars\(defenseState\)\}/);
  assert.match(home, /data-defense-state=\{defenseState\}/);
});

test('CSS canônico aponta para os estados reais da Lista de Defesas', () => {
  const css = readPortalCss();
  assert.match(css, /data-defense-state="defended"/);
  assert.match(css, /background:\s*var\(--portal-defense-defended-bg\)/);
  assert.match(css, /data-defense-state="upcoming"/);
  assert.match(css, /background:\s*var\(--portal-defense-upcoming-bg\)/);
});

test('não existe mais ordem de precedência entre folhas legadas', () => {
  const main = read('src/main.tsx');
  const imports = [...main.matchAll(/import ['"]\.\/([^'"]+\.css)['"];/g)].map((match) => match[1]);
  assert.deepEqual(imports, ['index.css']);
});
