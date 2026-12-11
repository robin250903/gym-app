import type { Exercise, Session, SessionBlock, Slot, WorkoutDay } from '../db/types';
import { uid } from '../lib/format';
import { exerciseHistory, lastVariantForSlot } from './history';
import { suggest, type Suggestion } from './progression';

/** Vorschlag für eine Übung auf Basis aller bisherigen Trainings. */
export function suggestionFor(
  exercise: Exercise,
  plannedSets: number,
  sessions: Session[],
  excludeSessionId?: string,
): Suggestion {
  const history = exerciseHistory(sessions, exercise.id, excludeSessionId).map((h) => h.sets);
  return suggest({
    repMin: exercise.repMin,
    repMax: exercise.repMax,
    weightMode: exercise.weightMode,
    startWeight: exercise.startWeight,
    sets: Math.max(1, plannedSets),
    history,
  });
}

export function setsFromSuggestion(s: Suggestion) {
  return s.sets.map((t) => ({ id: uid(), weight: t.weight, reps: t.reps, done: false }));
}

export function buildBlock(
  slot: Pick<Slot, 'id' | 'category' | 'sets'> | null,
  exercise: Exercise,
  sessions: Session[],
  excludeSessionId?: string,
  plannedSets = slot?.sets ?? 3,
): SessionBlock {
  const sug = suggestionFor(exercise, plannedSets, sessions, excludeSessionId);
  return {
    id: uid(),
    slotId: slot?.id ?? null,
    category: slot?.category ?? '',
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    plannedSets,
    sets: setsFromSuggestion(sug),
  };
}

/** Legt ein neues Training für einen Trainingstag an (noch nicht gespeichert). */
export function createSession(day: WorkoutDay, exercises: Map<string, Exercise>, sessions: Session[]): Session {
  const blocks: SessionBlock[] = [];
  for (const slot of day.slots) {
    const available = slot.variantIds.filter((id) => exercises.has(id));
    if (!available.length) continue;
    const last = lastVariantForSlot(sessions, slot.id);
    const exId = last && available.includes(last) ? last : available[0];
    blocks.push(buildBlock(slot, exercises.get(exId)!, sessions));
  }
  return { id: uid(), dayId: day.id, dayName: day.name, startedAt: Date.now(), endedAt: null, blocks };
}

export interface RotationState {
  /** Aktive Einheiten in der festgelegten Reihenfolge */
  active: WorkoutDay[];
  /** Zuletzt abgeschlossenes Training einer aktiven Einheit */
  lastSession: Session | null;
  /** Automatisch ermittelte nächste Einheit */
  autoNext: WorkoutDay | null;
  /** Aktuell vorgeschlagene nächste Einheit (inkl. manuellem Override) */
  next: WorkoutDay | null;
  /** Übrige aktive Einheiten in der kommenden Reihenfolge */
  upcoming: WorkoutDay[];
  /** true, wenn manuell von der automatischen Reihenfolge abgewichen wurde */
  isOverridden: boolean;
}

/**
 * Bestimmt die nächste Trainingseinheit anhand der festgelegten Reihenfolge
 * und des zuletzt abgeschlossenen aktiven Trainings.
 */
export function getNextWorkout(
  days: WorkoutDay[],
  sessions: Session[],
  overrideDayId?: string | null,
): RotationState {
  const active = [...days].filter((d) => d.active).sort((a, b) => a.order - b.order);
  if (active.length === 0) {
    return { active: [], lastSession: null, autoNext: null, next: null, upcoming: [], isOverridden: false };
  }

  const activeIds = new Set(active.map((d) => d.id));
  const finished = sessions
    .filter((s) => s.endedAt != null && s.dayId != null && activeIds.has(s.dayId))
    .sort((a, b) => b.startedAt - a.startedAt);

  const lastSession = finished[0] ?? null;
  const lastIdx = lastSession ? active.findIndex((d) => d.id === lastSession.dayId) : -1;
  const autoIdx = lastIdx >= 0 ? (lastIdx + 1) % active.length : 0;
  const autoNext = active[autoIdx];

  const overrideIdx = overrideDayId ? active.findIndex((d) => d.id === overrideDayId) : -1;
  const nextIdx = overrideIdx >= 0 ? overrideIdx : autoIdx;
  const next = active[nextIdx];
  const upcoming = Array.from({ length: active.length - 1 }, (_, k) => active[(nextIdx + 1 + k) % active.length]);

  return {
    active,
    lastSession,
    autoNext,
    next,
    upcoming,
    isOverridden: nextIdx !== autoIdx,
  };
}
