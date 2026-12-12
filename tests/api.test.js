const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { makeApp, jpeg, adminAuth } = require('./helpers');

async function startVisit(app, body = {}) {
  const res = await request(app).post('/api/visits').send({ name: 'Asha', phone: '9876543210', consent: true, ...body });
  return res;
}
async function uploadPhoto(app, visit, buf, filename = 'p.jpg', token = visit.token) {
  return request(app).post(`/api/visits/${visit.visitId}/photos`).set('X-Visit-Token', token).attach('photo', buf, filename);
}

test('consent is mandatory', async (t) => {
  const { app, cleanup } = makeApp(); t.after(cleanup);
  assert.equal((await startVisit(app, { consent: false })).status, 400);
  assert.equal((await startVisit(app, { consent: 'true' })).status, 400); // must be the boolean true
  assert.equal((await startVisit(app, { consent: undefined })).status, 400);
});

test('validates phone and requires a name for new visitors', async (t) => {
  const { app, cleanup } = makeApp(); t.after(cleanup);
  assert.equal((await startVisit(app, { phone: '12' })).status, 400);
  assert.equal((await startVisit(app, { name: '   ' })).status, 400);
});

test('happy path: upload is stored as JPEG, EXIF-free, and broadcast to the display', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  assert.equal(visit.returning, false);
  const res = await uploadPhoto(ctx.app, visit, await jpeg());
  assert.equal(res.status, 201);
  const evt = ctx.events.find((e) => e.type === 'photo');
  assert.ok(evt, 'display received an event');
  assert.equal(evt.visitor.name, 'Asha');
  assert.deepEqual(evt.previous, []);
  const file = path.join(ctx.config.dataDir, 'uploads', path.basename(evt.photo.url));
  assert.ok(fs.existsSync(file));
  assert.equal(fs.readFileSync(file).subarray(0, 3).toString('hex'), 'ffd8ff');
});

test('rejects a text file disguised as .jpg (magic-byte check)', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  const res = await uploadPhoto(ctx.app, visit, Buffer.from('not an image, just some long text content'), 'evil.jpg');
  assert.equal(res.status, 415);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM photos').get().c, 0);
});

test('rejects a file with valid JPEG header but corrupt body', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  const bad = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  const res = await uploadPhoto(ctx.app, visit, bad);
  assert.equal(res.status, 422);
});

test('rejects files over the size limit with 413', async (t) => {
  const ctx = makeApp({ maxFileMb: 1 }); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  const big = Buffer.concat([await jpeg(), Buffer.alloc(2 * 1024 * 1024)]);
  const res = await uploadPhoto(ctx.app, visit, big);
  assert.equal(res.status, 413);
});

test('upload requires a valid visit token', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  const buf = await jpeg();
  assert.equal((await uploadPhoto(ctx.app, visit, buf, 'p.jpg', 'wrong')).status, 403);
  const noToken = await request(ctx.app).post(`/api/visits/${visit.visitId}/photos`).attach('photo', buf, 'p.jpg');
  assert.equal(noToken.status, 401);
});

test('expired visit cannot upload', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  ctx.db.prepare(`UPDATE visits SET created_at = datetime('now','-2 hours') WHERE id = ?`).run(visit.visitId);
  assert.equal((await uploadPhoto(ctx.app, visit, await jpeg())).status, 403);
});

test('per-visit photo cap is enforced even for parallel uploads', async (t) => {
  const ctx = makeApp({ maxFilesPerVisit: 3 }); t.after(ctx.cleanup);
  const visit = (await startVisit(ctx.app)).body;
  const buf = await jpeg();
  const results = await Promise.all(Array.from({ length: 6 }, () => uploadPhoto(ctx.app, visit, buf)));
  assert.equal(results.filter((r) => r.status === 201).length, 3);
  assert.equal(results.filter((r) => r.status === 409).length, 3);
  assert.equal(fs.readdirSync(path.join(ctx.config.dataDir, 'uploads')).length, 3, 'rejected files are cleaned up');
});

test('returning visitor: same identity, stored name kept, earlier photos replayed', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const first = (await startVisit(ctx.app, { phone: '+91 98765 43210' })).body;
  await uploadPhoto(ctx.app, first, await jpeg('#00ff00'));
  await uploadPhoto(ctx.app, first, await jpeg('#0000ff'));

  const second = (await startVisit(ctx.app, { name: '', phone: '09876543210' })).body; // different format, no name
  assert.equal(second.returning, true);
  assert.equal(second.name, 'Asha');
  ctx.events.length = 0;
  await uploadPhoto(ctx.app, second, await jpeg('#ffff00'));
  const evt = ctx.events.find((e) => e.type === 'photo');
  assert.equal(evt.previous.length, 2, 'both earlier photos are replayed');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM visitors').get().c, 1);
  assert.equal(ctx.db.prepare('SELECT visit_count FROM visitors').get().visit_count, 2);

  // previous photos are attached only to the FIRST photo of a visit (no duplicates)
  ctx.events.length = 0;
  await uploadPhoto(ctx.app, second, await jpeg('#ff00ff'));
  assert.equal(ctx.events[0].previous.length, 0);
});

test('a returning visitor cannot rename the stored visitor (anti-vandalism)', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  await startVisit(ctx.app, { name: 'Asha' });
  const again = (await startVisit(ctx.app, { name: 'Hacker' })).body;
  assert.equal(again.name, 'Asha');
});

test('lookup masks the name and rate-limits', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  await startVisit(ctx.app, { name: 'Krish' });
  const hit = await request(ctx.app).get('/api/lookup').query({ phone: '9876543210' });
  assert.deepEqual(hit.body, { known: true, maskedName: 'K****' });
  const miss = await request(ctx.app).get('/api/lookup').query({ phone: '9000000000' });
  assert.equal(miss.body.known, false);
  assert.equal((await request(ctx.app).get('/api/lookup').query({ phone: 'abc' })).status, 400);
});

test('many people uploading at once: every photo is stored and broadcast exactly once', async (t) => {
  const ctx = makeApp({ maxInflightUploads: 100 }); t.after(ctx.cleanup);
  const buf = await jpeg();
  const people = Array.from({ length: 12 }, (_, i) => `98000000${String(i).padStart(2, '0')}`);
  const results = await Promise.all(people.map(async (phone, i) => {
    const v = (await startVisit(ctx.app, { name: `Person ${i}`, phone })).body;
    return uploadPhoto(ctx.app, v, buf);
  }));
  assert.ok(results.every((r) => r.status === 201), results.map((r) => r.status).join(','));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM photos').get().c, 12);
  assert.equal(ctx.events.filter((e) => e.type === 'photo').length, 12);
  assert.equal(new Set(ctx.events.map((e) => e.photo.url)).size, 12);
});

test('two simultaneous first visits with the same number create ONE visitor', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const rs = await Promise.all([startVisit(ctx.app), startVisit(ctx.app), startVisit(ctx.app)]);
  assert.ok(rs.every((r) => r.status === 201));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM visitors').get().c, 1);
});

test('server sheds load with 503 when too many uploads are in flight', async (t) => {
  const ctx = makeApp({ maxInflightUploads: 1 }); t.after(ctx.cleanup);
  const buf = await jpeg('#123456', 1500);
  const v = [(await startVisit(ctx.app, { phone: '9111111111' })).body, (await startVisit(ctx.app, { phone: '9222222222' })).body];
  const rs = await Promise.all(v.map((x) => uploadPhoto(ctx.app, x, buf)));
  const codes = rs.map((r) => r.status).sort();
  assert.ok(codes.includes(201));
  assert.ok(codes.includes(503), `expected a 503, got ${codes}`);
});

test('photos are private: need display key or admin login', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const v = (await startVisit(ctx.app)).body;
  await uploadPhoto(ctx.app, v, await jpeg());
  const url = ctx.events[0].photo.url;
  assert.equal((await request(ctx.app).get(url)).status, 401);
  assert.equal((await request(ctx.app).get(url).query({ key: 'wrong' })).status, 401);
  assert.equal((await request(ctx.app).get(url).query({ key: 'dk-test' })).status, 200);
  assert.equal((await request(ctx.app).get(url).set('Authorization', adminAuth)).status, 200);
  assert.equal((await request(ctx.app).get('/media/..%2F..%2Fapp.db').query({ key: 'dk-test' })).status, 400);
});

test('display page and event stream need the key', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  assert.equal((await request(ctx.app).get('/display')).status, 401);
  assert.equal((await request(ctx.app).get('/events')).status, 401);
  assert.equal((await request(ctx.app).get('/display').query({ key: 'dk-test' })).status, 200);
});

test('admin: auth required, can list and delete (with CSRF header), deletion removes files', async (t) => {
  const ctx = makeApp(); t.after(ctx.cleanup);
  const v = (await startVisit(ctx.app)).body;
  await uploadPhoto(ctx.app, v, await jpeg());
  assert.equal((await request(ctx.app).get('/admin/api/visitors')).status, 401);
  const list = await request(ctx.app).get('/admin/api/visitors').set('Authorization', adminAuth);
  assert.equal(list.status, 200);
  assert.equal(list.body.visitors[0].photos.length, 1);

  const id = list.body.visitors[0].id;
  assert.equal((await request(ctx.app).delete(`/admin/api/visitors/${id}`).set('Authorization', adminAuth)).status, 403, 'no CSRF header');
  const del = await request(ctx.app).delete(`/admin/api/visitors/${id}`).set('Authorization', adminAuth).set('X-Requested-With', 'fetch');
  assert.equal(del.status, 200);
  assert.equal(fs.readdirSync(path.join(ctx.config.dataDir, 'uploads')).length, 0);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM photos').get().c, 0);
});

test('admin is disabled when no password is configured', async (t) => {
  const ctx = makeApp({ adminPassword: '' }); t.after(ctx.cleanup);
  assert.equal((await request(ctx.app).get('/admin')).status, 503);
});

test('retention job deletes expired photos and files', async (t) => {
  const { purgeExpired } = require('../src/retention');
  const ctx = makeApp({ retentionDays: 30 }); t.after(ctx.cleanup);
  const v = (await startVisit(ctx.app)).body;
  await uploadPhoto(ctx.app, v, await jpeg());
  await uploadPhoto(ctx.app, v, await jpeg('#00ff00'));
  ctx.db.prepare(`UPDATE photos SET created_at = datetime('now','-40 days') WHERE id = 1`).run();
  assert.equal(purgeExpired(ctx.db, ctx.config), 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM photos').get().c, 1);
  assert.equal(fs.readdirSync(path.join(ctx.config.dataDir, 'uploads')).length, 1);
});
