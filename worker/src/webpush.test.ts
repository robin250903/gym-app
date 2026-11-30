import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
// @ts-expect-error – http_ece hat keine Typen
import ece from 'http_ece';
import { describe, expect, it } from 'vitest';
import { b64urlDecode, encryptPayload, generateVapidKeys, vapidAuthorization } from './webpush';

function browserSubscription() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16).toString('base64url');
  return {
    ecdh,
    sub: { endpoint: 'https://web.push.apple.com/QGuQyavXutnMOmhb', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth } },
  };
}

describe('encryptPayload', () => {
  it('lässt sich wie im Browser wieder entschlüsseln (unabhängige Implementierung http_ece)', async () => {
    const { ecdh, sub } = browserSubscription();
    const text = JSON.stringify({ title: 'Pause vorbei!', body: 'Nächster Satz 💪 · Bankdrücken' });
    const body = await encryptPayload(sub, new TextEncoder().encode(text));
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ecdh, authSecret: sub.keys.auth });
    expect(plain.toString('utf8')).toBe(text);
  });

  it('lehnt kaputte Abo-Schlüssel ab', async () => {
    const { sub } = browserSubscription();
    await expect(encryptPayload({ ...sub, keys: { ...sub.keys, auth: 'abc' } }, new Uint8Array(1))).rejects.toThrow();
  });
});

describe('vapidAuthorization', () => {
  it('erzeugt ein gültiges ES256-JWT für den Push-Dienst', async () => {
    const keys = await generateVapidKeys();
    expect(b64urlDecode(keys.publicKey)).toHaveLength(65);
    const now = Date.UTC(2026, 10, 30, 12);
    const header = await vapidAuthorization('https://web.push.apple.com/abc', keys, 'https://example.org/', now);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(m).not.toBeNull();
    const [, h, c, s, k] = m!;
    expect(k).toBe(keys.publicKey);
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
    expect(claims).toEqual({ aud: 'https://web.push.apple.com', exp: now / 1000 + 12 * 3600, sub: 'https://example.org/' });
    const pub = createPublicKey({ key: { ...keys.privateJwk, d: undefined }, format: 'jwk' });
    const ok = verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
    expect(ok).toBe(true);
  });
});
