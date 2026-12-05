import { StegaError } from './errors.js';
import { MAX_FILE_BYTES, checkDimensions, inspectImage } from './image-format.js';

type DecodedImage = { source: CanvasImageSource; width: number; height: number; release: () => void };
export type Picture = { pixels: ImageData; preview: Blob };

function canvasAt(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function clear(canvas: HTMLCanvasElement): void {
  canvas.width = 1;
  canvas.height = 1;
}

function pngBlob(canvas: HTMLCanvasElement, mime = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new StegaError('pngExport')), mime, quality);
  });
}

async function decode(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Some browser decoders accept a different subset of valid local images.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new StegaError('corruptImage'));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => {
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    } };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function previewOf(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const scale = Math.min(1, 880 / Math.max(width, height));
  const canvas = canvasAt(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new StegaError('canvas');
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return await pngBlob(canvas, 'image/webp', 0.86);
  } finally {
    clear(canvas);
  }
}

export async function loadPicture(file: Blob, pngOnly = false): Promise<Picture> {
  if (file.size > MAX_FILE_BYTES) throw new StegaError('fileLarge');
  const info = inspectImage(new Uint8Array(await file.arrayBuffer()), pngOnly);
  return readPixels(file.slice(0, file.size, info.mime), info);
}

async function readPixels(blob: Blob, info: ReturnType<typeof inspectImage>): Promise<Picture> {
  const image = await decode(blob);
  try {
    const { width, height } = image;
    checkDimensions(width, height);
    const same = width === info.width && height === info.height;
    const rotatedJpeg = info.mime === 'image/jpeg' && width === info.height && height === info.width;
    if (!same && !rotatedJpeg) throw new StegaError('corruptImage');
    const canvas = canvasAt(width, height);
    let pixels: ImageData;
    try {
      const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
      if (!context) throw new StegaError('canvas');
      context.drawImage(image.source, 0, 0);
      pixels = context.getImageData(0, 0, width, height);
    } finally {
      clear(canvas);
    }
    const preview = await previewOf(image.source, width, height);
    return { pixels, preview };
  } finally {
    image.release();
  }
}

export async function exportPicture(pixels: ImageData): Promise<{ png: Blob; preview: Blob }> {
  const canvas = canvasAt(pixels.width, pixels.height);
  try {
    const context = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new StegaError('canvas');
    context.putImageData(pixels, 0, 0);
    const png = await pngBlob(canvas);
    if (png.type !== 'image/png' || png.size > MAX_FILE_BYTES) throw new StegaError('pngExport');
    const preview = await previewOf(canvas, pixels.width, pixels.height);
    return { png, preview };
  } finally {
    clear(canvas);
  }
}
