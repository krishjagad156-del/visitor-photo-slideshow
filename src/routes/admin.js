const fs = require('fs');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const { adminAuth, requireFetchHeader } = require('../utils/auth');

module.exports = function adminRoutes({ config, db }) {
  const router = express.Router();
  const auth = adminAuth(config);
  const uploadsDir = path.join(config.dataDir, 'uploads');
  const rm = (f) => fs.rmSync(path.join(uploadsDir, f), { force: true });

  router.get('/admin', auth, (req, res) => res.sendFile(path.join(__dirname, '..', '..', 'views', 'admin.html')));

  router.get('/admin/api/visitors', auth, (req, res) => {
    const visitors = db.prepare('SELECT id, name, phone, visit_count, created_at, last_visit_at FROM visitors ORDER BY last_visit_at DESC, id DESC').all();
    const photos = db.prepare('SELECT id, visitor_id, filename, created_at FROM photos ORDER BY id DESC').all();
    const byVisitor = new Map();
    for (const p of photos) {
      if (!byVisitor.has(p.visitor_id)) byVisitor.set(p.visitor_id, []);
      byVisitor.get(p.visitor_id).push({ id: p.id, url: `/media/${p.filename}`, createdAt: p.created_at });
    }
    res.json({
      visitors: visitors.map((v) => ({
        id: v.id, name: v.name, phone: v.phone, visitCount: v.visit_count,
        createdAt: v.created_at, lastVisitAt: v.last_visit_at, photos: byVisitor.get(v.id) || [],
      })),
    });
  });

  router.delete('/admin/api/photos/:id', auth, requireFetchHeader, (req, res) => {
    const row = db.prepare('SELECT filename FROM photos WHERE id = ?').get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Not found' });
    db.prepare('DELETE FROM photos WHERE id = ?').run(Number(req.params.id));
    rm(row.filename);
    res.json({ deleted: true });
  });

  // "Right to be forgotten": removes the visitor, their visits and every photo file.
  router.delete('/admin/api/visitors/:id', auth, requireFetchHeader, (req, res) => {
    const id = Number(req.params.id);
    const files = db.prepare('SELECT filename FROM photos WHERE visitor_id = ?').all(id);
    const info = db.prepare('DELETE FROM visitors WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Not found' });
    files.forEach((f) => rm(f.filename));
    res.json({ deleted: true, photosRemoved: files.length });
  });

  // QR code that visitors scan at the gate (public: it only encodes the public URL).
  router.get('/qr.png', async (req, res) => {
    const png = await QRCode.toBuffer(config.publicUrl, { width: 480, margin: 2 });
    res.type('png').send(png);
  });

  return router;
};
