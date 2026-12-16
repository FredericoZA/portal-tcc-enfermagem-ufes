import type {AdministrativeDownloadOption} from './finalDeliveryPresentation';

/** Use the same authorized PDFs as the cards. Never deliver a partial selection. */
export async function selectedDocumentArchive(
  selection:readonly AdministrativeDownloadOption[],
  download:(option:AdministrativeDownloadOption)=>Promise<{blob:Blob}>,
):Promise<Blob> {
  if (!selection.length) throw new Error('Selecione pelo menos um documento.');
  const {default:JSZip} = await import('jszip');
  const zip = new JSZip();
  let total = 0;
  for (const [index,option] of selection.entries()) {
    const {blob} = await download(option);
    total += blob.size;
    if (total > 100*1024*1024) throw new Error('A seleção ultrapassou 100 MB. Escolha menos documentos.');
    if (await blob.slice(0,5).text() !== '%PDF-') throw new Error(`Não foi possível conferir o PDF de “${option.title}”.`);
    const name = option.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,120);
    zip.file(`${String(index+1).padStart(2,'0')} - ${name}.pdf`,await blob.arrayBuffer());
  }
  return zip.generateAsync({type:'blob'});
}
