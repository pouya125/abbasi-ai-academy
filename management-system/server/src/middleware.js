const crypto = require('node:crypto');
const prisma = require('./db');

function sessionToken() {
  return crypto.randomBytes(32).toString('hex');
}
function sign(value) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('hex');
}
function setSessionCookie(res, userId) {
  const token = sessionToken();
  const signed = token + '.' + sign(token + ':' + userId);
  res.cookie('academy_session', Buffer.from(userId + ':' + signed).toString('base64url'), {
    httpOnly: true, secure: process.env.COOKIE_SECURE !== 'false',
    sameSite: 'lax', path: '/', maxAge: 1000 * 60 * 60 * 12
  });
}
async function requireAuth(req, res, next) {
  try {
    const raw = req.cookies.academy_session;
    if (!raw) return res.status(401).json({ error: 'برای ادامه وارد حساب شوید.' });
    const decoded = Buffer.from(raw, 'base64url').toString();
    const [userId, token, signature] = decoded.split(':');
    if (!userId || !token || !signature) return res.status(401).json({ error: 'نشست نامعتبر است.' });
    const expected = sign(token + ':' + userId);
    if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return res.status(401).json({ error: 'نشست نامعتبر است.' });
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active) return res.status(401).json({ error: 'حساب غیرفعال است.' });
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
