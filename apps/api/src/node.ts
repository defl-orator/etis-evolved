import { serve } from '@hono/node-server';
import { app } from './app.ts';

const envPort = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PORT;
const port = Number(envPort ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`ETIS PWA API running on http://localhost:${info.port}`);
});
