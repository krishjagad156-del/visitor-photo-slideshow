const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, cleanName, maskName } = require('../src/utils/phone');
const { detectType } = require('../src/utils/image');
const { Semaphore } = require('../src/utils/semaphore');
const { jpeg } = require('./helpers');

test('normalizePhone: different formats map to one identity', () => {
  const expected = '+919876543210';
  for (const raw of ['9876543210', '98765 43210', '+91 98765-43210', '09876543210', '0091 98765 43210', '(98765) 43210']) {
    assert.equal(normalizePhone(raw, '91'), expected, raw);
  }
});

test('normalizePhone: rejects garbage', () => {
  for (const raw of ['', 'abc', '123', '+', '98765x43210', '1'.repeat(16), null, undefined, 42]) {
    assert.equal(normalizePhone(raw, '91'), null, String(raw));
  }
});

test('cleanName strips control chars and angle brackets, caps length', () => {
  assert.equal(cleanName('  Krish   <b>Patel</b>\n'), 'Krish bPatel/b');
  assert.equal(cleanName('x'.repeat(100)).length, 60);
  assert.equal(cleanName(123), '');
});

test('maskName hides all but the first letter', () => {
  assert.equal(maskName('Krish'), 'K****');
  assert.equal(maskName(''), '');
});

test('detectType identifies real formats and rejects fakes', async () => {
  assert.equal(detectType(await jpeg()), 'jpeg');
  assert.equal(detectType(Buffer.from('this is plain text, not an image at all')), null);
  assert.equal(detectType(Buffer.from('<?php echo 1; ?> padding padding')), null);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(16)]);
  assert.equal(detectType(heic), 'heic');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);
  assert.equal(detectType(webp), 'webp');
});

test('Semaphore never runs more than max tasks at once', async () => {
  const s = new Semaphore(2);
  let active = 0, peak = 0;
  await Promise.all(Array.from({ length: 8 }, () => s.run(async () => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 10));
    active--;
  })));
  assert.equal(peak, 2);
});
