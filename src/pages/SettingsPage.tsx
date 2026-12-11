import { useEffect, useRef, useState } from 'react';
import { Header } from '../components/Header';
import { requestPersistentStorage } from '../db/db';
import { importBackup, parseBackup, shareOrDownloadBackup } from '../db/backup';
import { useDays, useExercises, useRestDayNotes, useSessions } from '../db/hooks';
import { saveDay, saveExercise, setRestDayNotes } from '../db/repo';
import type { WorkoutDay } from '../db/types';
import { uid, WEEKDAYS_LONG, WEEK_ORDER } from '../lib/format';
import { disablePush, enablePush, pushStatus, testPush, type PushStatus } from '../lib/restPush';
import { navigate } from '../lib/router';
import { playAlarm, unlockAudio } from '../lib/sound';
import { newExercise } from './ExerciseEditor';

export function SettingsPage() {
  const days = useDays();
  const exercises = useExercises();
  const notes = useRestDayNotes();
  const sessions = useSessions();
  const fileRef = useRef<HTMLInputElement>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [push, setPush] = useState<PushStatus>(pushStatus);
  const [pushMsg, setPushMsg] = useState<string | null>(null);

  useEffect(() => {
    void requestPersistentStorage().then(setPersisted);
  }, []);

  if (!days || !exercises || !notes || !sessions) return <div className="page" />;

  const move = async (d: WorkoutDay, dir: -1 | 1) => {
    const idx = days.indexOf(d);
    const other = days[idx + dir];
    if (!other) return;
    await Promise.all([saveDay({ ...d, order: other.order }), saveDay({ ...other, order: d.order })]);
  };

  const addDay = async () => {
    const name = prompt('Name des Trainingstags?')?.trim();
    if (!name) return;
    const day: WorkoutDay = {
      id: uid(),
      name,
      weekdays: [],
      slots: [],
      active: true,
      order: Math.max(-1, ...days.map((d) => d.order)) + 1,
    };
    await saveDay(day);
    navigate(`einstellungen/tag/${day.id}`);
  };

  const addExercise = async () => {
    const name = prompt('Name der Übung?')?.trim();
    if (!name) return;
    const ex = newExercise(name);
    await saveExercise(ex);
    navigate(`einstellungen/uebung/${ex.id}`);
  };

  const doExport = async () => {
    const res = await shareOrDownloadBackup();
    if (res === 'shared') setMessage('Backup geteilt ✓');
    else if (res === 'downloaded') setMessage('Backup heruntergeladen ✓');
  };

  const doImport = async (file: File) => {
    try {
      const backup = parseBackup(await file.text());
      const ok = confirm(
        `Backup vom ${new Date(backup.exportedAt).toLocaleString('de-DE')} mit ${backup.sessions.length} Trainings importieren?\n\nAlle aktuellen Daten auf diesem Gerät werden dabei ERSETZT.`,
      );
      if (!ok) return;
      await importBackup(backup);
      setMessage(`Import erfolgreich: ${backup.sessions.length} Trainings, ${backup.exercises.length} Übungen ✓`);
    } catch (e) {
      alert(`Import fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const activeOrder = new Map(days.filter((d) => d.active).map((d, idx) => [d.id, idx + 1]));
  const finished = sessions.filter((s) => s.endedAt != null).length;

  return (
    <div className="page">
      <Header title="Einstellungen" />

      <section className="card">
        <h2 className="section-title">Trainings-Reihenfolge</h2>
        <p className="muted small">
          Die Reihenfolge legt fest, welche Einheit nach deinem letzten Training als Nächstes vorgeschlagen wird.
        </p>
        {days.map((d, i) => (
          <div key={d.id} className="row-item">
            <button className="row-main" onClick={() => navigate(`einstellungen/tag/${d.id}`)}>
              <span className="row-title">
                {activeOrder.has(d.id) && <span className="order-num">{activeOrder.get(d.id)}.</span>} {d.name}{' '}
                {!d.active && <span className="badge">pausiert</span>}
              </span>
              <span className="muted">{d.slots.length} Übungen</span>
            </button>
            <button className="btn-icon" disabled={i === 0} onClick={() => move(d, -1)} aria-label="Nach oben">
              ↑
            </button>
            <button className="btn-icon" disabled={i === days.length - 1} onClick={() => move(d, 1)} aria-label="Nach unten">
              ↓
            </button>
          </div>
        ))}
        <button className="btn ghost block" onClick={addDay}>
          + Trainingseinheit
        </button>
      </section>

      <section className="card">
        <h2 className="section-title">Übungen ({exercises.length})</h2>
        {exercises.map((e) => (
          <button key={e.id} className="row-main standalone" onClick={() => navigate(`einstellungen/uebung/${e.id}`)}>
            <span className="row-title">{e.name}</span>
            <span className="muted">
              {e.repMin}–{e.repMax} Wdh · {e.restSec} s ·{' '}
              {e.weightMode.kind === 'liste' ? 'Gewichtsliste' : e.weightMode.kind === 'koerpergewicht' ? 'Körpergewicht' : `Schritt ${String(e.weightMode.step).replace('.', ',')} kg`}
            </span>
          </button>
        ))}
        <button className="btn ghost block" onClick={addExercise}>
          + Übung
        </button>
      </section>

      <section className="card">
        <h2 className="section-title">Tageshinweise (optional)</h2>
        <p className="muted small">Wird an diesem Wochentag oben als kurzer Hinweis angezeigt (z. B. Fußball).</p>
        {WEEK_ORDER.map((w) => (
          <label key={w} className="field inline">
            <span className="field-label">{WEEKDAYS_LONG[w]}</span>
            <input
              type="text"
              defaultValue={notes[String(w)] ?? ''}
              placeholder="z. B. Fußball ⚽"
              onBlur={(e) => {
                const value = e.target.value.trim();
                if ((notes[String(w)] ?? '') === value) return;
                const next = { ...notes };
                if (value) next[String(w)] = value;
                else delete next[String(w)];
                void setRestDayNotes(next);
              }}
            />
          </label>
        ))}
      </section>

      <section className="card">
        <h2 className="section-title">Backup</h2>
        <p className="muted small">
          Alle Daten liegen nur auf diesem iPhone. Exportiere regelmäßig ein Backup (z. B. „In Dateien sichern“ → iCloud
          Drive). {finished} Trainings gespeichert.
        </p>
        <button className="btn accent block" onClick={doExport}>
          Backup exportieren (JSON)
        </button>
        <button className="btn block" onClick={() => fileRef.current?.click()}>
          Backup importieren …
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
          }}
        />
        {message && <p className="success">{message}</p>}
      </section>

      <section className="card">
        <h2 className="section-title">App</h2>
        <div className="pr-row">
          <span>Dauerhafter Speicher</span>
          <strong>{persisted == null ? 'unbekannt' : persisted ? 'aktiv ✓' : 'nicht gewährt'}</strong>
        </div>
        <button
          className="btn block"
          onClick={() => {
            unlockAudio();
            playAlarm();
          }}
        >
          Timer-Ton testen 🔔
        </button>
        <p className="muted small">Ist das iPhone stumm geschaltet, bleibt der Ton aus – das Timer-Ende blinkt dann nur.</p>

        <label className="toggle">
          <input
            type="checkbox"
            checked={push === 'on'}
            disabled={push !== 'on' && push !== 'off'}
            onChange={async (e) => {
              setPushMsg(null);
              if (e.target.checked) setPushMsg(await enablePush());
              else await disablePush();
              setPush(pushStatus());
            }}
          />
          Benachrichtigung am Pausenende
        </label>
        <p className="muted small">{PUSH_HINTS[push]}</p>
        {push === 'on' && (
          <button
            className="btn block"
            onClick={async () => {
              const err = await testPush(10);
              setPushMsg(err ?? 'Test unterwegs – iPhone jetzt sperren, in 10 s kommt die Benachrichtigung.');
            }}
          >
            Test-Benachrichtigung in 10 s 🔒
          </button>
        )}
        {pushMsg && <p className="muted small">{pushMsg}</p>}
        <p className="muted small">Version {__APP_VERSION__}</p>
      </section>
    </div>
  );
}

const PUSH_HINTS: Record<PushStatus, string> = {
  on: 'Kommt auch, wenn die App im Hintergrund oder das iPhone gesperrt ist. Deine Musik läuft weiter. Beim Abhaken eines Satzes braucht das iPhone Internet.',
  off: 'Damit kommt das Pausenende auch, wenn die App im Hintergrund oder das iPhone gesperrt ist. Deine Musik läuft weiter.',
  denied: 'Benachrichtigungen sind blockiert. Erlauben unter iPhone-Einstellungen → Mitteilungen → Gym.',
  'needs-install': 'Geht nur in der App vom Home-Bildschirm (iOS 16.4 oder neuer).',
  unsupported: 'Dieses Gerät unterstützt keine Benachrichtigungen für Web-Apps.',
  unconfigured: 'Der Push-Server ist noch nicht eingerichtet (siehe README).',
};
