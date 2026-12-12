const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { normalizePhone, cleanName, maskName } = require('../utils/phone');
const { detectType, processImage } = require('../utils/image');
const { Semaphore } = require('../utils/semaphore');
const { safeEqual } = require('../utils/auth');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

module.exports = function visitorRoutes({ config, db, hub }) {
  const router = express.Router();
  const limiter = (max) =>
    rateLimit({ windowMs: 60_000, limit: max, standardHeaders: true, legacyHeaders: false,
      message: { error: 'Too many requests. Please slow down.' } });
  const semaphore = new Semaphore(config.processingConcurrency);
  const uploadsDir = path.join(config.dataDir, 'uploads');

  // ---------------------------------------------------------------- lookup
  // Used by the form to greet returning visitors. Never reveals the full name.
  router.get('/api/lookup', limiter(Math.min(config.rateLimitPerMin, 20)), (req, res) => {
    const phone = normalizePhone(String(req.query.phone || ''), config.defaultCountryCode);
    if (!phone) return res.status(400).json({ error: 'Enter a valid mobile number.' });
    const v = db.prepare('SELECT name FROM visitors WHERE phone = ?').get(phone);
    res.json({ known: !!v, maskedName: v ? maskName(v.name) : null });
  });

  // ---------------------------------------------------------------- start a visit
  router.post('/api/visits', limiter(config.rateLimitPerMin), (req, res) => {
    const { name, phone: rawPhone, consent } = req.body || {};
    if (consent !== true) {
      return res.status(400).json({ error: 'You must agree to the photo display notice to continue.' });
    }
    const phone = normalizePhone(String(rawPhone || ''), config.defaultCountryCode);
    if (!phone) return res.status(400).json({ error: 'Enter a valid mobile number.' });
    const cleaned = cleanName(name);

    const token = crypto.randomBytes(24).toString('hex');
    const start = db.transaction(() => {
      let visitor = db.prepare('SELECT * FROM visitors WHERE phone = ?').get(phone);
      const returning = !!visitor;
      if (!visitor) {
        if (!cleaned) return { error: 'Please enter your name.' };
        const info = db.prepare('INSERT INTO visitors (phone, name) VALUES (?, ?)').run(phone, cleaned);
        visitor = { id: info.lastInsertRowid, name: cleaned };
      }
      db.prepare(`UPDATE visitors SET visit_count = visit_count + 1, last_visit_at = datetime('now') WHERE id = ?`).run(visitor.id);
      const v = db
        .prepare('INSERT INTO visits (visitor_id, token_hash, consent_version, consented_at) VALUES (?, ?, ?, ?)')
        .run(visitor.id, sha256(token), config.consentVersion, new Date().toISOString());
      return { visitId: Number(v.lastInsertRowid), name: visitor.name, returning };
    });

    let result;
    try {
      result = start();
    } catch (e) {
      // Two people submitting the same new number at the same instant: the UNIQUE index rejects one; retry as returning.
      if (String(e.code).startsWith('SQLITE_CONSTRAINT')) result = start();
      else throw e;
    }
    if (result.error) return res.status(400).json({ error: result.error });
    res.status(201).json({
      ...result,
      token,
      limits: { maxFileMb: config.maxFileMb, maxFiles: config.maxFilesPerVisit },
    });
  });

  // ---------------------------------------------------------------- upload one photo
  let inflight = 0;
  function inflightGuard(req, res, next) {
    if (inflight >= config.maxInflightUploads) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: 'Server is busy. Please retry in a few seconds.' });
    }
    inflight++;
    let released = false;
    const release = () => { if (!released) { released = true; inflight--; } };
    res.on('finish', release);
    res.on('close', release);
    next();
  }

  // Authenticate BEFORE buffering the body so unauthenticated clients cannot burn memory.
  function requireVisitToken(req, res, next) {
    const id = Number(req.params.id);
    const token = req.get('x-visit-token') || '';
    if (!Number.isInteger(id) || !token) return res.status(401).json({ error: 'Missing visit token.' });
    const visit = db
      .prepare(`SELECT v.*, vi.name, (strftime('%s','now') - strftime('%s', v.created_at)) AS age_s
                FROM visits v JOIN visitors vi ON vi.id = v.visitor_id WHERE v.id = ?`)
      .get(id);
    if (!visit || !safeEqual(visit.token_hash, sha256(token))) {
      return res.status(403).json({ error: 'Invalid visit token.' });
    }
    if (visit.age_s > config.visitTtlMinutes * 60) {
      return res.status(403).json({ error: 'This visit has expired. Please start again.' });
    }
    req.visit = visit;
    next();
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileBytes, files: 1, fields: 0 },
  }).single('photo');

  router.post(
    '/api/visits/:id/photos',
    limiter(config.rateLimitPerMin * 2),
    inflightGuard,
    requireVisitToken,
    (req, res, next) => upload(req, res, (err) => (err ? next(err) : next())),
    async (req, res, next) => {
      let filePath = null;
      try {
        if (!req.file) return res.status(400).json({ error: 'No file received (field name must be "photo").' });
        const type = detectType(req.file.buffer);
        if (!type) {
          return res.status(415).json({ error: 'Unsupported file. Please upload a JPG, PNG, WEBP, GIF or HEIC photo.' });
        }
        let processed;
        try {
          processed = await semaphore.run(() => processImage(req.file.buffer, type));
        } catch (_) {
          return res.status(422).json({ error: 'This image is corrupted or too large to process.' });
        }

        const filename = `${crypto.randomUUID()}.jpg`;
        filePath = path.join(uploadsDir, filename);
        await fs.promises.writeFile(filePath, processed.buffer, { flag: 'wx' });

        const visit = req.visit;
        const save = db.transaction(() => {
          // Atomic cap: two parallel uploads can never exceed the per-visit limit.
          const upd = db.prepare('UPDATE visits SET photo_count = photo_count + 1 WHERE id = ? AND photo_count < ?')
            .run(visit.id, config.maxFilesPerVisit);
          if (upd.changes === 0) return null;
          const count = db.prepare('SELECT photo_count FROM visits WHERE id = ?').get(visit.id).photo_count;
          const info = db
            .prepare('INSERT INTO photos (visitor_id, visit_id, filename, size_bytes) VALUES (?, ?, ?, ?)')
            .run(visit.visitor_id, visit.id, filename, processed.buffer.length);
          let previous = [];
          if (count === 1 && config.previousPhotosLimit > 0) {
            previous = db
              .prepare('SELECT id, filename FROM photos WHERE visitor_id = ? AND visit_id != ? ORDER BY id DESC LIMIT ?')
              .all(visit.visitor_id, visit.id, config.previousPhotosLimit);
          }
          return { id: Number(info.lastInsertRowid), previous };
        });
        const saved = save();
        if (!saved) {
          fs.rmSync(filePath, { force: true });
          return res.status(409).json({ error: `Limit of ${config.maxFilesPerVisit} photos per visit reached.` });
        }
        filePath = null; // saved: keep the file

        hub.broadcast({
          type: 'photo',
          visitor: { name: visit.name },
          photo: { id: saved.id, url: `/media/${filename}` },
          previous: saved.previous.map((p) => ({ id: p.id, url: `/media/${p.filename}` })),
        });
        res.status(201).json({ id: saved.id, displayed: hub.size > 0, replayingPrevious: saved.previous.length });
      } catch (e) {
        if (filePath) fs.rmSync(filePath, { force: true });
        next(e);
      }
    }
  );

  // Friendly JSON errors (multer size limit etc.)
  router.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `File too large. Maximum is ${config.maxFileMb} MB.` });
      }
      return res.status(400).json({ error: `Upload error: ${err.code}` });
    }
    next(err);
  });

  return router;
};
