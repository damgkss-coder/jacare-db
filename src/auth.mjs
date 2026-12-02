import { createHmac, scryptSync, timingSafeEqual, randomBytes } from 'node:crypto';
import { ADMIN_ID, adminUser, verifyPassword, dummyVerify } from './users.mjs';
// Autenticación con usuario madre (variables de entorno) y vendedores guardados en la base.
export function createAuth({ password, secret, secure, adminUser: adminName = 'admin', adminDisplay = 'Administrador', trustProxy = false, findUser }) {
  if (!password || password.length < 16 || !secret || secret.length < 32) throw Error('Configura ADMIN_PASSWORD (16+ caracteres) y SESSION_SECRET (32+).');
  const SALT = 'jacare-admin-v4', hash = scryptSync(password, SALT, 32), attempts = new Map();
  const admin = adminUser({ adminUser: adminName, adminName: adminDisplay });
  const sign = s => createHmac('sha256', secret).update(s).digest('base64url');
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const cookie = (token, maxAge) => `jacare_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  // Detrás del proxy de Render la IP real es la última del encabezado X-Forwarded-For (la añade el proxy).
  const clientIp = req => {
    if (trustProxy) { const f = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean); if (f.length) return f.at(-1); }
    return req.socket.remoteAddress || 'desconocida';
  };
  function parse(req) {
    try {
      const token = (req.headers.cookie || '').split('; ').find(c => c.startsWith('jacare_session='))?.slice(15);
      if (!token) return null;
      const [p, s] = token.split('.');
      if (!s || !same(sign(p), s)) return null;
      const data = JSON.parse(Buffer.from(p, 'base64url'));
      return data.exp > Date.now() && typeof data.uid === 'string' ? data : null;
    } catch { return null; }
  }
  return {
    clientIp,
    async login(username, value, ip) {
      const now = Date.now();
      for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
      if (attempts.size > 1000) throw Error('Demasiados intentos. Inténtalo más tarde.');
      const a = attempts.get(ip) || { count: 0, until: now + 900000 };
      if (a.count >= 10) throw Error('Espera 15 minutos antes de volver a intentar.');
      a.count++; attempts.set(ip, a);
      const name = String(username ?? '').trim().toLowerCase() || admin.username.toLowerCase();
      let user = null;
      if (typeof value === 'string' && value.length <= 256 && name.length <= 60) {
        if (name === admin.username.toLowerCase()) {
          if (timingSafeEqual(scryptSync(value, SALT, 32), hash)) user = admin;
        } else {
          const found = await findUser(name);
          if (found && found.active !== false && verifyPassword(value, found.passwordHash)) user = found;
          else if (!found) dummyVerify(value);
        }
      }
      if (!user) throw Error('Usuario o contraseña incorrectos.');
      attempts.delete(ip);
      const payload = Buffer.from(JSON.stringify({ uid: user.id, exp: now + 8 * 3600000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
      return { cookie: cookie(payload + '.' + sign(payload), 8 * 3600), user };
    },
    // Devuelve el identificador de sesión firmado; el servidor comprueba después que el usuario siga activo.
    session(req) { const d = parse(req); return d ? d.uid : null; },
    admin,
    isAdminId: id => id === ADMIN_ID,
    logout() { return cookie('', 0); }
  };
}
