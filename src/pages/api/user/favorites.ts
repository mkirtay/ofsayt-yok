import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { getRequestUserId } from '@/lib/mobileAuth';

import { changeTeams } from '@/lib/accountFavorites';
import { trustedMutation } from '@/server/push/guard';
import { MAX_FAVORITES } from '@/utils/favoriteImport';

function parseIntArray(val: unknown): number[] | null {
  if (!Array.isArray(val)) return null;
  if (val.length > MAX_FAVORITES) return null;
  const result: number[] = [];
  for (const item of val) {
    const n = Number(item);
    // Üst sınır: Postgres int4 (milli takım id'leri 2e9+ ama bunun altında, bkz. services/apiFootball/ids.ts).
    if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) return null;
    result.push(n);
  }
  return result;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const userId = await getRequestUserId(req, res);
  if (!userId) {
    return res.status(401).json({ error: 'Giriş yapmanız gerekiyor.' });
  }

  if (req.headers['x-scor3-account'] && req.headers['x-scor3-account'] !== userId) return res.status(409).end();
  try {
    if (req.method === 'GET') {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { favoriteTeamIds: true, favoriteLeagueIds: true },
      });
      if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
      return res.status(200).json(user);
    }

    if (req.method === 'PATCH') {
      if (!trustedMutation(req)) return res.status(403).end();
      const body = req.body ?? {};
      if (body.add !== undefined || body.remove !== undefined) {
        const add = parseIntArray(body.add);
        const remove = parseIntArray(body.remove);
        if (!add || !remove) return res.status(400).end();
        // Apply intent to the latest row, including concurrent profile and other-device edits.
        const result = await prisma.$transaction(async tx => {
          const [row] = await tx.$queryRaw<{ favoriteTeamIds: number[] | null }[]>`SELECT "favoriteTeamIds" FROM "User" WHERE id = ${userId} FOR UPDATE`;
          if (!row) return null;
          const ids = changeTeams(row.favoriteTeamIds ?? [], { add, remove });
          if (ids.length > MAX_FAVORITES) return null;
          return tx.user.update({ where: { id: userId }, data: { favoriteTeamIds: ids },
            select: { favoriteTeamIds: true, favoriteLeagueIds: true } });
        });
        return result ? res.json(result) : res.status(409).end();
      }
      const data: { favoriteTeamIds?: number[]; favoriteLeagueIds?: number[] } = {};

      if (body.favoriteTeamIds !== undefined) {
        const parsed = parseIntArray(body.favoriteTeamIds);
        if (parsed === null) {
          return res.status(400).json({ error: 'Geçersiz favoriteTeamIds.' });
        }
        data.favoriteTeamIds = parsed;
      }

      if (body.favoriteLeagueIds !== undefined) {
        const parsed = parseIntArray(body.favoriteLeagueIds);
        if (parsed === null) {
          return res.status(400).json({ error: 'Geçersiz favoriteLeagueIds.' });
        }
        data.favoriteLeagueIds = parsed;
      }

      if (Object.keys(data).length === 0) {
        return res.status(400).json({ error: 'Güncellenecek alan yok.' });
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data,
        select: { favoriteTeamIds: true, favoriteLeagueIds: true },
      });

      return res.status(200).json(user);
    }

    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).end();
  } catch (e) {
    console.error('[user/favorites]', e);
    return res.status(500).json({ error: 'Sunucu hatası.' });
  }
}
