import { expect, it } from 'vitest';
import type { SportmonksFixture } from '@/services/sportmonks/types';
import { advance, notification, type Snapshot } from './events';

const goal = (id = 1, type_id = 14) => ({
  id,
  type_id,
  participant_id: 10,
  player_id: 10 + id,
  fixture_id: 12,
  minute: 1,
});
export function fixture(state_id: number, events = [] as ReturnType<typeof goal>[], score = [0, 0]): SportmonksFixture {
  return {
    id: 12,
    state_id,
    events,
    participants: ['home', 'away'].map((location, i) => ({
      name: i ? 'Away' : 'Home',
      id: 10 + i,
      meta: { location, winner: null },
    })),
    periods: [{ ticking: true, minutes: 1 }],
    scores: score.map((goals, i) => ({
      description: 'CURRENT',
      score: { participant: i ? 'away' : 'home', goals },
    })),
  } as SportmonksFixture;
}
const step = (f: SportmonksFixture, tick: number, prev: Snapshot | null = null) =>
  advance(f, tick * 60000, prev, tick * 60000)!;
const live = step(fixture(2), 1).next;
it('only NS to first period starts the match, no backfill, stale replay or AF namespace', () => {
  const before = step(fixture(1), 1).next;
  expect(step(fixture(2), 2, before).events[0].kind).toBe('MATCH_STARTED');
  for (const state of [1, 3, 4, 6, 9, 10, 12, 15, 20, 21, 22, 25])
    expect(step(fixture(state), 2, before).events).toEqual([]);
  expect(step(fixture(2), 5, before).events).toEqual([]);
  expect(advance(fixture(2), 1, null, 90002)).toBeNull();
  expect(advance({ ...fixture(2), id: 2000000001 }, 1, null, 1)).toBeNull();
});
it('requires independent snapshots, processes multiple real events and changing IDs once', () => {
  const f = fixture(2, [goal(), goal(2, 16)], [2, 0]);
  const first = step(f, 2, live);
  expect(first.events).toEqual([]);
  const confirmed = step(f, 3, first.next);
  expect(confirmed.events).toHaveLength(2);
  expect(confirmed.events.map((e) => e.score)).toEqual(['1-0', '2-0']);
  expect(new Set(confirmed.events.map((e) => notification(e, 'tr').tag)).size).toBe(2);
  f.events![0].id = 77;
  expect(step(f, 4, confirmed.next).events).toEqual([]);
  expect(step(f, 3, step(f, 2).next).events).toEqual([]);
});
it('handles own goals without guessing the team, never treats shootouts or score changes as goals', () => {
  for (const type of [14, 15, 16, 17, 22, 23]) {
    const f = fixture(2, [goal(1, type)], type === 15 ? [0, 1] : [1, 0]);
    expect(step(f, 3, step(f, 2, live).next).events.length).toBe(type <= 16 ? 1 : 0);
  }
  expect(step(fixture(2, [], [1, 0]), 2, live).events).toEqual([]);
});
it('blocks VAR and retracts a confirmed goal after two consistent removals', () => {
  const f = fixture(2, [goal()], [1, 0]);
  const pending = step(f, 2, live).next;
  expect(step(fixture(2, [goal(), goal(2, 10)], [1, 0]), 3, pending).events).toEqual([]);
  expect(step(fixture(2), 3, pending).events).toEqual([]);
  const sent = step(f, 3, pending);
  const gone = step(fixture(2), 4, sent.next);
  expect(gone.invalidated).toEqual([sent.events[0].key]);
  expect(step(fixture(2), 5, gone.next).events[0].kind).toBe('GOAL_CORRECTION');
});
it('requires actual final states, distinguishes AET and penalties', () => {
  for (const state of [3, 4, 6, 9, 10, 11, 12, 14, 15, 16, 17, 18, 20, 21, 23, 25, 8])
    expect(step(fixture(state), 2, live).events).toEqual([]);
  for (const state of [5, 7, 8]) {
    const f = fixture(state);
    if (state === 8) f.scores!.push(...fixture(8, [], [4, 3]).scores!.map((r) => ({ ...r, description: 'PENALTIES' })));
    const end = step(f, 2, live);
    expect(end.events[0].score).toBe(state === 5 ? '0-0' : state === 7 ? '0-0 (AET)' : '0-0 (PEN 4-3)');
    expect(step(f, 3, end.next).events).toEqual([]);
  }
});

it('suspends pending sends when the scoreboard rolls back before the event feed', () => {
  const f = fixture(2, [goal()], [1, 0]);
  const sent = step(f, 3, step(f, 2, live).next);
  const corrected = fixture(2, [goal()], [0, 0]);
  const hold = step(corrected, 4, sent.next);
  expect(hold.invalidated).toEqual([sent.events[0].key]);
  expect(hold.events).toEqual([]);
  expect(step(corrected, 5, hold.next).events[0]).toMatchObject({ kind: 'GOAL_CORRECTION', score: '0-0' });
  expect(step(f, 5, hold.next).events).toEqual([]);
});
