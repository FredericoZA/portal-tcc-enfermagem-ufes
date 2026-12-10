import React,{useId} from 'react';
import {CalendarDays} from 'lucide-react';

/** A prior consultation is guidance, not a second approval or a new form field. */
export function ReservationSchedulingNotice(){
 const titleId=useId();
 return <aside role="note" aria-labelledby={titleId} className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:p-5">
  <h2 id={titleId} className="flex items-center gap-2 text-base font-bold"><CalendarDays className="h-5 w-5 shrink-0" aria-hidden="true"/>Antes de solicitar o agendamento</h2>
  <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-6">
   <li><strong>Reserva pela secretaria.</strong> A secretaria recebe os pedidos para o Auditório e a Sala de Reuniões do Prédio do Departamento de Enfermagem. Se precisar, consulte a disponibilidade antes de enviar o pedido.</li>
   <li><strong>Reserva pelo orientador.</strong> Para os demais espaços, o orientador confirma a disponibilidade com o responsável pelo local. Se o espaço não estiver na lista, escolha “Outro local” e informe o nome que deve constar nos documentos.</li>
   <li><strong>Bloqueio temporário.</strong> O pedido bloqueia 1h30 no calendário do Portal. O aceite mantém a reserva e a recusa libera o horário. Consulte o responsável pelo espaço para verificar aulas, eventos e outras reservas externas ao Portal.</li>
  </ul>
 </aside>;
}
