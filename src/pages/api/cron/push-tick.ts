import type { NextApiRequest, NextApiResponse } from 'next';
import { isValidCronRequest } from '@/lib/gundem/botAuth';
import { runPushTick } from '@/server/push/tick';
import { pushMode } from '@/lib/webPush';
import { runInBackground } from '@/server/backgroundTask';
import { acquireCronLock, recordCronTick, runCronJob } from '@/server/cronJobs';
import { captureWarning } from '@/lib/logger';

export const config = { maxDuration: 60 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!isValidCronRequest(req)) return res.status(401).end();
  if (Object.keys(req.query).length) return res.status(400).end();
  if (pushMode() === 'off') return res.json({ disabled: true });
  try {
    const lock = await acquireCronLock('push-tick');
    if (!lock) return res.status(503).json({ skipped: 'locked-or-unavailable' });
    const ticked = await recordCronTick('push-tick', 'cron');
    runInBackground(async () => {
      const result = await runCronJob(
        'push-tick',
        'cron',
        async () => {
          try {
            return await runPushTick();
          } catch {
            throw new Error('push worker failed');
          }
        },
        (data) => Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'number')),
        { lock, ticked },
      );
      if (result.status !== 'done') return;
      const metrics: Record<string, unknown> = result.result;
      if (metrics.providerError || metrics.failed || metrics.partial || metrics.limited)
        captureWarning('push', 'degraded', metrics);
    });
    return res.status(202).json({ accepted: true, job: 'push-tick' });
  } catch {
    return res.status(503).end();
  }
}
