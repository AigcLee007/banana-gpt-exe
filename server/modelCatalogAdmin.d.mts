import type { IncomingMessage, ServerResponse } from 'node:http';
export function createModelCatalogAdmin(options?: {
  dataDir?: string;
  origin?: string;
  secureCookies?: boolean;
  trustProxy?: boolean;
}): Promise<{
  handle(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
  close(): Promise<void>;
}>;
