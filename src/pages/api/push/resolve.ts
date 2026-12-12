import type { NextApiRequest, NextApiResponse } from 'next';
import { guardPush } from '@/server/push/guard';
import { binding } from '@/server/push/subscriptions';
import { authorized } from '@/server/push/outbox';
import { notification } from '@/server/push/events';
import { webPushEnabled } from '@/lib/webPush';

// A queued message carries opaque references only. Check the current cookie and subscription again.
// Statuses the service worker relies on: 410 = this subscription is not bound to the signed-in account (it
// unsubscribes), 404 = the event was withdrawn or no longer applies. Everything else is treated as transient.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST' || req.headers.authorization) return res.status(405).end();
  try {
    const userId = await guardPush(req, res, 'resolve', 120);
    if (!userId) return;
    if (!webPushEnabled()) return res.status(503).end();
    const { token, binding: id, eventKey, test, click } = req.body ?? {};
    const row = typeof token === 'string' && token.length <= 2048 && (await binding(userId, token));
    if (!row || row.disabledAt || row.id !== id) return res.status(410).end();
    if (click === true) return res.status(204).end();
    if (test === true)
      return res.json({
        title: 'Scor3',
        body: row.language === 'en' ? 'Test notification' : 'Test bildirimi',
        url: '/',
        tag: 'scor3-test',
      });
    if (typeof eventKey !== 'string' || eventKey.length > 100) return res.status(400).end();
    const checked = await authorized(eventKey, row.id, userId);
    if (!checked) return res.status(404).end();
    return res.json(notification(checked.notice, row.language));
  } catch {
    return res.status(503).end();
  }
}
