// Push-Benachrichtigung am Ende der Pause – auch wenn die App im Hintergrund oder das iPhone gesperrt ist.
//
// iOS hält Web-Apps im Hintergrund an, darum kann die App sich nicht selbst wecken. Stattdessen meldet sie
// beim Start einer Pause dem Push-Server (Cloudflare Worker, Ordner worker/) „Benachrichtigung in X Sekunden“.
// Anders als eine Audiospur unterbricht eine Benachrichtigung die Musik anderer Apps nicht.
//
// Ist die App am Pausenende offen, übernimmt kurz vorher wieder der Ton in der App (RestTimerBar)
// und die Benachrichtigung wird abgesagt – sonst käme das Signal doppelt.
import { restTimer } from './restTimer';

const SERVER = (import.meta.env.VITE_PUSH_SERVER ?? '').replace(/\/+$/, '');
const SETTING_KEY = 'gym.push';
const SCHEDULED_KEY = 'gym.pushScheduledFor';
const TAG = 'rest-timer';
/** So kurz vor dem Ende übernimmt bei offener App der Ton in der App. */
const HANDOFF_MS = 4000;

export type PushStatus = 'unconfigured' | 'needs-install' | 'unsupported' | 'denied' | 'off' | 'on';

function isStandalone(): boolean {
  return (navigator as unknown as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export function pushStatus(): PushStatus {
  if (!SERVER) return 'unconfigured';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) && !isStandalone() ? 'needs-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  return localStorage.getItem(SETTING_KEY) === 'on' && Notification.permission === 'granted' ? 'on' : 'off';
}

// ---- Abo ----

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(msg)), ms))]);
}

function registration(): Promise<ServiceWorkerRegistration> {
  return withTimeout(navigator.serviceWorker.ready, 8000, 'Service Worker nicht bereit');
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
}

let subscription: PushSubscriptionJSON | null = null;

async function getSubscription(): Promise<PushSubscriptionJSON | null> {
  if (subscription) return subscription;
  const sub = await (await registration()).pushManager.getSubscription();
  subscription = sub ? sub.toJSON() : null;
  return subscription;
}

/** Muss direkt im Tap aufgerufen werden (iOS fragt die Erlaubnis nur dann ab). Gibt eine Fehlermeldung zurück. */
export async function enablePush(): Promise<string | null> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return 'Benachrichtigungen wurden nicht erlaubt.';
    const res = await fetch(`${SERVER}/key`);
    if (!res.ok) throw new Error(`Server antwortet mit ${res.status}`);
    const key = b64urlToBytes(((await res.json()) as { publicKey: string }).publicKey);
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    subscription = sub.toJSON();
    localStorage.setItem(SETTING_KEY, 'on');
    sync();
    return null;
  } catch (e) {
    return `Einrichten fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function disablePush(): Promise<void> {
  localStorage.removeItem(SETTING_KEY);
  await cancelPush();
  try {
    const sub = await (await registration()).pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    /* egal */
  }
  subscription = null;
}

// ---- Server ----

async function post(path: string, body: unknown): Promise<boolean> {
  try {
    // text/plain statt JSON: „einfache“ Anfrage ohne CORS-Preflight, also schneller
    const res = await fetch(`${SERVER}${path}`, { method: 'POST', body: JSON.stringify(body), keepalive: true });
    return res.ok;
  } catch {
    return false;
  }
}

// Anfragen nacheinander schicken, damit z. B. „+30 s“ kurz nach dem Start nicht überholt wird.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(fn: () => Promise<unknown>) {
  queue = queue.then(fn, fn);
}

/** endAt des Timers, für den beim Server eine Benachrichtigung aussteht. */
let scheduledFor: number | null = Number(localStorage.getItem(SCHEDULED_KEY)) || null;
/** endAt des Timers, für den kurz vor Ende an den Ton in der App übergeben wurde. */
let handedToApp: number | null = null;

function setScheduled(endAt: number | null) {
  scheduledFor = endAt;
  if (endAt) localStorage.setItem(SCHEDULED_KEY, String(endAt));
  else localStorage.removeItem(SCHEDULED_KEY);
}

async function schedulePush(endAt: number, label: string): Promise<void> {
  const sub = await getSubscription().catch(() => null);
  const delayMs = endAt - Date.now();
  if (!sub || delayMs <= 0) return;
  setScheduled(endAt);
  const ok = await post('/schedule', { subscription: sub, delayMs, title: 'Pause vorbei!', body: `Nächster Satz 💪 · ${label}` });
  if (!ok && scheduledFor === endAt) setScheduled(null);
}

async function cancelPush(): Promise<void> {
  if (scheduledFor == null) return;
  setScheduled(null);
  const sub = await getSubscription().catch(() => null);
  if (sub) await post('/cancel', { subscription: sub });
}

/** Testlauf aus den Einstellungen. Gibt eine Fehlermeldung zurück. */
export async function testPush(seconds: number): Promise<string | null> {
  // Pro iPhone gibt es nur einen Wecker auf dem Server – der Test würde den laufenden Timer ersetzen
  if (restTimer.get()) return 'Es läuft gerade ein Pausentimer. Teste es, wenn keine Pause läuft.';
  const sub = await getSubscription().catch(() => null);
  if (!sub) return 'Kein Abo vorhanden – Schalter einmal aus- und wieder einschalten.';
  const ok = await post('/schedule', { subscription: sub, delayMs: seconds * 1000, title: 'Test 🔔', body: 'So sieht das Pausenende aus.' });
  return ok ? null : 'Server nicht erreichbar. Hast du Internet?';
}

/** Kommt für dieses Timer-Ende eine Benachrichtigung? Dann piept die App beim Zurückkehren nicht zusätzlich. */
export function pushCovers(endAt: number): boolean {
  return scheduledFor === endAt;
}

// ---- Abgleich mit dem Pausentimer ----

function sync() {
  if (pushStatus() !== 'on') return;
  const s = restTimer.get();
  if (!s) {
    handedToApp = null;
    enqueue(cancelPush);
    return;
  }
  if (s.endAt === scheduledFor || s.endAt === handedToApp) return; // z. B. nur markAlerted()
  const remaining = s.endAt - Date.now();
  // Schon (fast) vorbei, z. B. per −15 s, oder App offen und Ende kurz bevor → Ton in der App
  if (remaining < 1500 || (document.visibilityState === 'visible' && remaining <= HANDOFF_MS)) {
    handedToApp = s.endAt;
    enqueue(cancelPush);
    return;
  }
  handedToApp = null;
  enqueue(() => schedulePush(s.endAt, s.label));
}

/** Kurz vor dem Ende bei offener App: Benachrichtigung absagen, der Ton in der App übernimmt. */
function checkHandoff() {
  const s = restTimer.get();
  if (!s || scheduledFor !== s.endAt || document.visibilityState !== 'visible') return;
  const remaining = s.endAt - Date.now();
  if (remaining > 0 && remaining <= HANDOFF_MS) {
    handedToApp = s.endAt;
    enqueue(cancelPush);
  }
}

function onVisibility() {
  const s = restTimer.get();
  if (document.visibilityState === 'hidden') {
    // App kurz vor Ende verlassen → Benachrichtigung doch wieder anmelden
    if (s && handedToApp === s.endAt && s.endAt - Date.now() > 1000) {
      handedToApp = null;
      enqueue(() => schedulePush(s.endAt, s.label));
    }
    return;
  }
  checkHandoff();
  // Zugestellte Pausen-Benachrichtigungen aufräumen, wenn man in die App zurückkommt
  if (pushStatus() === 'on') {
    void registration()
      .then((reg) => reg.getNotifications({ tag: TAG }))
      .then((list) => list.forEach((n) => n.close()))
      .catch(() => {});
  }
}

export function installRestPush(): void {
  if (!SERVER) return;
  restTimer.subscribe(sync);
  document.addEventListener('visibilitychange', onVisibility);
  window.setInterval(checkHandoff, 1000);
}
