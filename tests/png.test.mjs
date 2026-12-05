import assert from 'node:assert/strict';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { test } from 'node:test';
import { inspectImage } from '../dist/image-format.js';
import { capacity, embed, extract } from '../dist/lsb.js';
import { seal, unseal } from '../dist/format.js';

// Independent, minimal RGBA PNG fixture codec. Production uses the browser's Canvas codec.
function chunk(name, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(name, 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(data, crc32(header.subarray(4))));
  return Buffer.concat([header, data, crc]);
}

function rgbaPng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const rowSize = width * 4;
  const rows = Buffer.alloc((rowSize + 1) * height);
  for (let row = 0; row < height; row++) {
    rows.set(rgba.subarray(row * rowSize, (row + 1) * rowSize), row * (rowSize + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND'),
  ]);
}

function decodeFixture(png) {
  const { width, height } = inspectImage(png, true);
  const length = png.readUInt32BE(33);
  assert.equal(png.subarray(37, 41).toString('ascii'), 'IDAT');
  const rows = inflateSync(png.subarray(41, 41 + length));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = row * (width * 4 + 1);
    assert.equal(rows[start], 0);
    rgba.set(rows.subarray(start + 1, start + 1 + width * 4), row * width * 4);
  }
  return rgba;
}

test('v1 message survives real lossless PNG bytes and an independent decode', async () => {
  const input = new Uint8ClampedArray(80 * 32 * 4).fill(255);
  const pass = 'été bis lierre lumière';
  const text = 'Salut 🌿\n日本語 et café';
  const packet = await seal(text, pass, capacity(input));
  const undo = embed(input, packet);
  const png = rgbaPng(80, 32, input);
  undo();
  assert.ok(input.every((byte) => byte === 255));
  const decoded = decodeFixture(png);
  assert.equal(await unseal(extract(decoded), pass), text);
});

test('animated PNG is rejected even with a valid control-chunk CRC', () => {
  const still = rgbaPng(2, 2, new Uint8ClampedArray(16).fill(255));
  const animated = Buffer.concat([still.subarray(0, 33), chunk('acTL', Buffer.from('0000000200000000', 'hex')), still.subarray(33)]);
  assert.throws(() => inspectImage(animated), { code: 'animated' });
});
