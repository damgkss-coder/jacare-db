import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
// Usuarios secundarios (vendedores). El usuario madre se define por variables de entorno y no vive en la base.
export const ADMIN_ID = 'admin';
export const ROLES = ['admin', 'seller'];
const USERNAME = /^[a-z0-9._-]{3,30}$/;
export function normalizeUsername(value) {
  const u = String(value ?? '').trim().toLowerCase();
  if (!USERNAME.test(u)) throw Error('El usuario debe tener de 3 a 30 caracteres: letras, números, punto, guion o guion bajo.');
  return u;
}
export function checkPassword(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 256) throw Error('La contraseña debe tener entre 10 y 256 caracteres.');
  return value;
}
export function hashPassword(password) {
  const salt = randomBytes(16);
  return 'scrypt$' + salt.toString('base64') + '$' + scryptSync(password, salt, 32).toString('base64');
}
export function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  const expected = Buffer.from(hash || '', 'base64');
  if (kind !== 'scrypt' || !salt || expected.length !== 32) return false;
  return timingSafeEqual(scryptSync(String(password), Buffer.from(salt, 'base64'), 32), expected);
}
// Coste de una verificación aunque el usuario no exista: evita distinguir usuarios por tiempo de respuesta.
const DUMMY = hashPassword('usuario-inexistente-jacare');
export const dummyVerify = password => { verifyPassword(password, DUMMY); return false; };
export function publicUser(u) {
  const { passwordHash, ...safe } = u;
  return safe;
}
export function adminUser(config) {
  return { id: ADMIN_ID, username: config.adminUser || 'admin', name: config.adminName || 'Administrador', role: 'admin', active: true };
}
