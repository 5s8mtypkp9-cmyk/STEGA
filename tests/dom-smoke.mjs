import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(process.env.STEGA_DOM_QA || import.meta.url);
const { Window } = await import(pathToFileURL(require.resolve('happy-dom')));
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const url = 'http://localhost/';
const window = new Window({ url, settings: { disableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
const { document } = window;
document.write(await readFile(new URL('../dist/index.html', import.meta.url), 'utf8'));
document.close();
const nodeCreate = document.createElement.bind(document);
document.createElement = (tag, ...options) => {
  if (tag !== 'canvas') return nodeCreate(tag, ...options);
  const canvas = createCanvas(1, 1);
  canvas.toBlob = (callback, mime, quality) => {
    const type = mime === 'image/webp' ? 'webp' : 'png';
    canvas.encode(type, Math.round((quality ?? 1) * 100)).then(bytes => callback(new Blob([bytes], { type: 'image/' + type })));
  };
  return canvas;
};
let shared;
let clipboard;
Object.defineProperties(globalThis, {
  window: { value: window }, document: { value: document },
  location: { value: window.location },
  localStorage: { value: window.localStorage },
  navigator: { configurable: true, value: {
    canShare: ({ files }) => files.every((file) => file.type === 'image/png'),
    async share({ files }) { shared = files[0]; },
    clipboard: { async writeText(text) { clipboard = text; } },
  } },
  createImageBitmap: { value: async (blob) => {
    const image = await loadImage(Buffer.from(await blob.arrayBuffer()));
    image.close = () => {};
    return image;
  } },
});
Object.defineProperty(window, 'isSecureContext', { value: true });
globalThis.fetch = async () => { throw new Error('Unexpected application fetch'); };
await import('../dist/app.js');

const byId = (id) => document.getElementById(id);
const mode = (id) => {
  window.location.hash = '#' + id;
  window.dispatchEvent(new window.Event('hashchange'));
  assert.equal(byId(id).hidden, false);
};
const wait = async (fn) => {
  for (let i = 0; i < 300; i++) {
    if (fn()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('QA timeout');
};
const input = (id, type, file) => {
  const field = byId(id + '-file');
  Object.defineProperty(field, 'files', { value: [new File([file], 'cover.' + type, { type: 'image/' + type })], configurable: true });
  field.dispatchEvent(new window.Event('change'));
};
const submit = (id) => byId(id + '-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
const cover = (width, height) => {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#539c70';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#bb7873';
  ctx.fillRect(20, 20, width / 3, height / 2);
  return canvas;
};

const message = 'Bonjour à tous 👩🏻‍🚀\n第二行';
const password = 'bouleau mélange encre janvier';
for (const kind of ['png', 'jpeg', 'webp']) {
  mode('encrypt');
  input('encrypt', kind, await cover(160, 120).encode(kind));
  await wait(() => !byId('encrypt-file').disabled);
  assert.equal(byId('encrypt-error').hidden, true, byId('encrypt-error').textContent);
  assert.equal(byId('encrypt-import').hidden, false);
  byId('message').value = message;
  byId('encrypt-password').value = password;
  byId('confirmation').value = password;
  submit('encrypt');
  await wait(() => !byId('generate').disabled);
  assert.equal(byId('encrypt-result').hidden, false, byId('encrypt-error').textContent);
  assert.equal(byId('encrypt-password').value, '');
  const output = resolveObjectURL(byId('download').href);
  assert.equal(output.type, 'image/png');
  byId('share').click();
  assert.equal(shared.name, 'STEGA.png');
  mode('decrypt');
  input('decrypt', 'png', output);
  await wait(() => !byId('decrypt-file').disabled);
  assert.equal(byId('decrypt-error').hidden, true, byId('decrypt-error').textContent);
  byId('decrypt-password').value = password;
  submit('decrypt');
  await wait(() => !byId('decrypt-button').disabled);
  assert.equal(byId('plaintext').value, message, byId('decrypt-error').textContent);
  byId('copy').click();
  assert.equal(clipboard, message);
  mode('home');
  assert.equal(byId('plaintext').value, '');
  console.log('Interface simulée + codec Canvas indépendant', kind, '→ PNG : OK');
}
mode('settings');
byId('language').value = 'en';
byId('language').dispatchEvent(new window.Event('change'));
byId('theme').value = 'light';
byId('theme').dispatchEvent(new window.Event('change'));
assert.equal(document.documentElement.lang, 'en');
assert.equal(document.documentElement.dataset.theme, 'light');
assert.equal(window.localStorage.length, 1);
assert.deepEqual(JSON.parse(window.localStorage.getItem(window.localStorage.key(0))), { language: 'en', theme: 'light' });
console.log('Préférences et effacement du formulaire : OK');

mode('encrypt');
const started = performance.now();
input('encrypt', 'png', await cover(4032, 3024).encode('png'));
await wait(() => !byId('encrypt-file').disabled);
assert.equal(byId('encrypt-error').hidden, true, byId('encrypt-error').textContent);
byId('message').value = 'Grand format';
byId('encrypt-password').value = password;
byId('confirmation').value = password;
submit('encrypt');
await wait(() => !byId('generate').disabled);
assert.equal(byId('encrypt-result').hidden, false, byId('encrypt-error').textContent);
console.log('4032 × 3024. Chargement et export en', Math.round(performance.now() - started), 'ms.');
console.log('Pic RSS de tout le processus de test :', Math.round(process.resourceUsage().maxRSS / 1024), 'Mio.');
await window.happyDOM.close();
