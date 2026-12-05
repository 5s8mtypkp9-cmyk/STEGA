import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, pbkdf2Sync, createDecipheriv } from 'node:crypto';
import { test } from 'node:test';
import { HEADER_BYTES, TAG_BYTES, MAX_MESSAGE_BYTES, seal, unseal, utf8Length, packetLength } from '../dist/format.js';
import { capacity, embed, extract } from '../dist/lsb.js';
import { MAX_FILE_BYTES, inspectImage } from '../dist/image-format.js';

const passphrase = 'Galet glacier luge mirage tendresse';
const rejectsCode = (promise, code) => assert.rejects(promise, { name: 'StegaError', code });
const throwsCode = (cb, code) => assert.throws(cb, { name: 'StegaError', code });

function opaque(count) {
  return new Uint8ClampedArray(count * 4).fill(255);
}

test('UTF-8 preserves accents, emoji, combining characters, a leading BOM and NUL', async () => {
  const text = '\uFEFFCrème brûlée. 雪\n👩🏽‍🚀 e\u0301 \0';
  assert.equal(utf8Length(text), Buffer.byteLength(text));
  const packet = await seal(text, passphrase, 1024);
  assert.equal(packetLength(packet.subarray(0, HEADER_BYTES)), packet.length);
  assert.equal(packet.length, HEADER_BYTES + utf8Length(text) + TAG_BYTES);
  assert.equal(await unseal(packet, passphrase), text);
});

test('an independent Node crypto API reads the v1 envelope', async () => {
  const text = 'X';
  const packet = Buffer.from(await seal(text, passphrase, 1));
  assert.equal(packet.subarray(0, 6).toString('hex'), '535445474111');
  const header = packet.subarray(0, 38);
  const key = pbkdf2Sync(passphrase, header.subarray(10, 26), 600_000, 32, 'sha256');
  const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(26, 38));
  cipher.setAAD(header);
  cipher.setAuthTag(packet.subarray(-16));
  assert.equal(Buffer.concat([cipher.update(packet.subarray(38, -16)), cipher.final()]).toString(), text);
});

test('v1 salt and nonce freshness for repeated encryption', async () => {
  const [first, second] = await Promise.all([seal('a', passphrase, 1), seal('a', passphrase, 1)]);
  assert.notDeepEqual(first.slice(10, 26), second.slice(10, 26));
  assert.notDeepEqual(first.slice(26, 38), second.slice(26, 38));
  assert.notDeepEqual(first.slice(38), second.slice(38));
});

test('maximum capacity round-trip and one extra byte refused', async () => {
  const text = '🍃'.repeat(MAX_MESSAGE_BYTES / 4);
  const pixels = opaque(Math.ceil((MAX_MESSAGE_BYTES + HEADER_BYTES + TAG_BYTES) * 8 / 3));
  assert.equal(capacity(pixels), MAX_MESSAGE_BYTES);
  const packet = await seal(text, passphrase, capacity(pixels));
  embed(pixels, packet);
  assert.equal(await unseal(extract(pixels), passphrase), text);
  await rejectsCode(seal(text + 'x', passphrase, MAX_MESSAGE_BYTES + 1), 'overCapacity');
});

test('wrong password or tampered ciphertext, tag, salt or nonce fails authentication', async () => {
  const packet = await seal('Auth check', passphrase, 100);
  await rejectsCode(unseal(packet, 'different password'), 'authentication');
  await Promise.all([10, 26, 38, packet.length - 1].map(async (index) => {
    const altered = packet.slice();
    altered[index] ^= 1;
    await rejectsCode(unseal(altered, passphrase), 'authentication');
  }));
});

test('empty, too large and invalid password inputs are rejected', async () => {
  await rejectsCode(seal('', passphrase, 1), 'emptyMessage');
  await rejectsCode(seal('🙂', passphrase, 3), 'overCapacity');
  await rejectsCode(seal('x', '', 1), 'passwordRequired');
  await rejectsCode(seal('x', 'courte', 1), 'passwordShort');
  await rejectsCode(seal('x', 'a'.repeat(257), 1), 'passwordLong');
});

test('each eligible color changes by at most one; transparency and undo are exact', async () => {
  const packet = await seal('Pixel', passphrase, 64);
  const pixels = opaque(320);
  for (let i = 0; i < 320; i++) {
    pixels.set([i % 128, 186, 101, i % 4 === 0 ? 121 : 255], i * 4);
  }
  const original = pixels.slice();
  assert.equal(capacity(pixels), Math.floor(240 * 3 / 8) - HEADER_BYTES - TAG_BYTES);
  const restore = embed(pixels, packet);
  assert.deepEqual(extract(pixels), packet);
  assert.notDeepEqual(pixels, original);
  for (let i = 0; i < original.length; i++) {
    const index = i - i % 4;
    if (i % 4 === 3 || original[index + 3] !== 255) assert.equal(pixels[i], original[i]);
    else assert.ok(Math.abs(original[i] - pixels[i]) <= 1);
  }
  restore();
  assert.deepEqual(pixels, original);
});

test('small, transparent and ordinary images have no message and reject writes', async () => {
  const packet = await seal('x', passphrase, 1);
  for (const pixels of [opaque(12), opaque(300), new Uint8ClampedArray(5000)]) {
    throwsCode(() => extract(pixels), 'noMessage');
  }
  const tiny = opaque(12);
  const original = tiny.slice();
  assert.equal(capacity(tiny), 0);
  throwsCode(() => embed(tiny, packet), 'overCapacity');
  assert.deepEqual(tiny, original);
});

test('truncated data, unsupported format and malformed lengths are bounded', async () => {
  const packet = await seal('x', passphrase, 1);
  const pixels = opaque(200);
  embed(pixels, packet);
  throwsCode(() => extract(pixels.subarray(0, 130 * 4)), 'invalidData');
  for (const value of [0, TAG_BYTES, 0xffffffff, MAX_MESSAGE_BYTES + TAG_BYTES + 1]) {
    const copy = packet.slice();
    new DataView(copy.buffer).setUint32(6, value);
    embed(pixels, copy);
    throwsCode(() => extract(pixels), 'invalidData');
  }
  const copy = packet.slice();
  copy[5] = 0x21;
  embed(pixels, copy);
  throwsCode(() => extract(pixels), 'version');
  await rejectsCode(unseal(packet.subarray(0, -1), passphrase), 'invalidData');
});

test('PNG signature, dimensions, truncation, CRC and trailing data', async () => {
  const image = await readFile(new URL('../public/assets/icon-192.png', import.meta.url));
  assert.deepEqual(inspectImage(image, true), { width: 192, height: 192, mime: 'image/png' });
  throwsCode(() => inspectImage(image.subarray(0, -1)), 'corruptImage');
  throwsCode(() => inspectImage(Buffer.concat([image, Buffer.alloc(1)])), 'corruptImage');
  const crcMismatch = Buffer.from(image);
  crcMismatch[42] ^= 64;
  throwsCode(() => inspectImage(crcMismatch), 'corruptImage');
  const excessive = Buffer.from(image);
  excessive.writeUInt32BE(1_000_000, 16);
  throwsCode(() => inspectImage(excessive), 'dimensions');
  throwsCode(() => inspectImage(new Uint8Array(MAX_FILE_BYTES + 1)), 'fileLarge');
  throwsCode(() => inspectImage(new Uint8Array()), 'corruptImage');
  throwsCode(() => inspectImage(Uint8Array.of(255, 216, 255, 0)), 'corruptImage');
  throwsCode(() => inspectImage(Buffer.from('<svg/>')), 'unsupported');
  throwsCode(() => inspectImage(Buffer.from('<svg/>'), true), 'pngOnly');
});

test('extended WebP reads the 24-bit canvas dimensions after the reserved bytes', async () => {
  const fixture = await readFile(new URL('./fixtures/extended.webp', import.meta.url));
  assert.equal(fixture.subarray(12, 16).toString(), 'VP8X');
  assert.deepEqual(inspectImage(fixture), { width: 160, height: 120, mime: 'image/webp' });
  const damaged = Buffer.from(fixture);
  damaged[24] ^= 1;
  throwsCode(() => inspectImage(damaged), 'corruptImage');
  damaged.writeUIntLE(5000 - 1, 24, 3);
  throwsCode(() => inspectImage(damaged), 'dimensions');
});

test('deployable shell has valid paths, icons and pinned precache integrity', async () => {
  const web = new URL('../dist/', import.meta.url);
  const worker = await readFile(new URL('sw.js', web), 'utf8');
  const html = await readFile(new URL('index.html', web), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', web), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.id, './');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(?:href|src)="(?:https?:)?\//);
  const files = JSON.parse(worker.match(/^const assets = (.+);$/m)[1]);
  assert.ok(files['index.html'] && files['style.css'] && files['app.js']);
  assert.ok(!files['sw.js']);
  for (const [file, expected] of Object.entries(files)) {
    const bytes = await readFile(new URL(file, web));
    assert.equal(expected, 'sha384-' + createHash('sha384').update(bytes).digest('base64'), file);
  }
  for (const { src, sizes, purpose } of manifest.icons) {
    const pixels = Number(sizes.split('x')[0]);
    const bytes = await readFile(new URL(src, web));
    assert.deepEqual(inspectImage(bytes), { width: pixels, height: pixels, mime: 'image/png' });
    assert.match(purpose, /^(any|maskable)$/);
  }
});
