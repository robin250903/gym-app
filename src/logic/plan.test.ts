import { describe, expect, it } from 'vitest';
import type { Session, WorkoutDay } from '../db/types';
import { getNextWorkout } from './plan';

const makeDay = (id: string, name: string, order: number, active = true): WorkoutDay => ({
  id,
  name,
  weekdays: [],
  slots: [],
  active,
  order,
});

const makeSession = (id: string, dayId: string, startedAt: number, endedAt: number | null = startedAt + 3600_000): Session => ({
  id,
  dayId,
  dayName: dayId,
  startedAt,
  endedAt,
  blocks: [],
});

describe('getNextWorkout', () => {
  const days: WorkoutDay[] = [
    makeDay('pull', 'Pull', 0, true),
    makeDay('push', 'Push', 1, true),
    makeDay('uk', 'Unterkörper', 2, false),
    makeDay('oka', 'Oberkörper A', 3, true),
  ];

  it('startet mit der ersten aktiven Einheit, wenn noch kein Training vorhanden ist', () => {
    const res = getNextWorkout(days, []);
    expect(res.next?.id).toBe('pull');
    expect(res.upcoming.map((d) => d.id)).toEqual(['push', 'oka']);
    expect(res.lastSession).toBeNull();
    expect(res.isOverridden).toBe(false);
  });

  it('schlägt nach Pull automatisch Push vor', () => {
    const res = getNextWorkout(days, [makeSession('s1', 'pull', 1000)]);
    expect(res.next?.id).toBe('push');
    expect(res.upcoming.map((d) => d.id)).toEqual(['oka', 'pull']);
    expect(res.lastSession?.id).toBe('s1');
  });

  it('springt nach der letzten aktiven Einheit wieder an den Anfang', () => {
    const res = getNextWorkout(days, [
      makeSession('s1', 'pull', 1000),
      makeSession('s2', 'push', 2000),
      makeSession('s3', 'oka', 3000),
    ]);
    expect(res.next?.id).toBe('pull');
    expect(res.upcoming.map((d) => d.id)).toEqual(['push', 'oka']);
  });

  it('ignoriert pausierte und noch laufende Einheiten', () => {
    const res = getNextWorkout(days, [
      makeSession('s1', 'pull', 1000),
      makeSession('s2', 'uk', 2000), // pausiert
      makeSession('s3', 'push', 3000, null), // läuft noch
    ]);
    expect(res.next?.id).toBe('push');
    expect(res.lastSession?.id).toBe('s1');
  });

  it('unterstützt manuelles Überspringen / Anpassen und rotiert upcoming entsprechend', () => {
    const res = getNextWorkout(days, [makeSession('s1', 'pull', 1000)], 'oka');
    expect(res.autoNext?.id).toBe('push');
    expect(res.next?.id).toBe('oka');
    expect(res.upcoming.map((d) => d.id)).toEqual(['pull', 'push']);
    expect(res.isOverridden).toBe(true);
  });

  it('fällt bei ungültigem oder pausiertem Override auf die Automatik zurück', () => {
    const res = getNextWorkout(days, [makeSession('s1', 'pull', 1000)], 'uk');
    expect(res.next?.id).toBe('push');
    expect(res.isOverridden).toBe(false);
  });

  it('gibt null zurück, wenn keine Einheit aktiv ist', () => {
    const res = getNextWorkout([makeDay('uk', 'Unterkörper', 0, false)], []);
    expect(res.next).toBeNull();
    expect(res.upcoming).toEqual([]);
  });
});
