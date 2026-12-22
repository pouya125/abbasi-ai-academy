const crypto = require('node:crypto');
const prisma = require('./db');

function signature(payload) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(payload).digest('hex');
}
function setSessionCookie(res, userId) {
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const payload = userId + '.' + expiresAt;
  const value = payload + '.' + signature(payload);
  const token = Buffer.from(value).toString('base64url');
  res.cookie('academy_session', token, {
    httpOnly: true, secure: process.env.COOKIE_SECURE !== 'false',
    sameSite: process.env.COOKIE_SAMESITE || 'none', path: '/', maxAge: 12 * 60 * 60 * 1000
  });
  return token;
}
async function requireAuth(req, res, next) {
  try {
    const authorization = req.get('authorization') || '';
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    const raw = bearer || req.cookies.academy_session;
    if (!raw) return res.status(401).json({ error: 'برای ادامه وارد حساب شوید.' });
    const decoded = Buffer.from(raw, 'base64url').toString();
    const parts = decoded.split('.');
    if (parts.length !== 3) return res.status(401).json({ error: 'نشست نامعتبر است.' });
    const [userId, expiresAtText, suppliedSignature] = parts;
    const payload = userId + '.' + expiresAtText;
    const expected = signature(payload);
    const supplied = Buffer.from(suppliedSignature);
    const expectedBuffer = Buffer.from(expected);
    if (supplied.length !== expectedBuffer.length || !crypto.timingSafeEqual(supplied, expectedBuffer)) return res.status(401).json({ error: 'نشست نامعتبر است.' });
    if (!Number.isFinite(Number(expiresAtText)) || Number(expiresAtText) < Date.now()) return res.status(401).json({ error: 'نشست منقضی شده است.' });
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active || user.deletedAt) return res.status(401).json({ error: 'حساب غیرفعال است یا به بایگانی منتقل شده است.' });
    req.user = user;
    next();
  } catch { res.status(401).json({ error: 'احراز هویت انجام نشد.' }); }
}
function requireRole(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'دسترسی مجاز نیست.' });
}
async function audit(actorId, action, target, details) {
  await prisma.auditLog.create({ data: { actorId, action, target, details } });
}
module.exports = { requireAuth, requireRole, setSessionCookie, audit };
