const crypto = require('crypto');

/** Constant-time string comparison (hash first so lengths always match). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function parseBasic(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return null;
  const decoded = Buffer.from(h.slice(6), 'base64').toString();
  const i = decoded.indexOf(':');
  if (i < 0) return null;
  return { user: decoded.slice(0, i), pass: decoded.slice(i + 1) };
}

function isAdmin(req, config) {
  if (!config.adminPassword) return false;
  const c = parseBasic(req);
  return !!c && safeEqual(c.user, config.adminUser) && safeEqual(c.pass, config.adminPassword);
}

function adminAuth(config) {
  return (req, res, next) => {
    if (!config.adminPassword) return res.status(503).send('Admin is disabled. Set ADMIN_PASSWORD in .env');
    if (isAdmin(req, config)) return next();
    res.set('WWW-Authenticate', 'Basic realm="Visitor admin"');
    res.status(401).send('Authentication required');
  };
}

function displayKeyAuth(config) {
  return (req, res, next) => {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (key && safeEqual(key, config.displayKey)) return next();
    res.status(401).send('Missing or wrong display key');
  };
}

/** Photos are private: only the TV (display key) or the admin may fetch them. */
function mediaAuth(config) {
  return (req, res, next) => {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (key && safeEqual(key, config.displayKey)) return next();
    if (isAdmin(req, config)) return next();
    res.status(401).send('Unauthorized');
  };
}

/** CSRF defence for admin writes: browsers cannot add this header cross-site without a CORS preflight. */
function requireFetchHeader(req, res, next) {
  if (req.get('x-requested-with') === 'fetch') return next();
  res.status(403).json({ error: 'Missing X-Requested-With header' });
}

module.exports = { safeEqual, adminAuth, displayKeyAuth, mediaAuth, requireFetchHeader };
