export function isAccountViewProcessOperation(method: string, path: string): boolean {
  if (method === 'PATCH') return /^\/processes\/[^/]+$/.test(path);
  if (method === 'PUT') return /^\/processes\/[^/]+\/evaluation\/draft$/.test(path);
  return method === 'POST' && (/^\/processes\/defense-conflicts\/check$/.test(path)
    || /^\/processes\/[^/]+\/(?:data-review|reservation-change|evaluation(?:\/preview)?|reopen|documents\/(?:ata|termo|declaracao)\/sign)$/i.test(path));
}
