import { useState } from 'react';
import { Header } from '../components/Header';
import { useDays, useExerciseMap, useNextDayId, useRestDayNotes, useSessions } from '../db/hooks';
import { saveSession, setNextDayId } from '../db/repo';
import type { WorkoutDay } from '../db/types';
import { fmtDate, fmtDuration, WEEKDAYS_LONG } from '../lib/format';
import { navigate } from '../lib/router';
import { createSession, getNextWorkout } from '../logic/plan';
import { unlockAudio } from '../lib/sound';

export function TrainingHome() {
  const days = useDays();
  const sessions = useSessions();
  const exercises = useExerciseMap();
  const notes = useRestDayNotes();
  const nextDayId = useNextDayId();
  const [showPaused, setShowPaused] = useState(false);

  if (!days || !sessions || !exercises || !notes || nextDayId === undefined) return <div className="page" />;

  const weekday = new Date().getDay();
  const todayNote = notes[String(weekday)]?.trim() ?? '';
  const running = sessions.find((s) => s.endedAt == null);
  const rotation = getNextWorkout(days, sessions, nextDayId);
  const paused = days.filter((d) => !d.active);
  const lastByDay = (dayId: string) => sessions.find((s) => s.dayId === dayId && s.endedAt != null);

  const start = async (day: WorkoutDay) => {
    unlockAudio();
    if (running && !confirm(`Es läuft noch „${running.dayName}“. Trotzdem ein neues Training starten?`)) return;
    const session = createSession(day, exercises, sessions);
    await saveSession(session);
    navigate(`training/${session.id}`);
  };

  const skipToNext = () => {
    const candidate = rotation.upcoming[0];
    if (!candidate) return;
    void setNextDayId(candidate.id === rotation.autoNext?.id ? null : candidate.id);
  };

  const stepLabel = (d: WorkoutDay) => {
    const idx = rotation.active.findIndex((a) => a.id === d.id);
    return idx >= 0 ? `${idx + 1} / ${rotation.active.length}` : 'pausiert';
  };

  const card = (d: WorkoutDay, highlight = false) => {
    const last = lastByDay(d.id);
    return (
      <button key={d.id} className={`day-card ${highlight ? 'today' : ''} ${d.active ? '' : 'paused'}`} onClick={() => start(d)}>
        <div className="day-card-top">
          <span className="day-name">{d.name}</span>
          <span className="day-weekdays">{stepLabel(d)}</span>
        </div>
        <div className="day-card-meta">
          {d.slots.length} Übungen
          {last ? ` · zuletzt ${fmtDate(last.startedAt)}` : ' · noch nie trainiert'}
          {!d.active && ' · pausiert'}
        </div>
        {highlight && <div className="day-card-cta">Training starten ›</div>}
      </button>
    );
  };

  const rotationHint = rotation.isOverridden
    ? `Manuell gewählt · regulär wäre „${rotation.autoNext?.name}“`
    : rotation.lastSession
      ? `Zuletzt: ${rotation.lastSession.dayName} (${fmtDate(rotation.lastSession.startedAt)})`
      : 'Start deiner Reihenfolge';

  return (
    <div className="page">
      <Header title="Training" subtitle={`${WEEKDAYS_LONG[weekday]}, ${new Date().toLocaleDateString('de-DE')}`} />

      {running && (
        <button className="resume-card" onClick={() => navigate(`training/${running.id}`)}>
          <div className="resume-title">Training fortsetzen</div>
          <div className="resume-meta">
            {running.dayName} · seit {fmtDuration(Date.now() - running.startedAt)} ·{' '}
            {running.blocks.reduce((n, b) => n + b.sets.filter((s) => s.done).length, 0)} erledigt
          </div>
        </button>
      )}

      {todayNote && <div className="day-note">Heute: {todayNote}</div>}

      {rotation.next ? (
        <section>
          <div className="section-head">
            <h2 className="section-title">Als Nächstes dran</h2>
            <div className="section-actions">
              {rotation.isOverridden && (
                <button className="text-btn" onClick={() => void setNextDayId(null)}>
                  Zurücksetzen
                </button>
              )}
              {rotation.upcoming.length > 0 && (
                <button className="text-btn accent" onClick={skipToNext}>
                  Überspringen ↻
                </button>
              )}
            </div>
          </div>
          <p className="rotation-hint">{rotationHint}</p>
          {card(rotation.next, true)}
        </section>
      ) : (
        days.length > 0 && <div className="rest-day">Alle Einheiten sind pausiert</div>
      )}

      {rotation.upcoming.length > 0 && (
        <section>
          <h2 className="section-title">Danach in der Reihenfolge</h2>
          {rotation.upcoming.map((d) => card(d))}
        </section>
      )}

      {paused.length > 0 && (
        <section>
          <button className="section-toggle" onClick={() => setShowPaused((v) => !v)}>
            {showPaused ? '▾' : '▸'} Pausiert ({paused.length})
          </button>
          {showPaused && paused.map((d) => card(d))}
        </section>
      )}

      {days.length === 0 && <p className="muted center">Noch keine Trainingseinheiten. Lege sie in den Einstellungen an.</p>}
    </div>
  );
}
