import { useMemo, useState } from 'react';
import type { Exercise, SessionBlock, SetEntry } from '../db/types';
import { fmtClock, fmtDate, fmtSets, uid } from '../lib/format';
import type { ExerciseSessionEntry } from '../logic/history';
import { daysSince, deloadTargets, LONG_BREAK_DAYS, suggest, type TargetSet } from '../logic/progression';
import { detectRecords, RECORD_LABEL } from '../logic/records';
import { deloadWeight, stepDown, stepUp } from '../logic/weights';
import { NumInput } from './NumInput';

interface Props {
  block: SessionBlock;
  exercise: Exercise | undefined;
  variants: Exercise[];
  /** Verlauf dieser Übung ohne das laufende Training, neuestes zuerst */
  history: ExerciseSessionEntry[];
  onUpdate: (fn: (b: SessionBlock) => SessionBlock) => void;
  onSwitchVariant: (exerciseId: string) => void;
  onSetDone: (exercise: Exercise) => void;
  onMove?: (dir: -1 | 1) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onRemoveBlock?: () => void;
}

const FALLBACK_MODE = { kind: 'schritt', step: 2.5 } as const;
const RIR_VALUES = [0, 1, 2, 3, 4] as const;

export function BlockCard({
  block,
  exercise,
  variants,
  history,
  onUpdate,
  onSwitchVariant,
  onSetDone,
  onMove,
  canMoveUp,
  canMoveDown,
  onRemoveBlock,
}: Props) {
  const mode = exercise?.weightMode ?? FALLBACK_MODE;
  const [selected, setSelected] = useState<number | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [modeOverride, setModeOverride] = useState<'none' | 'hold' | 'deload'>('none');

  const suggestion = useMemo(
    () =>
      exercise
        ? suggest({
            repMin: exercise.repMin,
            repMax: exercise.repMax,
            weightMode: exercise.weightMode,
            startWeight: exercise.startWeight,
            sets: block.plannedSets,
            history: history.map((h) => h.sets),
          })
        : null,
    [exercise, history, block.plannedSets],
  );

  const records = useMemo(
    () =>
      detectRecords(
        history.flatMap((h) => h.sets),
        block.sets.map((s) => (s.done && !s.warmup && s.reps != null ? { weight: s.weight, reps: s.reps } : null)),
      ),
    [history, block.sets],
  );

  const firstOpen = block.sets.findIndex((s) => !s.done);
  const active = selected ?? (firstOpen >= 0 ? firstOpen : null);
  const workingSets = block.sets.filter((s) => !s.warmup);
  const doneCount = workingSets.filter((s) => s.done).length;

  const patchSet = (i: number, patch: Partial<SetEntry>) =>
    onUpdate((b) => ({ ...b, sets: b.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  const toggleDone = (i: number) => {
    const s = block.sets[i];
    if (s.done) {
      patchSet(i, { done: false });
      setSelected(i);
      return;
    }
    let weight = s.weight;
    if (weight == null) {
      if (mode.kind === 'koerpergewicht') weight = 0;
      else {
        setSelected(i);
        alert('Bitte zuerst das Gewicht eintragen.');
        return;
      }
    }
    const workIdx = block.sets.slice(0, i).filter((x) => !x.warmup).length;
    const reps = s.reps ?? suggestion?.sets[workIdx]?.reps ?? exercise?.repMin ?? 0;
    patchSet(i, { done: true, weight, reps });
    setSelected(null);
    if (exercise && !s.warmup) onSetDone(exercise);
  };

  const applyTargets = (targets: TargetSet[]) =>
    onUpdate((b) => {
      let workIdx = 0;
      return {
        ...b,
        sets: b.sets.map((s) => {
          if (s.warmup) return s;
          const t = targets[workIdx++];
          return s.done || !t ? s : { ...s, weight: t.weight, reps: t.reps };
        }),
      };
    });

  const addSet = () =>
    onUpdate((b) => {
      const lastWork = [...b.sets].reverse().find((s) => !s.warmup);
      const workCount = b.sets.filter((s) => !s.warmup).length;
      const target = suggestion?.sets[workCount] ?? suggestion?.sets[suggestion.sets.length - 1];
      return {
        ...b,
        sets: [
          ...b.sets,
          { id: uid(), weight: lastWork?.weight ?? target?.weight ?? null, reps: target?.reps ?? lastWork?.reps ?? null, done: false },
        ],
      };
    });

  const addWarmupSet = () =>
    onUpdate((b) => {
      const firstWork = b.sets.find((s) => !s.warmup);
      const baseWeight = firstWork?.weight ?? suggestion?.sets[0]?.weight ?? null;
      const warmupWeight = baseWeight != null && baseWeight > 0 ? deloadWeight(baseWeight, mode, 0.5) : baseWeight;
      const insertAt = b.sets.findIndex((s) => !s.warmup);
      const warmupEntry: SetEntry = { id: uid(), weight: warmupWeight, reps: 8, done: false, warmup: true };
      const next = [...b.sets];
      next.splice(insertAt < 0 ? next.length : insertAt, 0, warmupEntry);
      return { ...b, sets: next };
    });

  const removeSet = () => {
    if (block.sets.length === 0) return;
    let idx = -1;
    for (let i = block.sets.length - 1; i >= 0; i--) if (!block.sets[i].done) { idx = i; break; }
    if (idx < 0) {
      if (!confirm('Alle Sätze sind erledigt. Letzten Satz trotzdem entfernen?')) return;
      idx = block.sets.length - 1;
    }
    setSelected(null);
    onUpdate((b) => ({ ...b, sets: b.sets.filter((_, i) => i !== idx) }));
  };

  const last = history[0];
  const pauseDays = last ? daysSince(last.session.startedAt) : null;
  const hasLongBreak = pauseDays != null && pauseDays >= LONG_BREAK_DAYS;
  const deloadSetTargets =
    suggestion && exercise && suggestion.sets.some((s) => (s.weight ?? 0) > 0)
      ? deloadTargets(suggestion.sets, exercise.repMin, mode)
      : null;

  const displayedTargets =
    modeOverride === 'deload' && deloadSetTargets
      ? deloadSetTargets
      : modeOverride === 'hold' && suggestion?.hold
        ? suggestion.hold
        : suggestion?.sets;

  const displayedHeadline =
    modeOverride === 'deload'
      ? 'Deload (−10 %) – locker reinkommen'
      : modeOverride === 'hold'
        ? 'Gewicht beibehalten'
        : suggestion?.headline;

  const allDone = workingSets.length > 0 && doneCount === workingSets.length;

  let workCounter = 0;

  return (
    <section className={`block-card ${allDone ? 'complete' : ''}`}>
      <div className="block-head">
        <div className="block-titles">
          {block.category && <div className="block-category">{block.category}</div>}
          <h3 className="block-name">{exercise?.name ?? block.exerciseName}</h3>
          {exercise && (
            <div className="block-meta">
              {exercise.repMin}–{exercise.repMax} Wdh · Pause {fmtClock(exercise.restSec)}
            </div>
          )}
        </div>
        <div className="block-head-right">
          {onMove && (
            <div className="block-order">
              <button className="btn-icon compact" disabled={!canMoveUp} onClick={() => onMove(-1)} aria-label="Übung nach oben">
                ↑
              </button>
              <button className="btn-icon compact" disabled={!canMoveDown} onClick={() => onMove(1)} aria-label="Übung nach unten">
                ↓
              </button>
            </div>
          )}
          <div className="block-progress">
            {doneCount}/{workingSets.length}
          </div>
        </div>
      </div>

      {variants.length > 1 && (
        <div className="chips" role="radiogroup" aria-label="Variante">
          {variants.map((v) => (
            <button
              key={v.id}
              role="radio"
              aria-checked={v.id === block.exerciseId}
              className={`chip ${v.id === block.exerciseId ? 'active' : ''}`}
              onClick={() => v.id !== block.exerciseId && onSwitchVariant(v.id)}
            >
              {v.name}
            </button>
          ))}
        </div>
      )}

      {exercise?.notes && (
        <button className="notes-toggle" onClick={() => setShowNotes((v) => !v)}>
          {showNotes ? '▾' : '▸'} Notiz
        </button>
      )}
      {showNotes && exercise?.notes && <div className="notes">{exercise.notes}</div>}

      <div className="last-time">
        <span className="label">Letztes Mal</span>
        {last ? (
          <>
            <span className="value">{fmtSets(last.sets, mode)}</span>
            <span className="date">{fmtDate(last.session.startedAt)}</span>
          </>
        ) : (
          <span className="value muted">–</span>
        )}
      </div>

      {suggestion && displayedTargets && (
        <div className={`target ${modeOverride === 'none' ? suggestion.kind : ''}`}>
          <span className="label">Ziel heute</span>
          <span className="value">{fmtSets(displayedTargets, mode)}</span>
          <span className="headline">{displayedHeadline}</span>
          {hasLongBreak && <span className="warning">Pause: {pauseDays} Tage seit dem letzten Mal</span>}
          <div className="target-actions">
            {suggestion.hold && (
              <button
                className="btn small ghost"
                onClick={() => {
                  const next = modeOverride === 'hold' ? 'none' : 'hold';
                  setModeOverride(next);
                  applyTargets(next === 'hold' ? suggestion.hold! : suggestion.sets);
                }}
              >
                {modeOverride === 'hold' ? 'Neues Gewicht nehmen' : 'Gewicht beibehalten'}
              </button>
            )}
            {hasLongBreak && deloadSetTargets && (
              <button
                className={`btn small ${modeOverride === 'deload' ? 'accent' : 'ghost'}`}
                onClick={() => {
                  const next = modeOverride === 'deload' ? 'none' : 'deload';
                  setModeOverride(next);
                  applyTargets(next === 'deload' ? deloadSetTargets : suggestion.sets);
                }}
              >
                {modeOverride === 'deload' ? 'Normalziel nehmen' : 'Deload (−10 %)'}
              </button>
            )}
          </div>
          {suggestion.warning && <span className="warning">⚠︎ {suggestion.warning}</span>}
        </div>
      )}

      <div className="sets">
        {block.sets.map((s, i) => {
          const workNum = s.warmup ? null : ++workCounter;
          return (
            <div key={s.id}>
              <div
                className={`set-row ${s.done ? 'done' : ''} ${s.warmup ? 'warmup' : ''} ${i === active ? 'selected' : ''}`}
                onClick={() => setSelected(i)}
              >
                <span className={`set-idx ${s.warmup ? 'warmup-tag' : ''}`}>
                  {s.warmup ? 'W' : records[i]?.length ? '🏆' : workNum}
                </span>
                <NumInput
                  value={s.weight}
                  onChange={(w) => patchSet(i, { weight: w })}
                  suffix={mode.kind === 'koerpergewicht' ? '+kg' : 'kg'}
                  placeholder={mode.kind === 'koerpergewicht' ? '0' : '?'}
                  ariaLabel={`Gewicht ${s.warmup ? 'Aufwärmsatz' : `Satz ${workNum}`}`}
                />
                <span className="times">×</span>
                <NumInput
                  integer
                  value={s.reps}
                  onChange={(r) => patchSet(i, { reps: r })}
                  suffix="Wdh"
                  ariaLabel={`Wiederholungen ${s.warmup ? 'Aufwärmsatz' : `Satz ${workNum}`}`}
                />
                <button
                  className={`check ${s.done ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDone(i);
                  }}
                  aria-label={s.done ? 'Satz nicht erledigt' : 'Satz erledigt'}
                >
                  ✓
                </button>
              </div>
              {!s.warmup && s.rir != null && i !== active && (
                <div className="rir-line">RIR {s.rir === 4 ? '4+' : s.rir}</div>
              )}
              {records[i]?.length > 0 && (
                <div className="record-line">🏆 Neuer Rekord: {records[i].map((r) => RECORD_LABEL[r]).join(' · ')}</div>
              )}
              {i === active && (
                <>
                  <div className="stepper-row">
                    <button className="btn step" onClick={() => patchSet(i, { weight: stepDown(s.weight, mode) })}>
                      − kg
                    </button>
                    <button className="btn step" onClick={() => patchSet(i, { weight: stepUp(s.weight, mode) })}>
                      + kg
                    </button>
                    <button className="btn step" onClick={() => patchSet(i, { reps: Math.max(0, (s.reps ?? 0) - 1) })}>
                      − Wdh
                    </button>
                    <button className="btn step" onClick={() => patchSet(i, { reps: (s.reps ?? 0) + 1 })}>
                      + Wdh
                    </button>
                  </div>
                  <div className="set-extras">
                    <button
                      className={`mini-chip ${s.warmup ? 'active' : ''}`}
                      onClick={() => patchSet(i, { warmup: !s.warmup, rir: !s.warmup ? null : s.rir })}
                    >
                      {s.warmup ? '✓ Aufwärmsatz' : 'Aufwärmsatz'}
                    </button>
                    {!s.warmup && (
                      <div className="rir-group" role="group" aria-label="RIR">
                        <span className="rir-label">RIR</span>
                        {RIR_VALUES.map((val) => (
                          <button
                            key={val}
                            className={`mini-chip ${s.rir === val ? 'active' : ''}`}
                            onClick={() => patchSet(i, { rir: s.rir === val ? null : val })}
                          >
                            {val === 4 ? '4+' : val}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="block-actions">
        <button className="btn small ghost" onClick={addSet}>
          + Satz
        </button>
        <button className="btn small ghost" onClick={addWarmupSet}>
          + Warm-up
        </button>
        <button className="btn small ghost" onClick={removeSet} disabled={block.sets.length === 0}>
          − Satz
        </button>
        {onRemoveBlock && (
          <button className="btn small danger-ghost" onClick={onRemoveBlock} aria-label="Übung entfernen">
            ✕
          </button>
        )}
      </div>
    </section>
  );
}
