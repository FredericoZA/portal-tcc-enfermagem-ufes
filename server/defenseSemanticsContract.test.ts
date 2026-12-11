import test from 'node:test';
import assert from 'node:assert/strict';
import { getDefenseState, matchesDefenseFilter } from '../src/utils/defenseSemantics';

test('a data da defesa nunca substitui o registro da ata', () => {
  const past = {defesa:{startAt:'2026-09-26T09:00:00-03:00',ataGenerated:false}};
  const future = {defesa:{startAt:'2099-09-28T09:00:00-03:00',ataGenerated:true}};
  assert.equal(getDefenseState(past), 'upcoming');
  assert.equal(getDefenseState(future), 'defended');
  assert.equal(matchesDefenseFilter(past, 'defended'), false);
  assert.equal(matchesDefenseFilter(future, 'defended'), true);
});
