import { describe, expect, it } from 'vitest';
import type { Session, SetEntry } from '../db/types';
import { doneSets, weeklyActivity } from './history';
import { deloadWeight } from './weights';

describe('doneSets', () => {
  it('schließt Aufwärmsätze und unerledigte Sätze aus', () => {
    const sets: SetEntry[] = [
      { id: '1', weight: 40, reps: 10, done: true, warmup: true },
      { id: '2', weight: 80, reps: 8, done: true },
      { id: '3', weight: 80, reps: 8, done: false },
    ];
    expect(doneSets(sets)).toEqual([{ weight: 80, reps: 8 }]);
  });
});

describe('deloadWeight', () => {
  it('reduziert Schritt-Gewichte um ~10 % gerundet auf den Schritt', () => {
    expect(deloadWeight(100, { kind: 'schritt', step: 2.5 })).toBe(90);
    expect(deloadWeight(10, { kind: 'schritt', step: 2.5 })).toBe(7.5);
  });

  it('reduziert Listen-Gewichte auf die nächstpassende Stufe darunter', () => {
    expect(deloadWeight(20, { kind: 'liste', weights: [10, 12.5, 15, 17.5, 20] })).toBe(17.5);
    expect(deloadWeight(10, { kind: 'liste', weights: [10, 12.5, 15] })).toBe(10);
  });
});

describe('weeklyActivity', () => {
  const makeSession = (id: string, isoDate: string, setsCount = 3): Session => {
    const ts = new Date(isoDate).getTime();
    return {
      id,
      dayId: 'push',
      dayName: 'Push',
      startedAt: ts,
      endedAt: ts + 3600_000,
      blocks: [
        {
          id: 'b1',
          slotId: null,
          category: '',
          exerciseId: 'bankdruecken',
          exerciseName: 'Bankdrücken',
          plannedSets: setsCount,
          sets: Array.from({ length: setsCount }, (_, i) => ({
            id: `s${i}`,
            weight: 80,
            reps: 8,
            done: true,
          })),
        },
      ],
    };
  };

  it('zählt Trainings und Arbeitssätze dieser Woche sowie 4-Wochen-Schnitt', () => {
    // Freitag, 11.12.2026
    const now = new Date('2026-12-11T15:00:00').getTime();
    const sessions: Session[] = [
      makeSession('s1', '2026-12-08T18:00:00', 4), // Di diese Woche
      makeSession('s2', '2026-12-10T18:00:00', 3), // Do diese Woche
      makeSession('s3', '2026-12-02T18:00:00', 3), // letzte Woche
      makeSession('s4', '2026-11-25T18:00:00', 3), // vor 2 Wochen
    ];
    const act = weeklyActivity(sessions, now, 4);
    expect(act.thisWeek).toBe(2);
    expect(act.thisWeekSets).toBe(7);
    expect(act.avgPerWeek).toBe(1);
    expect(act.totalSessions).toBe(4);
    expect(act.days).toHaveLength(28);
    expect(act.days.find((d) => d.isToday)?.key).toBe('2026-12-11');
  });
});
