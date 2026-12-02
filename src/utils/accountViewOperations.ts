export function isAccountViewProcessOperation(method: string, path: string): boolean {
  if (method === 'PATCH') return /^\/processes\/[^/]+$/.test(path);
  if (method === 'PUT') return path === '/registration/draft' || /^\/processes\/[^/]+\/evaluation\/draft$/.test(path);
  if (method === 'DELETE') return path === '/registration/draft';
  return method === 'POST' && (['/processes','/processes/defense-conflicts/check','/uploads/staging'].includes(path)
    || /^\/processes\/[^/]+\/(?:data-review|reservation-change|evaluation(?:\/preview)?|reopen|final-data|repository\/reopen|publication-choice(?:\/edit)?|forms\/[^/]+\/submissions|files\/(?:trabalho-completo|resumo-expandido)|documents\/(?:ata|termo|declaracao)\/sign)$/i.test(path)
    || /^\/signatures\/jobs\/[^/]+\/(?:govbr\/(?:complete|approve)|retry|reconcile)$/.test(path));
}
