// Push-Server für den Pausentimer der Gym-App.
//
// Die App meldet beim Start einer Pause „Benachrichtigung in X Sekunden“ an dieses Abo.
// Pro Abo (= iPhone) gibt es ein Durable Object, das einen Wecker (Alarm) stellt und dann
// die Push-Nachricht schickt. Gespeichert wird nur das Abo des laufenden Timers – keine Trainingsdaten.
// Die VAPID-Schlüssel erzeugt der Worker beim ersten Aufruf selbst und speichert sie dauerhaft.
import { DurableObject } from 'cloudflare:workers';
import { generateVapidKeys, sendPush, type PushSubscriptionJSON, type VapidKeys } from './webpush';

export interface Env {
  TIMERS: DurableObjectNamespace<PushTimer>;
  VAPID: DurableObjectNamespace<VapidStore>;
  /** Kommagetrennte Liste erlaubter Origins (CORS) */
  ALLOWED_ORIGINS: string;
  /** Kontakt für die Push-Dienste (VAPID „sub“) */
  VAPID_SUBJECT: string;
}

interface Job {
  sub: PushSubscriptionJSON;
  title: string;
  body: string;
  fireAt: number;
}

/** Push-Dienste der Browser. Andere Ziele werden abgelehnt, damit der Worker kein offenes Relais ist. */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const MAX_DELAY_MS = 60 * 60 * 1000;

export class VapidStore extends DurableObject<Env> {
  async getKeys(): Promise<VapidKeys> {
    let keys = await this.ctx.storage.get<VapidKeys>('keys');
    if (!keys) {
      keys = await generateVapidKeys();
      await this.ctx.storage.put('keys', keys);
    }
    return keys;
  }
}

function vapid(env: Env) {
  return env.VAPID.get(env.VAPID.idFromName('main'));
}

export class PushTimer extends DurableObject<Env> {
  async schedule(job: Job): Promise<void> {
    await this.ctx.storage.put('job', job);
    await this.ctx.storage.setAlarm(job.fireAt);
  }

  async cancel(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async alarm(): Promise<void> {
    const job = await this.ctx.storage.get<Job>('job');
    await this.ctx.storage.deleteAll();
    if (!job) return;
    // Zu spät (z. B. nach Ausfall)? Dann lieber gar keine Benachrichtigung mehr.
    if (Date.now() - job.fireAt > 60_000) return;
    const keys = await vapid(this.env).getKeys();
    const res = await sendPush(job.sub, { title: job.title, body: job.body }, keys, this.env.VAPID_SUBJECT);
    if (!res.ok) console.warn('Push fehlgeschlagen', res.status, await res.text().catch(() => ''));
  }
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  return allowed.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
    : {};
}

function json(data: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

function validSubscription(s: unknown): s is PushSubscriptionJSON {
  if (!s || typeof s !== 'object') return false;
  const sub = s as PushSubscriptionJSON;
  if (typeof sub.endpoint !== 'string' || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') return false;
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v.slice(0, 120) : fallback);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const { pathname } = new URL(req.url);

    if (req.method === 'GET' && pathname === '/key') {
      const keys = await vapid(env).getKeys();
      return json({ publicKey: keys.publicKey }, 200, headers);
    }

    if (req.method === 'POST' && (pathname === '/schedule' || pathname === '/cancel')) {
      let data: Record<string, unknown>;
      try {
        data = await req.json();
      } catch {
        return json({ error: 'Ungültiges JSON' }, 400, headers);
      }
      if (!validSubscription(data.subscription)) return json({ error: 'Ungültiges Abo' }, 400, headers);
      const stub = env.TIMERS.get(env.TIMERS.idFromName(data.subscription.endpoint));

      if (pathname === '/cancel') {
        await stub.cancel();
        return json({ ok: true }, 200, headers);
      }
      const delayMs = Number(data.delayMs);
      if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > MAX_DELAY_MS) return json({ error: 'Ungültige Dauer' }, 400, headers);
      await stub.schedule({
        sub: data.subscription,
        title: text(data.title, 'Pause vorbei!'),
        body: text(data.body, ''),
        fireAt: Date.now() + delayMs,
      });
      return json({ ok: true }, 200, headers);
    }

    return json({ error: 'Nicht gefunden' }, 404, headers);
  },
} satisfies ExportedHandler<Env>;
