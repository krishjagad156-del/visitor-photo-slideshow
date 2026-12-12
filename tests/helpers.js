const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

function makeApp(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-test-'));
  const config = loadConfig({}, {
    dataDir, adminPassword: 'secret', displayKey: 'dk-test', rateLimitPerMin: 1000,
    slideSeconds: 2, ...overrides,
  });
  const ctx = createApp(config);
  ctx.config = config;
  ctx.events = [];
  ctx.hub.subscribe((e) => ctx.events.push(e));
  ctx.cleanup = () => { ctx.db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); };
  return ctx;
}

async function jpeg(color = '#ff0000', size = 200) {
  return sharp({ create: { width: size, height: size, channels: 3, background: color } }).jpeg().toBuffer();
}

const adminAuth = 'Basic ' + Buffer.from('admin:secret').toString('base64');

module.exports = { makeApp, jpeg, adminAuth };
