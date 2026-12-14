import { createPublicKey, timingSafeEqual, verify } from 'node:crypto';

const issuer = 'https://token.actions.githubusercontent.com';
const audience = 'https://jacare-db.onrender.com/api/internal/catalog-sync';
const repo = 'damgkss-coder/jacare-db';
const repoId = '1426178930';
const ownerId = '345002704';
const ref = 'refs/heads/main';
const subjects = new Set([
  `repo:${repo}:ref:${ref}`,
  `repo:damgkss-coder@${ownerId}/jacare-db@${repoId}:ref:${ref}`,
]);
const browserAudience = 'https://jacare-db.onrender.com/api/internal/browser-catalog';
const browserEnv = 'jacare-browser-readonly';
const browserSubjects = new Set([
  `repo:${repo}:environment:${browserEnv}`,
  `repo:damgkss-coder@${ownerId}/jacare-db@${repoId}:environment:${browserEnv}`,
]);
const workflow = repo + '/.github/workflows/catalog-sync.yml@' + ref;
const b64 = /^[A-Za-z0-9_-]+$/;

function decode(part) {
  if (!b64.test(part)) throw Error('Malformed token');
  const bytes = Buffer.from(part, 'base64url');
  if (bytes.toString('base64url') !== part) throw Error('Malformed token');
  return bytes;
}

function trustedClaims(claims, now, expectedAudience) {
  return claims.iss === issuer && claims.aud === expectedAudience &&
    claims.repository === repo && claims.repository_id === repoId &&
    claims.repository_owner_id === ownerId && claims.ref === ref &&
    claims.workflow_ref === workflow &&
    (expectedAudience === browserAudience
      ? claims.environment === browserEnv && browserSubjects.has(claims.sub)
      : subjects.has(claims.sub)) &&
    ['schedule', 'workflow_dispatch'].includes(claims.event_name) &&
    [claims.iat, claims.nbf, claims.exp].every(Number.isSafeInteger) &&
    claims.iat >= now - 660 && claims.iat <= now + 30 &&
    claims.nbf <= now + 30 && claims.exp > now &&
    claims.exp > claims.iat && claims.exp - claims.iat <= 660;
}

/** Only the exact main-branch scheduler job can request read-only catalog refresh. */
export function createCatalogSchedulerAuth({ token, githubEnabled = false, fetcher = fetch, clock = Date.now, expectedAudience = audience, returnEvent = false } = {}) {
  const secret = typeof token === 'string' && token.length >= 32 && token.length <= 512 ? Buffer.from(token) : null;
  let keys = new Map(), loadedAt = -Infinity, lastAttempt = -Infinity, keyRequest;
  const refreshKeys = async () => {
    if (keyRequest) return keyRequest;
    if (clock() - lastAttempt < 60_000) return;
    lastAttempt = clock();
    keyRequest = (async () => {
      const response = await fetcher(issuer + '/.well-known/jwks', {
        redirect: 'error', signal: AbortSignal.timeout(4000),
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw Error('Key service unavailable');
      const data = await response.json();
      if (!Array.isArray(data.keys) || data.keys.length > 32) throw Error('Invalid key list');
      const next = new Map();
      for (const key of data.keys) {
        if (key.kty !== 'RSA' || key.alg !== 'RS256' || key.use !== 'sig' ||
            typeof key.kid !== 'string' || !b64.test(key.kid) || next.has(key.kid)) continue;
        const pub = createPublicKey({ key, format: 'jwk' });
        if ((pub.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048) next.set(key.kid, pub);
      }
      if (!next.size) throw Error('No usable signing keys');
      keys = next;
      loadedAt = clock();
    })();
    try { await keyRequest; } finally { keyRequest = undefined; }
  };
  return async authorization => {
    if (typeof authorization !== 'string' || authorization.length > 8192 || !authorization.startsWith('Bearer ')) return false;
    const candidate = authorization.slice(7);
    if (!candidate || /\s/.test(candidate)) return false;
    const bytes = Buffer.from(candidate);
    if (secret && bytes.length === secret.length && timingSafeEqual(bytes, secret)) return returnEvent?'token':true;
    if (!githubEnabled) return false;
    try {
      const parts = candidate.split('.');
      if (parts.length !== 3) return false;
      const [a,b,c] = parts, sig = decode(c);
      const header = JSON.parse(decode(a)), claims = JSON.parse(decode(b));
      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length > 140 ||
          !b64.test(header.kid) || header.crit || !trustedClaims(claims, Math.floor(clock()/1000), expectedAudience)) return false;
      if (clock() - loadedAt >= 900_000 || !keys.has(header.kid)) await refreshKeys();
      const key = keys.get(header.kid);
      const valid=!!key && clock() - loadedAt < 900_000 && verify('RSA-SHA256', Buffer.from(a+'.'+b), key, sig);
      return valid&&returnEvent?claims.event_name:valid;
    } catch { return false; }
  };
}
