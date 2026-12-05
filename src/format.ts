import { StegaError } from './errors.js';

export const FORMAT_VERSION = 1;
export const HEADER_BYTES = 38;
export const TAG_BYTES = 16;
export const MAX_MESSAGE_BYTES = 256 * 1024;
export const MAX_PASSWORD_UNITS = 256;
export const MIN_PASSWORD_POINTS = 12;
export const ITERATIONS = 600_000;
const MAGIC = Uint8Array.of(83, 84, 69, 71, 65); // STEGA
export const MAGIC_BYTES = MAGIC.length;
const SUITE = 1;
const LENGTH_OFFSET = 6;
const SALT_OFFSET = 10;
const NONCE_OFFSET = 26;
const encoder = new TextEncoder();

export function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) throw new StegaError('environment');
  return globalThis.crypto.subtle;
}

function checkedPassword(password: string, forEncryption: boolean): Uint8Array<ArrayBuffer> {
  if (password.length === 0) throw new StegaError('passwordRequired');
  if (password.length > MAX_PASSWORD_UNITS) throw new StegaError('passwordLong');
  if (forEncryption && Array.from(password).length < MIN_PASSWORD_POINTS) {
    throw new StegaError('passwordShort');
  }
  return encoder.encode(password);
}

async function derive(passwordBytes: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  let keyMaterial: CryptoKey;
  try {
    keyMaterial = await subtle().importKey('raw', passwordBytes, 'PBKDF2', false, ['deriveKey']);
  } finally {
    passwordBytes.fill(0);
  }
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

function options(header: Uint8Array<ArrayBuffer>): AesGcmParams {
  return { name: 'AES-GCM', iv: header.subarray(NONCE_OFFSET), additionalData: header, tagLength: 128 };
}

export function hasMagic(header: Uint8Array): boolean {
  return MAGIC.every((byte, i) => header[i] === byte);
}

export function packetLength(header: Uint8Array): number {
  if (!hasMagic(header)) {
    throw new StegaError('noMessage');
  }
  if (header.byteLength !== HEADER_BYTES) throw new StegaError('invalidData');
  if (header[5] !== (FORMAT_VERSION << 4 | SUITE)) throw new StegaError('version');
  const ciphertextBytes = new DataView(header.buffer, header.byteOffset, header.byteLength)
    .getUint32(LENGTH_OFFSET, false);
  if (ciphertextBytes <= TAG_BYTES || ciphertextBytes > MAX_MESSAGE_BYTES + TAG_BYTES) {
    throw new StegaError('invalidData');
  }
  return HEADER_BYTES + ciphertextBytes;
}

export async function seal(message: string, password: string, capacity: number): Promise<Uint8Array<ArrayBuffer>> {
  // UTF-8 is at least as long as the JavaScript string in UTF-16 code units.
  if (message.length > capacity || message.length > MAX_MESSAGE_BYTES) throw new StegaError('overCapacity');
  const plaintext = encoder.encode(message);
  try {
    if (!plaintext.byteLength) throw new StegaError('emptyMessage');
    if (plaintext.byteLength > capacity || plaintext.byteLength > MAX_MESSAGE_BYTES) {
      throw new StegaError('overCapacity');
    }
    const header = new Uint8Array(HEADER_BYTES);
    header.set(MAGIC);
    header[5] = FORMAT_VERSION << 4 | SUITE;
    new DataView(header.buffer).setUint32(LENGTH_OFFSET, plaintext.byteLength + TAG_BYTES, false);
    subtle();
    crypto.getRandomValues(header.subarray(SALT_OFFSET)); // Independent random salt and nonce bytes.
    const key = await derive(checkedPassword(password, true), header.subarray(SALT_OFFSET, NONCE_OFFSET), 'encrypt');
    const ciphertext = await subtle().encrypt(options(header), key, plaintext);
    const packet = new Uint8Array(header.length + ciphertext.byteLength);
    packet.set(header);
    packet.set(new Uint8Array(ciphertext), header.length);
    return packet;
  } finally {
    plaintext.fill(0);
  }
}

export async function unseal(packet: Uint8Array<ArrayBuffer>, password: string): Promise<string> {
  const header = packet.subarray(0, HEADER_BYTES);
  if (packetLength(header) !== packet.length) throw new StegaError('invalidData');
  const key = await derive(checkedPassword(password, false), header.subarray(SALT_OFFSET, NONCE_OFFSET), 'decrypt');
  let plaintext: Uint8Array<ArrayBuffer>;
  try {
    plaintext = new Uint8Array(await subtle().decrypt(options(header), key, packet.subarray(HEADER_BYTES)));
  } catch (error) {
    if ((error as DOMException).name === 'OperationError') throw new StegaError('authentication');
    throw error;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plaintext);
  } catch {
    throw new StegaError('invalidData');
  } finally {
    plaintext.fill(0);
  }
}
