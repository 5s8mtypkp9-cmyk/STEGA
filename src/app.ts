import { StegaError, type ErrorCode } from './errors.js';
import { seal, unseal, utf8Length } from './format.js';
import { capacity, embed, extract } from './lsb.js';
import { exportPicture, loadPicture } from './images.js';
import { translate, errorText, type Lang } from './i18n.js';
import { enablePwa } from './pwa.js';

type Mode = 'encrypt' | 'decrypt';
type Page = 'home' | Mode | 'settings';
type Theme = 'dark' | 'light';
type Release = { file: File; previewUrl: string; downloadUrl: string; width: number; height: number };
type InputState = { pixels: ImageData; capacity: number };
type ModeState = { previewUrl?: string; error?: ErrorCode; status: string };

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const pages: Page[] = ['home', 'encrypt', 'decrypt', 'settings'];
const modes: Mode[] = ['encrypt', 'decrypt'];
const state: Record<Mode, ModeState> = { encrypt: { status: '' }, decrypt: { status: '' } };
const preferencesKey = 'stega.preferences.v1:' + new URL('.', import.meta.url).pathname;

function preferences(): { language: Lang; theme: Theme } {
  try {
    const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? '{}');
    return { language: saved.language === 'en' ? 'en' : 'fr', theme: saved.theme === 'light' ? 'light' : 'dark' };
  } catch {
    return { language: 'fr', theme: 'dark' };
  }
}

let { language, theme } = preferences();
let currentPage: Page = 'home';
let epoch = 0;
let busy = false;
let input: InputState | undefined;
let packet: Uint8Array<ArrayBuffer> | undefined;
let output: Release | undefined;
let shareError: ErrorCode | undefined;
let copyStatus = '';
let offlineStatus = '';
let updateAvailable = false;
const environmentOk = Boolean(window.isSecureContext && globalThis.crypto?.subtle);
const t = (key: string) => translate(language, key);

const message = element<HTMLTextAreaElement>('message');
const confirmation = element<HTMLInputElement>('confirmation');
const plaintext = element<HTMLTextAreaElement>('plaintext');
const download = element<HTMLAnchorElement>('download');
const share = element<HTMLButtonElement>('share');
const languageSelect = element<HTMLSelectElement>('language');
const themeSelect = element<HTMLSelectElement>('theme');
const revealButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-reveal]'));

const password = (mode: Mode) => element<HTMLInputElement>(mode + '-password');
const form = (mode: Mode) => element<HTMLFormElement>(mode + '-form');
const fileInput = (mode: Mode) => element<HTMLInputElement>(mode + '-file');

function savePreferences(): void {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({ language, theme }));
  } catch {
    // Settings still apply for the current page session.
  }
}

function setNotice(node: HTMLElement, error?: ErrorCode): void {
  node.textContent = error ? errorText(language, error) : '';
  node.hidden = !error;
}

function updateMessages(mode: Mode): void {
  setNotice(element(mode + '-error'), state[mode].error);
  element(mode + '-status').textContent = t(state[mode].status);
}

function updateReveal(button: HTMLButtonElement, shown: boolean): void {
  element<HTMLInputElement>(button.dataset.reveal!).type = shown ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(shown));
  button.setAttribute('aria-label', t('showPassword'));
  button.title = t(shown ? 'hidePassword' : 'showPassword');
  const icon = button.querySelector('.icon')!;
  icon.classList.toggle('i-eye', !shown);
  icon.classList.toggle('i-eye-off', shown);
}

function refreshCapacity(): void {
  const text = element('capacity-text');
  const bar = element<HTMLProgressElement>('capacity-bar');
  const available = input?.capacity;
  const used = utf8Length(message.value);
  const remaining = (available ?? 0) - used;
  bar.hidden = available === undefined;
  bar.max = Math.max(1, available ?? 0);
  bar.value = Math.min(used, bar.max);
  text.parentElement!.classList.toggle('over', available !== undefined && remaining < 0);
  if (available === undefined) {
    text.textContent = t('capacityEmpty');
    bar.removeAttribute('aria-valuetext');
  } else {
    const number = new Intl.NumberFormat(language);
    text.textContent = remaining < 0
      ? `${number.format(-remaining)} ${t('byte')} ${t('exceeds')}`
      : `${number.format(remaining)} ${t('byte')} ${t('remaining')} · ${number.format(available)} ${t('byte')}`;
    bar.setAttribute('aria-valuetext', text.textContent);
  }
}

function refreshOutputMeta(): void {
  if (!output) return;
  const bytes = output.file.size;
  const unit = bytes >= 1048576 ? 'mib' : bytes >= 1024 ? 'kib' : 'byte';
  const divisor = unit === 'mib' ? 1048576 : unit === 'kib' ? 1024 : 1;
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / divisor);
  element('output-meta').textContent = `PNG · ${output.width} × ${output.height} px · ${size} ${t(unit)}`;
}

function localize(): void {
  document.documentElement.lang = language;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f7f4' : '#0b0e0d');
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t(node.dataset.t!);
  for (const node of document.querySelectorAll<HTMLElement>('[data-label]')) node.setAttribute('aria-label', t(node.dataset.label!));
  for (const node of document.querySelectorAll<HTMLImageElement>('[data-alt]')) node.alt = t(node.dataset.alt!);
  message.placeholder = t('messagePlaceholder');
  languageSelect.value = language;
  themeSelect.value = theme;
  const toggle = element('language-toggle');
  toggle.textContent = language === 'fr' ? 'EN' : 'FR';
  toggle.setAttribute('aria-label', language === 'fr' ? 'Switch to English' : 'Passer en français');
  toggle.lang = language === 'fr' ? 'en' : 'fr';
  for (const button of revealButtons) updateReveal(button, button.getAttribute('aria-pressed') === 'true');
  for (const mode of modes) updateMessages(mode);
  setNotice(element('environment'), environmentOk ? undefined : 'environment');
  setNotice(element('share-error'), shareError);
  element('copy-status').textContent = t(copyStatus);
  element('offline-status').textContent = t(offlineStatus);
  refreshOutputMeta();
  refreshCapacity();
}

function clearImport(mode: Mode): void {
  const preview = element<HTMLImageElement>(mode + '-preview');
  preview.removeAttribute('src');
  const url = state[mode].previewUrl;
  if (url) URL.revokeObjectURL(url);
  state[mode].previewUrl = undefined;
  element(mode + '-import').hidden = true;
  element(mode + '-file-name').textContent = '';
  if (mode === 'encrypt') input = undefined;
  else packet = undefined;
}

function clearResult(mode: Mode): void {
  element(mode + '-result').hidden = true;
  element(mode + '-empty').hidden = false;
  if (mode === 'encrypt') {
    element('output-preview').removeAttribute('src');
    download.removeAttribute('href');
    share.hidden = true;
    if (output) {
      URL.revokeObjectURL(output.previewUrl);
      URL.revokeObjectURL(output.downloadUrl);
      output = undefined;
    }
    shareError = undefined;
    setNotice(element('share-error'));
  } else {
    plaintext.value = '';
    copyStatus = '';
    element('copy-status').textContent = '';
  }
}

function reset(mode: Mode): void {
  clearImport(mode);
  clearResult(mode);
  form(mode).reset();
  state[mode].error = undefined;
  state[mode].status = '';
  for (const button of revealButtons) {
    if (form(mode).contains(button)) updateReveal(button, false);
  }
  updateMessages(mode);
  refreshCapacity();
}

function refreshUpdate(): void {
  const onWorkflow = currentPage === 'encrypt' || currentPage === 'decrypt';
  element('update').hidden = !updateAvailable || onWorkflow;
}

function navigate(focus: boolean): void {
  const hash = location.hash.slice(1) as Page;
  const page = pages.includes(hash) ? hash : 'home';
  if (page !== currentPage) {
    epoch++;
    if (currentPage === 'encrypt' || currentPage === 'decrypt') reset(currentPage);
    currentPage = page;
  }
  for (const candidate of pages) element(candidate).hidden = candidate !== page;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.nav a, .settings-button')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = page === 'home' ? 'STEGA' : `${element(page + '-title').textContent} · STEGA`;
  refreshUpdate();
  if (focus) {
    element(page + '-title').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function setBusy(value: boolean): void {
  busy = value;
  for (const mode of modes) {
    for (const control of form(mode).querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>('input, button, textarea')) {
      control.disabled = value || !environmentOk;
    }
  }
}

async function perform(mode: Mode, status: string, action: (stillHere: () => boolean) => Promise<void>): Promise<void> {
  if (busy || !environmentOk || currentPage !== mode) return;
  const token = epoch;
  const stillHere = () => token === epoch;
  state[mode].error = undefined;
  state[mode].status = status;
  setBusy(true);
  updateMessages(mode);
  try {
    await action(stillHere);
  } catch (error) {
    if (stillHere()) {
      state[mode].status = '';
      state[mode].error = error instanceof StegaError ? error.code : 'unexpected';
    }
  } finally {
    setBusy(false);
    if (stillHere()) updateMessages(mode);
  }
}

function rejectExisting(pixels: ImageData): void {
  try {
    extract(pixels.data);
  } catch (error) {
    if (error instanceof StegaError && error.code === 'noMessage') return;
    if (!(error instanceof StegaError)) throw error;
  }
  throw new StegaError('alreadyEncoded');
}

function putPreview(mode: Mode, preview: Blob, fileName: string): void {
  const url = URL.createObjectURL(preview);
  state[mode].previewUrl = url;
  element<HTMLImageElement>(mode + '-preview').src = url;
  element(mode + '-file-name').textContent = fileName;
  element(mode + '-import').hidden = false;
}

async function importFile(mode: Mode, file: File): Promise<void> {
  await perform(mode, 'reading', async (stillHere) => {
    clearImport(mode);
    clearResult(mode);
    refreshCapacity();
    const picture = await loadPicture(file, mode === 'decrypt');
    if (!stillHere()) return;
    putPreview(mode, picture.preview, file.name);
    if (mode === 'encrypt') {
      rejectExisting(picture.pixels);
      const available = capacity(picture.pixels.data);
      input = { pixels: picture.pixels, capacity: available };
      refreshCapacity();
      if (!available) throw new StegaError('smallImage');
    } else {
      packet = extract(picture.pixels.data);
    }
    state[mode].status = 'imageReady';
  });
}

function canShare(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
}

function showGenerated(result: Awaited<ReturnType<typeof exportPicture>>, pixels: ImageData): void {
  const file = new File([result.png], 'STEGA.png', { type: 'image/png', lastModified: 0 });
  output = { file, previewUrl: URL.createObjectURL(result.preview), downloadUrl: URL.createObjectURL(file),
    width: pixels.width, height: pixels.height };
  element<HTMLImageElement>('output-preview').src = output.previewUrl;
  download.href = output.downloadUrl;
  share.hidden = !canShare(file);
  refreshOutputMeta();
  element('encrypt-empty').hidden = true;
  element('encrypt-result').hidden = false;
}

async function generate(): Promise<void> {
  await perform('encrypt', 'processingEncrypt', async (stillHere) => {
    clearResult('encrypt');
    const selected = input;
    if (!selected) throw new StegaError('chooseImage');
    if (!selected.capacity) throw new StegaError('smallImage');
    const secret = password('encrypt').value;
    if (secret !== confirmation.value) throw new StegaError('passwordMismatch');
    const data = await seal(message.value, secret, selected.capacity);
    if (!stillHere()) return;
    const restore = embed(selected.pixels.data, data);
    try {
      const result = await exportPicture(selected.pixels);
      if (!stillHere()) return;
      showGenerated(result, selected.pixels);
      state.encrypt.status = 'pngReady';
      password('encrypt').value = '';
      confirmation.value = '';
      for (const button of revealButtons) {
        if (form('encrypt').contains(button)) updateReveal(button, false);
      }
      download.focus();
    } finally {
      restore();
    }
  });
}

async function decrypt(): Promise<void> {
  await perform('decrypt', 'processingDecrypt', async (stillHere) => {
    clearResult('decrypt');
    if (!packet) throw new StegaError('choosePng');
    const value = await unseal(packet, password('decrypt').value);
    if (!stillHere()) return;
    plaintext.value = value;
    password('decrypt').value = '';
    updateReveal(form('decrypt').querySelector<HTMLButtonElement>('[data-reveal]')!, false);
    element('decrypt-empty').hidden = true;
    element('decrypt-result').hidden = false;
    state.decrypt.status = 'messageReady';
    element('copy').focus();
  });
}

for (const mode of modes) {
  const field = fileInput(mode);
  field.addEventListener('change', () => {
    const file = field.files?.[0];
    field.value = '';
    if (file) void importFile(mode, file);
  });
  const drop = element(mode + '-drop');
  drop.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (!busy) drop.classList.add('dragging');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('dragging');
    const file = event.dataTransfer?.files[0];
    if (file) void importFile(mode, file);
  });
  form(mode).addEventListener('submit', (event) => {
    event.preventDefault();
    if (mode === 'encrypt') void generate();
    else void decrypt();
  });
}

document.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
message.addEventListener('input', () => {
  clearResult('encrypt');
  refreshCapacity();
});
for (const button of revealButtons) {
  button.addEventListener('click', () => updateReveal(button, button.getAttribute('aria-pressed') !== 'true'));
}
share.addEventListener('click', async () => {
  if (!output || !canShare(output.file)) return;
  const token = epoch;
  shareError = undefined;
  setNotice(element('share-error'));
  try {
    await navigator.share({ files: [output.file] });
  } catch (error) {
    if (token === epoch && (error as DOMException).name !== 'AbortError') {
      shareError = 'shareFailed';
      setNotice(element('share-error'), shareError);
    }
  }
});
element('copy').addEventListener('click', async () => {
  const value = plaintext.value;
  const token = epoch;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (token !== epoch || plaintext.value !== value) return;
    copyStatus = 'copied';
  } catch {
    if (token !== epoch || plaintext.value !== value) return;
    plaintext.focus();
    plaintext.select();
    copyStatus = 'copyManual';
  }
  element('copy-status').textContent = t(copyStatus);
});
element('language-toggle').addEventListener('click', () => {
  language = language === 'fr' ? 'en' : 'fr';
  savePreferences();
  localize();
  navigate(false);
});
languageSelect.addEventListener('change', () => {
  language = languageSelect.value === 'en' ? 'en' : 'fr';
  savePreferences();
  localize();
  navigate(false);
});
themeSelect.addEventListener('change', () => {
  theme = themeSelect.value === 'light' ? 'light' : 'dark';
  savePreferences();
  localize();
});
document.querySelector('.skip')!.addEventListener('click', (event) => {
  event.preventDefault();
  element('main').focus();
});
window.addEventListener('hashchange', () => navigate(true));
window.addEventListener('pagehide', () => {
  epoch++;
  for (const mode of modes) reset(mode);
});
setBusy(false);
localize();
navigate(false);
enablePwa((key) => {
  offlineStatus = key;
  element('offline-status').textContent = t(key);
}, (available) => {
  updateAvailable = available;
  refreshUpdate();
});
