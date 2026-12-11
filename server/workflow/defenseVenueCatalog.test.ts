import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PROCESSES, INITIAL_SETTINGS } from '../../src/services/demoSeed';
import { calendarDefenseLocationOptions, calendarLocationKey, matchesCalendarLocation } from '../../src/utils/calendarDefenseLocations';
import { buildDriveProcessDataMarkdown } from '../../src/utils/driveProcessLayout';
import { registrationQuestions } from '../../src/utils/operationalConfig';
import { suggestDefenseVenueMerges } from '../../src/utils/defenseVenueSuggestions';
import { DEFAULT_DEFENSE_LOCATIONS, isManagedDefenseLocation, processWithDefenseLocationNames } from '../../src/utils/reservationLocation';
import { prepareRegistrationSnapshot, registrationSnapshotWithVenueNames } from '../documents/registrationSnapshot';
import { inspectDefenseConflicts } from '../defenseConflicts';
import { changeDefenseVenueCatalog, readDefenseVenueCatalog } from './defenseVenueCatalog';

test('rename and merge correct upcoming document inputs without mutating original records', () => {
  const old = 'Sala de estudos 2';
  const source = structuredClone(DEMO_PROCESSES[0]);
  source.defesa.local = old;
  source.defesa.localStatus = 'PENDENTE';
  const original = structuredClone(source);
  const prepared = prepareRegistrationSnapshot(source, INITIAL_SETTINGS);
  const existing = readDefenseVenueCatalog(undefined, []);
  const historical = readDefenseVenueCatalog(existing, [], [old]);
  const donor = historical.entries.find(entry => entry.label === old)!;
  const target = existing.entries.find(entry => entry.label === DEFAULT_DEFENSE_LOCATIONS[2])!;
  const label = 'Sala de Aula 2 — Bloco de Enfermagem';
  const merged = changeDefenseVenueCatalog(existing, historical, {action:'merge', id:donor.id, targetId:target.id});
  const renamed = changeDefenseVenueCatalog(merged, merged, {action:'edit', id:target.id, label});
  assert.ok(renamed.entries.find(entry => entry.id === target.id)?.aliases.includes(old));
  assert.throws(() => changeDefenseVenueCatalog(renamed, renamed, {action:'add',label:old}), /já está cadastrado/);
  assert.equal(processWithDefenseLocationNames(source,renamed).defesa.local,label);
  assert.deepEqual(source,original);
  const before=prepared.sections.find(section=>section.title==='Agendamento solicitado')!.fields.find(field=>field.label==='Local');
  const after=registrationSnapshotWithVenueNames(prepared,renamed).sections.find(section=>section.title==='Agendamento solicitado')!.fields.find(field=>field.label==='Local');
  assert.equal(before?.value,old);
  assert.equal(after?.value,label);
  assert.match(buildDriveProcessDataMarkdown(source,renamed), /Sala de Aula 2 — Bloco de Enfermagem/);
  assert.equal(inspectDefenseConflicts([source], {startAt:source.defesa.startAt,local:label,emails:[]}, false, renamed.entries)[0]?.sameLocation,true);
  assert.equal(matchesCalendarLocation(old,[calendarLocationKey(label,renamed.entries)],renamed.entries),true);
  const inactive=changeDefenseVenueCatalog(renamed,renamed,{action:'toggle',id:target.id,active:false});
  assert.equal(registrationQuestions(undefined,undefined,inactive.entries).find(field=>field.fieldKey==='DEFESA_LOCAL')?.options?.includes(label),false);
  assert.equal(calendarDefenseLocationOptions([source],[],undefined,inactive.entries).some(entry=>entry.label===label),false);
  assert.equal(processWithDefenseLocationNames(source,inactive).defesa.local,label);
  assert.equal(isManagedDefenseLocation(label,renamed.entries),false);
});

test('merge groups stored and historical locations in one revision and keeps the destination policy', () => {
  const initial = readDefenseVenueCatalog(undefined, []);
  const target = initial.entries.find(entry => entry.label === DEFAULT_DEFENSE_LOCATIONS[0])!;
  const source = initial.entries.find(entry => entry.label === DEFAULT_DEFENSE_LOCATIONS[2])!;
  const other = 'Auditório do campus — grafia histórica';
  const untouched = 'Sala de defesa não selecionada';
  const observed = readDefenseVenueCatalog(initial, [], [other, untouched]);
  const historical = observed.entries.find(entry => entry.label === other)!;
  const change = {action:'merge', sourceIds:[source.id, historical.id], targetId:target.id};

  const next = changeDefenseVenueCatalog(initial, observed, change);
  assert.equal(next.revision, initial.revision + 1);
  assert.equal(next.entries.some(entry => entry.id === source.id || entry.id === historical.id), false);
  const destination = next.entries.find(entry => entry.id === target.id)!;
  assert.deepEqual(destination, {...target, aliases: [...new Set([...target.aliases, source.label, ...source.aliases, other])]});
  assert.equal(isManagedDefenseLocation(other, next.entries), true);
  assert.equal(readDefenseVenueCatalog(next, [], [other, untouched]).entries.some(entry => entry.label === untouched), true);

  const before = structuredClone(initial);
  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {...change, sourceIds:[source.id,'missing']}), /mudou/);
  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {...change, sourceIds:[source.id,target.id]}), /destino diferente/);
  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {...change, sourceIds:[source.id,source.id]}), /local válido/);
  assert.deepEqual(initial, before);
});

test('deletion removes an unused venue and preserves any venue referenced under a current or linked name', () => {
  const initial = readDefenseVenueCatalog(undefined, []);
  const venue = initial.entries.find(entry => entry.label === DEFAULT_DEFENSE_LOCATIONS[0])!;
  const observedName = 'Local de registro histórico avulso';
  const observed = readDefenseVenueCatalog(initial, [], [observedName]);
  const observedId = observed.entries.find(entry => entry.label === observedName)!.id;
  const before = structuredClone(initial);
  const deletion = {action:'delete', id:venue.id};
  for (const name of [venue.label, ...venue.aliases]) {
    assert.throws(() => changeDefenseVenueCatalog(initial, observed, deletion, [name]), /histórico de um TCC/);
  }
  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {action:'delete', id:observedId}, [observedName]), /histórico de um TCC/);
  assert.deepEqual(initial, before);
  const next = changeDefenseVenueCatalog(initial, observed, deletion, []);
  assert.equal(next.revision, initial.revision + 1);
  assert.equal(readDefenseVenueCatalog(next, []).entries.some(entry => entry.id === venue.id), false);
  assert.equal(next.entries.length, initial.entries.length - 1);
});


test('suggestions recognize institutional spelling variants and keep distinct facilities separate', () => {
  const initial = readDefenseVenueCatalog(undefined, []);
  const nursing = initial.entries[0];
  const ppgasc = initial.entries[4];
  const observed = readDefenseVenueCatalog(initial, [], [
    'Auditório do Prédio do Departamento de Enfermagem - DEnf/CCS/UFES',
    'Auditório do Departamento de Enfermagem do Centro de Ciências da Saúde da Universidade Federal do Espírito Santo',
    'Auditório do Pepe Gasque - Centro de Ciências da Saúde',
    'Sala 1 do Departamento de Enfermagem',
    'Sala 2 do Bloco 1', 'Sala 1 do Bloco 2',
    'Auditório do Departamento de Enfermagem, Campus Norte',
    'Departamento de Enfermagem',
    'Google Meet https://meet.google.com/aaa-aaaa-aaa',
    'Google Meet https://meet.google.com/bbb-bbbb-bbb',
  ]);
  const suggestions = suggestDefenseVenueMerges(observed.entries);
  assert.deepEqual(suggestions.map(group => [group.defaultTargetId, group.venues.length]), [[nursing.id,3],[ppgasc.id,2]]);
  assert.equal(suggestions[0].venues[0].department,true);
  assert.equal(suggestions[1].venues[0].department,false);
});

test('suggested groups commit atomically and preserve the name and policy chosen for each group', () => {
  const initial = readDefenseVenueCatalog(undefined, []);
  const nursing = initial.entries[0];
  const ppgasc = initial.entries[4];
  const nursingName = 'Auditório do Prédio do Departamento de Enfermagem - DEnf/CCS/UFES';
  const pepeName = 'Auditório do Pepe Gasque - Centro de Ciências da Saúde';
  const observed = readDefenseVenueCatalog(initial, [], [nursingName, pepeName]);
  const nursingVariant = observed.entries.find(entry => entry.label === nursingName)!;
  const pepeVariant = observed.entries.find(entry => entry.label === pepeName)!;
  const groups = [
    {sourceIds:[nursingVariant.id],targetId:nursing.id},
    {sourceIds:[ppgasc.id],targetId:pepeVariant.id},
  ];
  const before = structuredClone(initial);

  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {
    action:'merge-batch', groups:[groups[0], {...groups[1], sourceIds:[nursingVariant.id]}],
  }), /um grupo por vez/);
  assert.throws(() => changeDefenseVenueCatalog(initial, observed, {
    action:'merge-batch', groups:[groups[0], {...groups[1], sourceIds:['removed']}],
  }), /mudou/);
  assert.deepEqual(initial,before);

  const merged = changeDefenseVenueCatalog(initial, observed, {action:'merge-batch',groups});
  assert.equal(merged.revision, initial.revision + 1);
  assert.equal(merged.entries.find(entry => entry.id === nursing.id)?.aliases.includes(nursingName),true);
  assert.deepEqual(merged.entries.find(entry => entry.id === pepeVariant.id),
    {...pepeVariant,aliases:[ppgasc.label,...ppgasc.aliases]});
  assert.deepEqual(suggestDefenseVenueMerges(readDefenseVenueCatalog(merged, [], [nursingName, pepeName]).entries),[]);
});
