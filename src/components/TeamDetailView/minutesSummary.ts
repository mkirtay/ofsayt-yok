import { MINUTE_BUCKETS } from '@/services/sportmonks/teamSeasonStats';

export type MinutesSummary = {
  firstHalf: { scored: number; conceded: number };
  secondHalf: { scored: number; conceded: number };
  /** En çok gol atılan dilim(ler) — en fazla 3; hiç gol yoksa boş. */
  peakScored: string[];
  /** En çok gol yenen dilim(ler) — en fazla 3; hiç gol yoksa boş. */
  peakConceded: string[];
};

const HALF = MINUTE_BUCKETS.length / 2;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function peaks(values: number[]): string[] {
  const max = Math.max(0, ...values);
  if (max === 0) return [];
  return MINUTE_BUCKETS.filter((_, i) => (values[i] ?? 0) === max).slice(0, 3);
}

/** Gol Dakikaları kartının üst özeti: yarı skorları ve en golcü / en çok gol yenen dilimler (ek istek yok, aynı 6 dilim). */
export function minutesSummary(scored: number[], conceded: number[]): MinutesSummary {
  const s = MINUTE_BUCKETS.map((_, i) => scored[i] ?? 0);
  const c = MINUTE_BUCKETS.map((_, i) => conceded[i] ?? 0);
  return {
    firstHalf: { scored: sum(s.slice(0, HALF)), conceded: sum(c.slice(0, HALF)) },
    secondHalf: { scored: sum(s.slice(HALF)), conceded: sum(c.slice(HALF)) },
    peakScored: peaks(s),
    peakConceded: peaks(c),
  };
}
