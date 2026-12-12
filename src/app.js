const path = require('path');
const express = require('express');
const helmet = require('helmet');
const { openDb } = require('./db');
const { EventHub } = require('./events');
const { displayKeyAuth, mediaAuth } = require('./utils/auth');
const visitorRoutes = require('./routes/visitor');
const adminRoutes = require('./routes/admin');

function createApp(config) {
  const db = openDb(config.dataDir);
  const hub = new EventHub();
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      // Smart TVs on a LAN use plain http: do not force-upgrade sub-resources to https.
      contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': null } },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    })
  );
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/health', (req, res) => res.json({ ok: true, displays: hub.size }));

  // Public, non-sensitive settings so the consent text always matches the real server rules.
  app.get('/api/config', (req, res) =>
    res.json({ retentionDays: config.retentionDays, maxFileMb: config.maxFileMb, maxFiles: config.maxFilesPerVisit })
  );

  // ---- TV / display ------------------------------------------------------
  app.get('/display', displayKeyAuth(config), (req, res) =>
    res.sendFile(path.join(__dirname, '..', 'views', 'display.html'))
  );

  app.get('/events', displayKeyAuth(config), (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(`event: hello\ndata: ${JSON.stringify({ slideSeconds: config.slideSeconds })}\n\n`);
    const unsubscribe = hub.subscribe((evt) => res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`));
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 25_000);
    req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
  });

  // ---- private photo files ----------------------------------------------
  app.get('/media/:filename', mediaAuth(config), (req, res) => {
    if (!/^[a-f0-9-]{36}\.jpg$/.test(req.params.filename)) return res.status(400).end();
    res.set({ 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.sendFile(req.params.filename, { root: path.join(config.dataDir, 'uploads'), dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  app.use(visitorRoutes({ config, db, hub }));
  app.use(adminRoutes({ config, db }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return { app, db, hub };
}

module.exports = { createApp };
