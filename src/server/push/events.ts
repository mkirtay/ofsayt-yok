import { goalKindOf, sortEvents, eventsUpTo, scoreAtEvent } from '@/lib/gundem/bot/goalStanding';
import { verifyGoalStillValid } from '@/lib/gundem/bot/goalDraftVerify';
import { deriveMatchScore } from '@/services/sportmonks/scoreDerivation';
import { findActivePeriod } from '@/services/sportmonks/minuteDerivation';
import type { SportmonksFixture, SportmonksEventRow } from '@/services/sportmonks/types';
import { AF_ID_OFFSET } from '@/services/apiFootball/ids';
import { buildMatchHref } from '@/utils/matchUrl';

export const ttl = { MATCH_STARTED: 120, GOAL: 120, MATCH_FINISHED: 600, GOAL_CORRECTION: 120 };
export type Kind = keyof typeof ttl;
export type Notice = {
  key: string;
  kind: Kind;
  teams: number[];
  home: string;
  away: string;
  url: string;
  score: string;
  minute: number;
  firstSeen: number;
  correctionOf?: string;
};
type Mark = {
  id: number;
  signature: string;
  firstSeen: number;
  phase: 'baseline' | 'pending' | 'verified' | 'cancelled';
  missing?: number;
  confirmedScore?: string;
};
export type Snapshot = { at: number; state: number; marks: Mark[]; started: boolean; finished: boolean; score: string };
export const liveStates = [2, 3, 4, 6, 9, 11, 18, 21, 22, 23, 25];
export const finals = [5, 7, 8];
const signature = (e: SportmonksEventRow) =>
  [e.participant_id, e.player_id ?? e.player_name, e.minute, e.extra_minute ?? 0].join(':');
const validId = (id: number) => Number.isInteger(id) && id > 0 && id < AF_ID_OFFSET;

// at is the provider response timestamp, not the cache read time.
export function advance(f: SportmonksFixture, at: number, previous: Snapshot | null, now: number) {
  const state = f.state_id ?? f.state?.id;
  const home = f.participants?.find((p) => p.meta?.location === 'home');
  const away = f.participants?.find((p) => p.meta?.location === 'away');
  if (
    !home ||
    !away ||
    !state ||
    ![f.id, home.id, away.id].every(validId) ||
    home.id === away.id ||
    !Number.isFinite(at) ||
    at > now + 5000 ||
    now - at > 90000 ||
    (previous && at <= previous.at)
  )
    return null;
  const active = liveStates.includes(state);
  const final = finals.includes(state);
  const gap = previous ? at - previous.at : Infinity;
  const baseline = gap > 145000;
  const scores = deriveMatchScore(f.scores);
  const complete = ['home', 'away'].every((side) =>
    f.scores?.some((row) => row.description === 'CURRENT' && row.score.participant === side),
  );
  const score = complete ? (scores?.score ?? '') : '';
  const [h, a] = score.split('-').map(Number);
  const next: Snapshot = {
    state,
    at,
    score,
    marks: previous?.marks.map((m) => ({ ...m })) ?? [],
    started: previous?.started || active || final,
    finished: previous?.finished ?? false,
  };
  const events: Notice[] = [];
  const prefix = 'sm:' + f.id + ':';
  const minute = findActivePeriod(f.periods)?.minutes;
  const emit = (kind: Kind, suffix: string, firstSeen = at, goalMinute = 0, correctionOf?: string) => {
    if (now - firstSeen >= ttl[kind] * 1000) return;
    events.push({
      kind,
      key: prefix + suffix,
      teams: [home.id, away.id],
      home: home.name,
      away: away.name,
      url: buildMatchHref({ id: f.id, home, away }),
      score,
      minute: goalMinute,
      firstSeen,
      ...(correctionOf ? { correctionOf } : {}),
    });
  };
  if (!baseline && previous?.state === 1 && !previous.started && state === 2 && minute != null && minute <= 2) {
    emit('MATCH_STARTED', 'start');
  }
  const rows = sortEvents((f.events ?? []).filter((e) => !e.rescinded && e.fixture_id === f.id));
  const goals = rows.filter((e) => goalKindOf(e) && e.id > 0);
  const consistent =
    score &&
    goals.every((goal) => goal.participant_id === home.id || goal.participant_id === away.id) &&
    goals.length === h + a &&
    [home, away].every(
      (team, i) => goals.filter((e) => e.type_id !== 15 && e.participant_id === team.id).length <= (i ? a : h),
    );
  const present = new Set<Mark>();
  if (active || final)
    for (const goal of goals) {
      const sig = signature(goal);
      let mark = next.marks.find((m) => m.id === goal.id || m.signature === sig);
      if (!mark) {
        const recent = minute != null && Math.abs(minute - goal.minute - (goal.extra_minute ?? 0)) <= 2;
        mark = {
          id: goal.id,
          signature: sig,
          firstSeen: at,
          phase: baseline || !recent || state === 9 || final ? 'baseline' : 'pending',
        };
        next.marks.push(mark);
      }
      present.add(mark);

      if (mark.phase !== 'pending') continue;
      if (baseline || now - mark.firstSeen >= ttl.GOAL * 1000) {
        mark.phase = 'baseline';
        continue;
      }
      if (!consistent || at - mark.firstSeen < 20000 || mark.signature !== sig) continue;
      const verified = verifyGoalStillValid(
        {
          eventId: goal.id,
          facts: {
            kind: goalKindOf(goal)!,
            playerName: (goal.player_name ?? '').trim(),
            minute: goal.minute,
            extraMinute: goal.extra_minute ?? null,
            homeName: home.name,
            awayName: away.name,
            teamName: null,
            leagueName: null,
            score: null,
            milestone: null,
          },
        },
        { ...f, events: rows },
      );
      if (!verified.ok) continue;
      mark.phase = 'verified';
      mark.confirmedScore = score;
      emit('GOAL', 'goal:' + mark.id, mark.firstSeen, goal.minute);
      const standing = scoreAtEvent(eventsUpTo(rows, goal.id) ?? [], home.id, away.id);
      const notice = events.at(-1);
      if (notice?.kind === 'GOAL' && standing.reliable) {
        notice.score = standing.home + '-' + standing.away;
        mark.confirmedScore = notice.score;
      }
    }
  // A scoreboard may be corrected before the provider removes the event row.
  // Suspend delivery immediately and require a second read before notifying.

  const invalidated: string[] = [];
  if ((active || final) && score && Array.isArray(f.events))
    for (const mark of next.marks) {
      if (mark.phase === 'cancelled' || mark.phase === 'baseline') continue;
      const [oldHome, oldAway] = (mark.confirmedScore ?? '').split('-').map(Number);
      const reduced = oldHome > h || oldAway > a;
      if (present.has(mark) && (consistent || !reduced)) {
        delete mark.missing;
        continue;
      }
      if (!consistent && !reduced) continue;
      if (mark.phase === 'pending') {
        mark.phase = 'cancelled';
        continue;
      }
      const key = prefix + 'goal:' + mark.id;
      invalidated.push(key);
      if (!mark.missing) {
        mark.missing = at;
      } else if (at - mark.missing >= 20000) {
        mark.phase = 'cancelled';
        if (!baseline && reduced && now - mark.firstSeen < 600000)
          emit('GOAL_CORRECTION', 'correction:' + mark.id, at, 0, key);
      }
    }
  const shootoutComplete = ['home', 'away'].every((side) =>
    f.scores?.some((row) => row.description === 'PENALTIES' && row.score.participant === side),
  );
  if (final && score && !next.finished && (state !== 8 || (shootoutComplete && scores?.ps_score))) {
    next.finished = true;
    if (!baseline && previous?.started && (liveStates.includes(previous.state) || finals.includes(previous.state))) {
      emit('MATCH_FINISHED', 'final');
      const result = events.find((e) => e.kind === 'MATCH_FINISHED');
      if (result && state === 8) result.score += ' (PEN ' + scores?.ps_score + ')';
      if (result && state === 7) result.score += ' (AET)';
    }
  }
  return { next, events, invalidated };
}

export function notification(n: Notice, language: string) {
  const labels =
    language === 'en'
      ? { MATCH_STARTED: 'Kickoff', GOAL: 'Goal!', MATCH_FINISHED: 'Final score', GOAL_CORRECTION: 'Score correction' }
      : {
          MATCH_STARTED: 'Maç başladı',
          GOAL: 'Gol!',
          MATCH_FINISHED: 'Maç sonucu',
          GOAL_CORRECTION: 'Skor düzeltmesi',
        };
  return {
    title: labels[n.kind] + (n.minute ? ' ' + n.minute + "'" : ''),
    body: n.home + ' ' + (n.score || '–') + ' ' + n.away,
    tag: n.correctionOf ?? n.key,
    url: n.url,
  };
}
