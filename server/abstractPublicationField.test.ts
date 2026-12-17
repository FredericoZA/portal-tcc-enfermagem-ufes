import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AbstractPublicationField } from '../src/components/PublicationDateField';

function render(attached: boolean, authorized: boolean, locked: boolean) {
  return renderToStaticMarkup(React.createElement(AbstractPublicationField, {
    attached, authorized, locked, onChange: () => {},
  }));
}

test('sem resumo, nenhuma escolha fica marcada ou disponível, inclusive com uma autorização antiga', () => {
  for (const locked of [false, true]) {
    for (const authorized of [false, true]) {
      const html = render(false, authorized, locked);
      assert.match(html, /<fieldset[^>]*disabled/);
      assert.equal(html.match(/type="radio"/g)?.length, 2);
      assert.doesNotMatch(html, /checked=/);
      assert.match(html, locked ? /não anexado/ : /Anexe o PDF/);
    }
  }
});

test('com o PDF, o resumo mostra apenas a opção correspondente e respeita o modo de leitura', () => {
  for (const locked of [false, true]) {
    for (const authorized of [false, true]) {
      const html = render(true, authorized, locked);
      assert.equal(/<fieldset[^>]*disabled/.test(html), locked);
      const selected = html.match(/<input[^>]+checked[^>]*>/g);
      assert.equal(selected?.length, 1);
      assert.ok(selected?.[0].includes(authorized ? 'value="public"' : 'value="private"'));
      assert.doesNotMatch(html, /value="embargo"/);
    }
  }
});
