require('dotenv').config();
const os = require('os');
const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { purgeExpired } = require('./retention');

const config = loadConfig();
const { app, db } = createApp(config);

const server = app.listen(config.port, '0.0.0.0', () => {
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  const host = lan ? lan.address : 'localhost';
  console.log('\nVisitor Photo Slideshow is running\n');
  console.log(`  Visitor form : http://${host}:${config.port}/`);
  console.log(`  TV display   : http://${host}:${config.port}/display?key=${config.displayKey}`);
  console.log(`  Admin        : http://${host}:${config.port}/admin  ${config.adminPassword ? '' : '(DISABLED - set ADMIN_PASSWORD)'}`);
  if (config.displayKeyGenerated) console.log('\n  NOTE: DISPLAY_KEY not set - a random key was generated for this run only.');
  console.log('');
});

// Retention: purge old photos at start and then every hour.
const runPurge = () => {
  try {
    const n = purgeExpired(db, config);
    if (n) console.log(`[retention] removed ${n} expired photo(s)`);
  } catch (e) { console.error('[retention] failed', e); }
};
runPurge();
const timer = setInterval(runPurge, 60 * 60 * 1000);
timer.unref();

const shutdown = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
