import { apiClient, downloadApiFileRequest } from '../services/apiClient';
import { processTabReport, type ProcessExportSource, type ProcessFile } from './processDownload';
import type { ProcessSection } from './processLink';
import { selectedDocumentArchive } from './selectedDocumentArchive';

function fetchProcessFile({ process: p, readOnly }: ProcessExportSource, { source }: ProcessFile) {
  const id = encodeURIComponent(p.id);
  switch (source.kind) {
    case 'document':
      return readOnly ? apiClient.downloadPublicProcessDocument(p.protocolo, source.id)
        : apiClient.downloadProcessDocument(p.id, source.id);
    case 'receipt':
      return apiClient.downloadReservationReceipt(p.protocolo, source.id, readOnly ? undefined : p.id);
    case 'academic':
      return downloadApiFileRequest(`/api/${readOnly ? 'public/' : ''}processes/${readOnly ? encodeURIComponent(p.protocolo) : id}/files/${source.file}/download`);
    case 'legacyPublicDocument':
      return downloadApiFileRequest(`/api/public/legacy-academic-records/${id}/documents/${source.index}/download`);
    case 'legacyPublicFile':
      return downloadApiFileRequest(`/api/legacy-academic-records/${id}/files/${source.index}/download`);
    case 'legacyPrivateFile':
      return apiClient.downloadPrivateLegacyAcademicFile(p.id, source.index);
    case 'legacyAdmin':
      return apiClient.downloadLegacyAdministrativeDocument(p.id, source.index);
    case 'legacyEvaluation':
      return apiClient.downloadLegacyEvaluationDocument(p.id, source.index);
  }
}

export type DownloadMode = 'tab' | 'complete' | 'files';

export async function prepareProcessDownload(input: ProcessExportSource, mode: DownloadMode,
  section: ProcessSection, files: ProcessFile[], isCurrent: () => boolean) {
  const name = input.process.protocolo;
  const report = async (id: ProcessSection) => {
    if (id === 'andamento') {
      if (!input.master || input.readOnly) throw Error('Histórico indisponível.');
      return apiClient.downloadProcessAuditLogs(input.process.id);
    }
    const { createTableExportFile } = await import('./tableExportFiles');
    const { bytes, mimeType } = await createTableExportFile(processTabReport(input, id, files), 'pdf');
    return { blob: new Blob([new Uint8Array(bytes)], { type: mimeType }) };
  };
  if (mode === 'tab') {
    const tab = input.sections.find(item => item.id === section);
    if (!tab) throw Error('Aba indisponível para exportação.');
    return { blob: (await report(section)).blob, fileName: `${name} - ${tab.label}.pdf` };
  }
  const entries = [
    ...(mode === 'complete' ? input.sections.map(tab => ({ title: tab.label, load: () => report(tab.id) })) : []),
    ...files.map(file => ({ title: file.title, load: () => fetchProcessFile(input, file) })),
  ];
  const blob = await selectedDocumentArchive(entries, entry => {
    if (!isCurrent()) throw Error('Download cancelado.');
    return entry.load();
  });
  return { blob, fileName: `${name} - ${mode === 'complete' ? 'Processo completo' : 'Arquivos'}.zip` };
}
