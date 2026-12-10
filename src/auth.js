// Verifies Firebase ID tokens with no extra package: RS256 signature against Google's public certificates (node:crypto).
import crypto from 'node:crypto';

const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export class AuthError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const b64 = (s) => Buffer.from(s, 'base64url');
const parseJson = (s) => {
  try {
    return JSON.parse(b64(s).toString('utf8'));
  } catch {
    throw new AuthError('bad_token');
  }
};

export function createFirebaseVerifier({ projectId, fetchImpl = fetch, now = () => Date.now() }) {
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not set');
  let cache = { certs: {}, expires: 0 };

  async function loadCerts(force) {
    if (!force && now() < cache.expires && Object.keys(cache.certs).length) return cache.certs;
    let res;
    try {
      res = await fetchImpl(CERT_URL, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new AuthError('certs_unavailable');
    }
    if (!res.ok) throw new AuthError('certs_unavailable');
    const certs = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.('cache-control') || '')?.[1]) || 3600;
    cache = { certs, expires: now() + maxAge * 1000 };
    return certs;
  }

  return {
    mode: 'firebase',
    async verify(token) {
      if (typeof token !== 'string' || token.length > 4096) throw new AuthError('bad_token');
      const parts = token.split('.');
      if (parts.length !== 3) throw new AuthError('bad_token');
      const header = parseJson(parts[0]);
      const payload = parseJson(parts[1]);
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AuthError('bad_token');

      let certs = await loadCerts(false);
      if (!certs[header.kid]) certs = await loadCerts(true); // Google rotates keys
      const pem = certs[header.kid];
      if (!pem) throw new AuthError('unknown_key');

      let ok = false;
      try {
        ok = crypto.createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(crypto.createPublicKey(pem), b64(parts[2]));
      } catch {
        ok = false;
      }
      if (!ok) throw new AuthError('bad_signature');

      const t = Math.floor(now() / 1000);
      if (!(payload.exp > t) || payload.iat > t + 60) throw new AuthError('expired');
      if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('wrong_project');
      if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new AuthError('bad_token');
      return { uid: payload.sub, name: typeof payload.name === 'string' ? payload.name.slice(0, 60) : '', email: typeof payload.email === 'string' ? payload.email.slice(0, 120) : '' };
    },
  };
}

/** Local testing only: the token "dev:<name>" logs in as <name>. Never enable it on a public server. */
export function createDevVerifier() {
  return {
    mode: 'dev',
    async verify(token) {
      const m = /^dev:([A-Za-z0-9_-]{1,40})$/.exec(typeof token === 'string' ? token : '');
      if (!m) throw new AuthError('bad_token');
      return { uid: `dev-${m[1]}`, name: m[1] };
    },
  };
}
