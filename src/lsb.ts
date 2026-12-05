import { StegaError } from './errors.js';
import { HEADER_BYTES, MAGIC_BYTES, MAX_MESSAGE_BYTES, TAG_BYTES, hasMagic, packetLength } from './format.js';

type Pixels = Uint8ClampedArray;

export function capacity(pixels: Pixels): number {
  let opaque = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] === 255) opaque++;
  }
  return Math.max(0, Math.min(MAX_MESSAGE_BYTES, Math.floor(opaque * 3 / 8) - HEADER_BYTES - TAG_BYTES));
}

export function embed(pixels: Pixels, packet: Uint8Array): () => void {
  // Reject before changing any pixels when called with an oversized packet.
  if (packet.length <= HEADER_BYTES + TAG_BYTES || packet.length > capacity(pixels) + HEADER_BYTES + TAG_BYTES) {
    throw new StegaError('overCapacity');
  }
  const originalBits = new Uint8Array(packet.length);
  writeBits(pixels, packet, originalBits);
  return () => writeBits(pixels, originalBits);
}

function writeBits(pixels: Pixels, data: Uint8Array, previous?: Uint8Array): void {
  let bit = 0;
  for (let i = 0; i < pixels.length && bit < data.length * 8; i += 4) {
    if (pixels[i + 3] !== 255) continue;
    for (let channel = 0; channel < 3 && bit < data.length * 8; channel++, bit++) {
      const shift = 7 - (bit & 7);
      const value = (data[bit >>> 3] >>> shift) & 1;
      if (previous) previous[bit >>> 3] |= (pixels[i + channel] & 1) << shift;
      pixels[i + channel] = (pixels[i + channel] & 254) | value;
    }
  }
}

export function extract(pixels: Pixels): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(HEADER_BYTES);
  let packet: Uint8Array<ArrayBuffer> = header;
  let bit = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] !== 255) continue;
    for (let channel = 0; channel < 3; channel++) {
      packet[bit >>> 3] |= (pixels[i + channel] & 1) << (7 - (bit & 7));
      bit++;
      if (bit === MAGIC_BYTES * 8 && !hasMagic(header)) {
        throw new StegaError('noMessage');
      }
      if (bit !== packet.length * 8) continue;
      if (packet !== header) return packet;
      const length = packetLength(header);
      if (length * 8 - bit > (pixels.length - i - 4) / 4 * 3 + 2 - channel) {
        throw new StegaError('invalidData');
      }
      packet = new Uint8Array(length);
      packet.set(header);
    }
  }
  throw new StegaError(bit >= MAGIC_BYTES * 8 ? 'invalidData' : 'noMessage');
}
