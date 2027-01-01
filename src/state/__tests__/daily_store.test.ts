import { describe, expect, it } from 'vitest';
import { DailyStore } from '../DailyStore';
import { isConsecutiveDay } from '../../utils/daily';
import { DAILY_HISTORY_SIZE, DAILY_STORAGE_KEY } from '../../utils/constants';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function memStorage(seed?: string): StorageLike & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  if (seed !== undefined) raw.set(DAILY_STORAGE_KEY, seed);
  return {
    raw,
    getItem: (k: string) => raw.get(k) ?? null,
    setItem: (k: string, v: string) => void raw.set(k, v),
  };
}

const TODAY = 20260531;

describe('DailyStore — new-day creation + run counting', () => {
  it("creates today's entry on first run and counts runs", () => {
    const s = new DailyStore(memStorage());
    expect(s.today(TODAY)).toBe(null);
    const r1 = s.submitDaily(TODAY, 1000, 100, 'pulse');
    expect(r1.runs).toBe(1);
    expect(r1.isBest).toBe(true); // first scoring run is a best
    const r2 = s.submitDaily(TODAY, 500, 50, 'pulse');
    expect(r2.runs).toBe(2);
    expect(s.today(TODAY)?.runs).toBe(2);
  });

  it('NEONDRIFT-T105 a run that ends after midnight is saved under the day it started', () => {
    const storage = memStorage();
    const s = new DailyStore(storage);
    const result = s.submitDaily(20261231, 1000, 100, 'pulse', 20270101);
    expect(result.dayOver).toBe(true);

    const reopened = new DailyStore(storage);
    expect(reopened.today(20261231)).toMatchObject({ bestScore: 1000, bestDistance: 100, runs: 1 });
    expect(reopened.today(20270101)).toBeNull();
    expect(reopened.submitDaily(20270101, 1000, 100, 'pulse').dayOver).toBe(false);
    expect(reopened.submitDaily(20270101, 1000, 100, 'pulse', 20270101).dayOver).toBe(false);
  });
});

describe('DailyStore — best update', () => {
  it('only raises the best when beaten, recording its distance + car', () => {
    const s = new DailyStore(memStorage());
    s.submitDaily(TODAY, 1000, 100, 'pulse');
    const worse = s.submitDaily(TODAY, 600, 200, 'nova'); // higher distance, lower score
    expect(worse.isBest).toBe(false);
    expect(worse.bestScore).toBe(1000);
    const better = s.submitDaily(TODAY, 1500, 150, 'ghost');
    expect(better.isBest).toBe(true);
    const entry = s.today(TODAY)!;
    expect(entry.bestScore).toBe(1500);
    expect(entry.bestDistance).toBe(150);
    expect(entry.bestCarId).toBe('ghost');
    expect(entry.runs).toBe(3);
  });
});

describe('DailyStore — 7-day rolling prune', () => {
  it(`keeps only the ${DAILY_HISTORY_SIZE} most-recent days, newest first`, () => {
    const s = new DailyStore(memStorage());
    // Submit 10 consecutive days (20260525..20260603); only the 7 newest survive.
    for (let day = 25; day <= 31; day++) s.submitDaily(20260500 + day, day * 100, day, 'pulse');
    for (let day = 1; day <= 3; day++) s.submitDaily(20260600 + day, (30 + day) * 100, day, 'pulse');

    const hist = s.history();
    expect(hist).toHaveLength(DAILY_HISTORY_SIZE);
    // Newest first.
    expect(hist[0].dateKey).toBe(20260603);
    expect(hist[hist.length - 1].dateKey).toBe(20260528);
    // The oldest days were pruned.
    expect(hist.some((e) => e.dateKey === 20260525)).toBe(false);
    expect(hist.some((e) => e.dateKey === 20260527)).toBe(false);
    // Sorted descending.
    const keys = hist.map((e) => e.dateKey);
    expect(keys).toEqual([...keys].sort((a, b) => b - a));
  });
});

describe('DailyStore — persistence + resilience', () => {
  it('round-trips across instances sharing the same storage', () => {
    const store = memStorage();
    const a = new DailyStore(store);
    a.submitDaily(TODAY, 1234, 120, 'nova');
    const b = new DailyStore(store);
    expect(b.today(TODAY)).toMatchObject({ bestScore: 1234, bestDistance: 120, bestCarId: 'nova', runs: 1 });
  });

  it('degrades to in-memory with no storage and never throws', () => {
    const s = new DailyStore(null);
    expect(() => s.submitDaily(TODAY, 999, 99, 'pulse')).not.toThrow();
    expect(s.today(TODAY)?.bestScore).toBe(999);
  });

  it('falls back to an empty history on a corrupt blob', () => {
    const s = new DailyStore(memStorage('{not json'));
    expect(s.history()).toHaveLength(0);
  });
});

describe('isConsecutiveDay — date arithmetic (pure)', () => {
  it('is true only for the immediately-following calendar day (handles boundaries)', () => {
    expect(isConsecutiveDay(20260531, 20260601)).toBe(true); // month boundary
    expect(isConsecutiveDay(20261231, 20270101)).toBe(true); // year boundary
    expect(isConsecutiveDay(20260531, 20260602)).toBe(false); // a gap
    expect(isConsecutiveDay(20260531, 20260531)).toBe(false); // same day
    expect(isConsecutiveDay(0, 20260601)).toBe(false); // no prior day
  });
});

describe('DailyStore — PROG-1 streak + firstOfDay', () => {
  it('firstOfDay is true only on the first run of a day; streak holds on replays', () => {
    const s = new DailyStore(memStorage());
    const first = s.submitDaily(TODAY, 1000, 100, 'pulse');
    expect(first.firstOfDay).toBe(true);
    expect(first.streak).toBe(1);
    const replay = s.submitDaily(TODAY, 2000, 200, 'pulse');
    expect(replay.firstOfDay).toBe(false); // a replay, not a new day
    expect(replay.streak).toBe(1); // streak unchanged by replays
  });

  it('the streak grows on consecutive days and resets after a gap', () => {
    const s = new DailyStore(memStorage());
    expect(s.submitDaily(20260531, 100, 10, 'pulse').streak).toBe(1);
    expect(s.submitDaily(20260601, 100, 10, 'pulse').streak).toBe(2); // next day
    expect(s.submitDaily(20260602, 100, 10, 'pulse').streak).toBe(3); // next day
    expect(s.submitDaily(20260610, 100, 10, 'pulse').streak).toBe(1); // gap → reset
  });

  it('NEONDRIFT-T105 the new day can still be played first and adds to the streak', () => {
    const s = new DailyStore(memStorage());
    expect(s.submitDaily(20261231, 1000, 100, 'pulse', 20270101).streak).toBe(1);
    expect(s.submitDaily(20270101, 500, 50, 'pulse')).toMatchObject({
      firstOfDay: true,
      runs: 1,
      streak: 2,
      bestScore: 500,
    });
  });

  it('streak persists across sessions', () => {
    const storage = memStorage();
    const a = new DailyStore(storage);
    a.submitDaily(20260531, 100, 10, 'pulse');
    const b = new DailyStore(storage); // next session
    expect(b.submitDaily(20260601, 100, 10, 'pulse').streak).toBe(2); // continues the streak
  });

  it('NEONDRIFT-T72 the streak stands today and the day after and is gone after a missed day', () => {
    const storage = memStorage();
    const store = new DailyStore(storage);
    expect(store.streak(20261231)).toBe(0);
    store.submitDaily(20261230, 100, 10, 'pulse');
    store.submitDaily(20261231, 100, 10, 'pulse');

    const reopened = new DailyStore(storage);
    expect(reopened.streak(20261231)).toBe(2);
    expect(reopened.streak(20270101)).toBe(2);
    expect(reopened.streak(20270102)).toBe(0);
    expect(reopened.streak(20270101)).toBe(2);

    const legacy = new DailyStore(memStorage(JSON.stringify({ history: store.history() })));
    expect(legacy.today(20261231)?.runs).toBe(1);
    expect(legacy.streak(20261231)).toBe(0);
  });
});
