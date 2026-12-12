const path = require('path');
const crypto = require('crypto');

const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/** Build the configuration object from environment variables (overrides win; used by tests). */
function loadConfig(env = process.env, overrides = {}) {
  const port = int(env.PORT, 3000);
  const cfg = {
    port,
    publicUrl: env.PUBLIC_URL || `http://localhost:${port}`,
    dataDir: path.resolve(env.DATA_DIR || './data'),
    adminUser: env.ADMIN_USER || 'admin',
    adminPassword: env.ADMIN_PASSWORD || '',
    displayKey: env.DISPLAY_KEY || crypto.randomBytes(12).toString('hex'),
    displayKeyGenerated: !env.DISPLAY_KEY,
    slideSeconds: Math.max(1, int(env.SLIDE_SECONDS, 8)),
    previousPhotosLimit: int(env.PREVIOUS_PHOTOS_LIMIT, 5),
    maxFileMb: Math.max(1, int(env.MAX_FILE_MB, 10)),
    maxFilesPerVisit: Math.max(1, int(env.MAX_FILES_PER_VISIT, 10)),
    maxInflightUploads: Math.max(1, int(env.MAX_INFLIGHT_UPLOADS, 20)),
    processingConcurrency: Math.max(1, int(env.PROCESSING_CONCURRENCY, 2)),
    visitTtlMinutes: Math.max(1, int(env.VISIT_TTL_MINUTES, 30)),
    defaultCountryCode: String(env.DEFAULT_COUNTRY_CODE || '91'),
    retentionDays: int(env.RETENTION_DAYS, 30),
    rateLimitPerMin: Math.max(1, int(env.RATE_LIMIT_PER_MIN, 60)),
    trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) || env.TRUST_PROXY : false,
    consentVersion: 'v1',
    ...overrides,
  };
  cfg.maxFileBytes = cfg.maxFileMb * 1024 * 1024;
  return cfg;
}

module.exports = { loadConfig };
