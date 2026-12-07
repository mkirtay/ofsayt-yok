/**
 * Girişli kullanıcıya haftada bir kez çıkan "ücretsiz kredi kazan" kartı — saf mantık (gün anahtarı, gizli sayfalar, mesaj seçimi).
 * Öncelik: e-posta doğrulanmamış → bulunulan oyunun ilerlemesi (Frikik / tahmin oyunu) → alınmayı bekleyen görev ödülü →
 * yapılmamış görev → genel oyun ödülleri.
 */
import { GAME_BRAND } from '@/config/brand';
import type { OnboardingStatus } from '@/server/rewards';

export const REWARD_NUDGE_STORAGE_KEY = 'rewardNudgeDay';
export const REWARD_NUDGE_DELAY_MS = 8_000;

/** Kart gösterildikten sonra bu kadar gün çıkmaz (sık çıkması rahatsız ediyordu; 2026-12-07 günlükten haftalığa). */
export const REWARD_NUDGE_INTERVAL_DAYS = 7;

/** İstanbul günü ("2026-11-13"): kartın gösterildiği / kapatıldığı gün olarak saklanır. */
export function istanbulDay(now: number): string {
  return new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Son gösterimden bu yana {@link REWARD_NUDGE_INTERVAL_DAYS} gün geçmediyse true (bozuk / gelecek tarih de "yakın" sayılır). */
export function shownRecently(stored: string | null, now: number): boolean {
  if (!stored) return false;
  const last = Date.parse(`${stored}T00:00:00Z`);
  if (Number.isNaN(last)) return false;
  const today = Date.parse(`${istanbulDay(now)}T00:00:00Z`);
  return (today - last) / 86_400_000 < REWARD_NUDGE_INTERVAL_DAYS;
}

/** Profil (kart zaten orada), giriş, yönetici, yasal ve ödeme sayfalarında çıkmaz. */
export function isRewardNudgeHiddenPath(pathname: string): boolean {
  return /^\/(auth|admin|yasal|hesap-silme|pricing|iletisim|profile|odeme)(\/|$)/.test(pathname);
}

export type NudgeMessage =
  | { kind: 'verify' }
  | { kind: 'frikik'; days: number; target: number }
  | { kind: 'frikikDone'; target: number }
  | { kind: 'game'; picks: number; matches: number }
  | { kind: 'gameDone' }
  | { kind: 'tasksReady'; count: number }
  | { kind: 'tasksOpen'; count: number }
  | { kind: 'games'; days: number; target: number };

export function pickNudgeMessage(pathname: string, s: OnboardingStatus): NudgeMessage {
  if (!s.verified) return { kind: 'verify' };
  const p = s.progress;
  if (/^\/frikik(\/|$)/.test(pathname)) {
    return p.frikikDays >= p.frikikTarget ? { kind: 'frikikDone', target: p.frikikTarget } : { kind: 'frikik', days: p.frikikDays, target: p.frikikTarget };
  }
  if ((pathname === GAME_BRAND.basePath || pathname.startsWith(`${GAME_BRAND.basePath}/`)) && p.week) {
    return p.week.picks >= p.week.matches ? { kind: 'gameDone' } : { kind: 'game', picks: p.week.picks, matches: p.week.matches };
  }
  const ready = s.tasks.filter((t) => t.done && !t.claimed).length;
  if (ready > 0) return { kind: 'tasksReady', count: ready };
  const open = s.tasks.filter((t) => !t.done).length;
  if (open > 0) return { kind: 'tasksOpen', count: open };
  return { kind: 'games', days: p.frikikDays, target: p.frikikTarget };
}

export type NudgeTheme = 'frikik' | 'game' | 'gift';

/** Kart teması: Frikik (saha + top), tahmin oyunu (kupa), diğerleri (hediye). */
export function nudgeTheme(m: NudgeMessage): NudgeTheme {
  if (m.kind === 'frikik' || m.kind === 'frikikDone') return 'frikik';
  if (m.kind === 'game' || m.kind === 'gameDone') return 'game';
  return 'gift';
}
