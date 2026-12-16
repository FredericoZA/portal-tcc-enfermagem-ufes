import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AdvisorEvaluationPanel} from '../src/components/AdvisorEvaluationPanel';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
const ready=()=>{const p=structuredClone(DEMO_PROCESSES[0]);p.avaliacao={status:'PENDENTE'};p.acervo=undefined;p.defesa={...p.defesa,startAt:'2020-11-05T14:00:00Z',endAt:'2020-11-05T15:30:00Z',localStatus:'CONFIRMADO',departmentResponse:undefined,invitationSentAt:'2020-11-01T12:00:00Z'};return p;};
const render=(process:ReturnType<typeof ready>,canEvaluate=true)=>renderToStaticMarkup(React.createElement(AdvisorEvaluationPanel,{process,canEvaluate,canReviewData:true,canReopen:false,onReopen:()=>{},onUpdated:()=>{}}));
test('before release only the compact waiting notice appears',()=>{
 for(const state of ['location','invalid-date']){
  const p=ready();if(state==='location')p.defesa.localStatus='PENDENTE';if(state==='invalid-date')p.defesa.startAt='';
  const html=render(p);assert.doesNotMatch(html,/Última oportunidade|Verificar dados do processo|professor.ufes.br/);assert.match(html,/mx-auto w-fit max-w-full/);
 }
});
test('the advisor sees the review action and the professor-portal notice before and after the defense',()=>{
 for(const startAt of ['2020-11-05T14:00:00Z','2099-11-09T14:00:00Z']){
  const p=ready();p.defesa.startAt=startAt;p.defesa.invitationSentAt=undefined;
  const html=render(p);assert.match(html,/Verificar dados do processo/);assert.match(html,/border-red-300/);assert.match(html,/href="https:\/\/professor.ufes.br\/"/);
  assert.doesNotMatch(render(p,false),/Verificar dados do processo|professor.ufes.br/);
 }
});

test('completed evaluation labels the opinion and uses the same inner surface for all three values',()=>{
 const p=ready();
 p.avaliacao={status:'CONCLUIDO',resultadoLabel:'Aprovado',submittedBy:'docente@ufes.br',parecer:'Parecer de teste.'};
 const html=render(p,false);
 assert.match(html,/<dt>Conceito<\/dt><dd class="[^"]*portal-surface-inner[^"]*">Aprovado<\/dd>/);
 assert.match(html,/<dt>Responsável pelo registro<\/dt><dd class="[^"]*portal-surface-inner[^"]*">docente@ufes\.br<\/dd>/);
 assert.match(html,/<dt>Parecer<\/dt><dd class="[^"]*portal-surface-inner[^"]*">Parecer de teste\.<\/dd>/);
 p.avaliacao.parecer=undefined;
 assert.doesNotMatch(render(p,false),/<dt>Parecer<\/dt>/);
});
