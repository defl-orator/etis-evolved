import { app } from './app.ts';
import type { WorkerBindings } from './kv.ts';
import { runTelegramScheduledDigest } from './telegram.ts';

export default {
  fetch: app.fetch,
  async scheduled(
    event: { scheduledTime: number },
    env: WorkerBindings,
    ctx: { waitUntil: (promise: Promise<unknown>) => void },
  ) {
    ctx.waitUntil(runTelegramScheduledDigest(env, event.scheduledTime));
  },
};
