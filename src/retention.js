const fs = require('fs');
const path = require('path');

/** Delete photos (rows + files) older than retentionDays. Returns how many were removed. */
function purgeExpired(db, config) {
  if (!config.retentionDays) return 0;
  const rows = db
    .prepare(`SELECT id, filename FROM photos WHERE created_at < datetime('now', ?)`)
    .all(`-${config.retentionDays} days`);
  const del = db.prepare('DELETE FROM photos WHERE id = ?');
  for (const r of rows) {
    del.run(r.id);
    fs.rmSync(path.join(config.dataDir, 'uploads', r.filename), { force: true });
  }
  return rows.length;
}

module.exports = { purgeExpired };
