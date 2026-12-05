import { StegaError } from './errors.js';

export const MAX_FILE_BYTES = 52 * 1024 * 1024;
export const MAX_PIXELS = 12_600_000;
export const MAX_SIDE = 4096;
type Mime = 'image/png' | 'image/jpeg' | 'image/webp';
export type ImageInfo = { width: number; height: number; mime: Mime };
type Dimensions = Pick<ImageInfo, 'width' | 'height'>;

function invalid(): never { throw new StegaError('corruptImage'); }
function animated(): never { throw new StegaError('animated'); }

export function checkDimensions(width: number, height: number): void {
  if (width < 1 || height < 1 || !Number.isInteger(width) || !Number.isInteger(height)) invalid();
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new StegaError('dimensions');
  }
}

function matches(bytes: Uint8Array, offset: number, value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (bytes[offset + i] !== value.charCodeAt(i)) return false;
  }
  return true;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

function png(bytes: Uint8Array, view: DataView): Dimensions {
  if (bytes.length < 45 || view.getUint32(8) !== 13 || !matches(bytes, 12, 'IHDR')) invalid();
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  checkDimensions(width, height);
  let hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > bytes.length || crc32(bytes, offset + 4, end - 4) !== view.getUint32(end - 4)) invalid();
    if (offset > 8 && matches(bytes, offset + 4, 'IHDR')) invalid();
    if (matches(bytes, offset + 4, 'acTL') || matches(bytes, offset + 4, 'fcTL')
        || matches(bytes, offset + 4, 'fdAT')) animated();
    if (matches(bytes, offset + 4, 'IDAT') && length) hasData = true;
    if (matches(bytes, offset + 4, 'IEND')) {
      if (length || !hasData || end !== bytes.length) invalid();
      return { width, height };
    }
    offset = end;
  }
  return invalid();
}

function jpeg(bytes: Uint8Array, view: DataView): Dimensions {
  let dimensions: Dimensions | undefined;
  for (let offset = 2; offset < bytes.length;) {
    if (bytes[offset++] !== 255) invalid();
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) invalid();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) invalid();
    if (marker === 192 || marker === 193 || marker === 194) {
      if (dimensions || length < 8) invalid();
      dimensions = { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
      checkDimensions(dimensions.width, dimensions.height);
    }
    if (marker === 218) {
      if (!dimensions || offset + length + 2 > bytes.length
          || view.getUint16(bytes.length - 2) !== 0xffd9) invalid();
      return dimensions;
    }
    offset += length;
  }
  return invalid();
}

function webp(bytes: Uint8Array, view: DataView): Dimensions {
  if (bytes.length < 20 || view.getUint32(4, true) + 8 !== bytes.length) invalid();
  let extended: Dimensions | undefined;
  let frame: Dimensions | undefined;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + length + (length % 2);
    if (end > bytes.length) invalid();
    if (matches(bytes, offset, 'ANIM') || matches(bytes, offset, 'ANMF')) animated();
    if (matches(bytes, offset, 'VP8X')) {
      if (offset !== 12 || length !== 10) invalid();
      if (bytes[start] & 2) animated();
      const width = bytes[start + 4] | (bytes[start + 5] << 8) | (bytes[start + 6] << 16);
      const height = bytes[start + 7] | (bytes[start + 8] << 8) | (bytes[start + 9] << 16);
      extended = { width: width + 1, height: height + 1 };
      checkDimensions(extended.width, extended.height);
    }
    if (matches(bytes, offset, 'VP8 ')) {
      if (frame || length < 10 || !matches(bytes, start + 3, '\x9d\x01\x2a')) invalid();
      frame = {
        width: view.getUint16(start + 6, true) & 0x3fff,
        height: view.getUint16(start + 8, true) & 0x3fff,
      };
    }
    if (matches(bytes, offset, 'VP8L')) {
      if (frame || length < 5 || bytes[start] !== 0x2f) invalid();
      const packed = view.getUint32(start + 1, true);
      frame = { width: 1 + (packed & 0x3fff), height: 1 + ((packed >>> 14) & 0x3fff) };
    }
    offset = end;
  }
  if (!frame || offset !== bytes.length) invalid();
  if (extended && (extended.width !== frame.width || extended.height !== frame.height)) invalid();
  return frame;
}

export function inspectImage(bytes: Uint8Array, pngOnly = false): ImageInfo {
  if (bytes.length > MAX_FILE_BYTES) throw new StegaError('fileLarge');
  if (!bytes.length) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let mime: Mime;
  let dimensions: Dimensions;
  if (matches(bytes, 0, '\x89PNG\r\n\x1a\n')) {
    mime = 'image/png';
    dimensions = png(bytes, view);
  } else if (pngOnly) {
    throw new StegaError('pngOnly');
  } else if (matches(bytes, 0, '\xff\xd8\xff')) {
    mime = 'image/jpeg';
    dimensions = jpeg(bytes, view);
  } else if (matches(bytes, 0, 'RIFF') && matches(bytes, 8, 'WEBP')) {
    mime = 'image/webp';
    dimensions = webp(bytes, view);
  } else {
    throw new StegaError('unsupported');
  }
  checkDimensions(dimensions.width, dimensions.height);
  return { ...dimensions, mime };
}
