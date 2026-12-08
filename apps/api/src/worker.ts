import { app } from './app.ts';
import type { WorkerBindings } from './kv.ts';
import { runTelegramCronTick } from './telegram.ts';

export default {
  fetch: app.fetch,
  async scheduled(
    event: { scheduledTime: number },
    env: WorkerBindings,
    ctx: { waitUntil: (promise: Promise<unknown>) => void },
  ) {
    ctx.waitUntil(runTelegramCronTick(env, event.scheduledTime));
  },
};
