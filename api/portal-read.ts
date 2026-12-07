import { createRequire } from 'node:module';
import type { Request, Response } from 'express';

const loadBundle = createRequire(import.meta.url);

export default async function handler(req: Request, res: Response) {
  const runtime = loadBundle('../dist/server/vercel/index.cjs') as {
    handlePortalRead: (req: Request, res: Response) => unknown;
  };
  return runtime.handlePortalRead(req, res);
}
