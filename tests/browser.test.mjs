import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const playwright = require(process.env.STEGA_PLAYWRIGHT || 'playwright');
const dist = new URL('../dist/', import.meta.url);
const base = '/stega-pages-test/';
const contents = new Map();
for (const file of await readdir(dist, { recursive: true, withFileTypes: true })) {
  if (!file.isFile() || file.name.startsWith('.')) continue;
  const path = file.parentPath.endsWith('assets') ? 'assets/' + file.name : file.name;
  contents.set(path, await readFile(new URL(path, dist)));
}
const mime = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png',
  webmanifest: 'application/manifest+json',
};
const webp = await readFile(new URL('./fixtures/extended.webp', import.meta.url));
const secret = 'Échappée à vélo 🌿\n雪 et 👩🏽‍🚀';
const passphrase = 'nuage olivier cyclamen jasmin';
const outgoing = new Map();
const requests = [];
let offline = false;
let release = contents;

const server = createServer((request, response) => {
  requests.push({ url: request.url, method: request.method });
  if (offline) return response.writeHead(503).end();
  const name = request.url === base ? 'index.html' : request.url.slice(base.length);
  const file = request.url.startsWith(base) && release.get(name);
  if (!file) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': mime[name.split('.').at(-1)], 'Cache-Control': 'no-cache' });
  response.end(file);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}${base}`;
const temp = await mkdtemp(join(tmpdir(), 'stega-browser-'));

async function image(page, width, height, mimeType = 'image/png') {
  const data = await page.evaluate(({ width, height, mimeType }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ad8765';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#193736';
    context.fillRect(0, 0, width / 3, height / 3);
    return canvas.toDataURL(mimeType).split(',')[1];
  }, { width, height, mimeType });
  return Buffer.from(data, 'base64');
}

async function upload(page, mode, filename, bytes) {
  const field = page.locator('#' + mode + '-file');
  await field.setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer: bytes });
  await page.waitForFunction((id) => !document.getElementById(id).disabled, mode + '-file');
}

async function navigate(page, mode) {
  const selector = mode === 'settings' ? '.settings-button' : '.nav a[href="#' + mode + '"]';
  await page.locator(selector).click();
  await page.locator('#' + mode + '-title').waitFor();
}

async function encrypt(page, text) {
  await page.locator('#message').fill(text);
  await page.locator('#encrypt-password').fill(passphrase);
  await page.locator('#confirmation').fill(passphrase);
  await page.locator('#generate').click();
  await page.locator('#encrypt-result').waitFor();
}

async function decrypt(page, password) {
  await page.locator('#decrypt-password').fill(password);
  await page.locator('#decrypt-button').click();
}

async function result(page, text) {
  await page.locator('#decrypt-result').waitFor();
  assert.equal(await page.locator('#plaintext').inputValue(), text);
}

async function exportDownload(page, name) {
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), 'STEGA.png');
  const path = join(temp, name);
  await download.saveAs(path);
  return readFile(path);
}

async function noHorizontalScroll(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

function changedShell(label, corrupted) {
  const files = new Map(contents);
  const good = Buffer.concat([contents.get('app.js'), Buffer.from('\n// ' + label + '\n')]);
  const digest = 'sha384-' + createHash('sha384').update(good).digest('base64');
  const worker = contents.get('sw.js').toString()
    .replace(/const release = "[^"]+";/, 'const release = "' + label + '";')
    .replace(/"app\.js":"sha384-[^"]+"/, '"app.js":"' + digest + '"');
  files.set('sw.js', Buffer.from(worker));
  files.set('app.js', corrupted ? Buffer.concat([good, Buffer.from('\n// changed')]) : good);
  return files;
}

async function requestUpdate(page, desiredState) {
  return page.evaluate(async (desiredState) => {
    const registration = await navigator.serviceWorker.ready;
    const installFinished = new Promise((resolve, reject) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        const stateChanged = () => {
          if (worker.state === desiredState) resolve(worker.state);
          if (['installed', 'redundant'].includes(worker.state) && worker.state !== desiredState) {
            reject(new Error('Unexpected worker state: ' + worker.state));
          }
        };
        worker.addEventListener('statechange', stateChanged);
        stateChanged();
      }, { once: true });
    });
    await registration.update();
    return installFinished;
  }, desiredState);
}

const engines = (process.env.STEGA_ENGINES || 'chromium,firefox,webkit').split(',');
test('STEGA en navigateur', { timeout: 180_000 }, async (suite) => {
  try {
    for (const engine of engines) {
      await suite.test(engine, { timeout: 55_000 }, async () => {
        const browser = await playwright[engine].launch({ headless: true });
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
        const page = await context.newPage();
        const network = [];
        const problems = [];
        context.on('request', (request) => network.push(request.url()));
        page.on('pageerror', (error) => problems.push(error.message));
        try {
          await page.goto(url);
          await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
          await noHorizontalScroll(page);
          const visual = process.env.STEGA_SCREENSHOTS;
          if (visual && engine === 'chromium') {
            await page.screenshot({ path: join(visual, 'mobile.png') });
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.screenshot({ path: join(visual, 'desktop.png') });
            await page.setViewportSize({ width: 390, height: 844 });
          }
          if (engine === 'chromium') {
            const cdp = await context.newCDPSession(page);
            const installability = await cdp.send('Page.getInstallabilityErrors');
            assert.deepEqual(installability.installabilityErrors, []);
          }
          await navigate(page, 'settings');
          assert.match(await page.locator('#offline-status').textContent(), /hors ligne/);
          await page.locator('#language').selectOption('en');
          await page.locator('#theme').selectOption('light');
          assert.equal(await page.locator('html').getAttribute('lang'), 'en');
          assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
          await navigate(page, 'encrypt');
          await noHorizontalScroll(page);
          const before = requests.length;
          const beforeBrowser = network.length;
          const jpeg = await image(page, 96, 72, 'image/jpeg');
          const cover = await image(page, 128, 96);
          await upload(page, 'encrypt', 'cover.jpg', jpeg);
          assert.equal(await page.locator('#encrypt-error').isVisible(), false);
          await upload(page, 'encrypt', 'cover.webp', webp);
          assert.equal(await page.locator('#encrypt-error').isVisible(), false);
          await upload(page, 'encrypt', 'tiny.png', await image(page, 2, 2));
          assert.match(await page.locator('#encrypt-error').textContent(), /too few opaque/);
          await upload(page, 'encrypt', 'cover.png', cover);
          await page.locator('[data-reveal="encrypt-password"]').click();
          assert.equal(await page.locator('#encrypt-password').getAttribute('type'), 'text');
          await page.locator('[data-reveal="encrypt-password"]').click();
          await page.locator('#message').fill('x'.repeat(5_000));
          await page.locator('#encrypt-password').fill(passphrase);
          await page.locator('#confirmation').fill(passphrase);
          await page.locator('#generate').click();
          assert.match(await page.locator('#encrypt-error').textContent(), /over capacity/);
          await encrypt(page, secret);
          const bytes = await exportDownload(page, engine + '.png');
          assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
          outgoing.set(engine, bytes);
          assert.equal(await page.locator('#encrypt-password').inputValue(), '');
          if (visual && engine === 'chromium') {
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.screenshot({ path: join(visual, 'workflow.png') });
            await page.setViewportSize({ width: 390, height: 844 });
          }
          await navigate(page, 'decrypt');
          await upload(page, 'decrypt', 'corrupted.png', bytes.subarray(0, 24));
          assert.match(await page.locator('#decrypt-error').textContent(), /damaged/);
          await upload(page, 'decrypt', 'plain.png', cover);
          assert.match(await page.locator('#decrypt-error').textContent(), /No STEGA message/);
          await upload(page, 'decrypt', 'received.png', bytes);
          await decrypt(page, 'mistaken passphrase');
          await page.locator('#decrypt-error').waitFor();
          assert.match(await page.locator('#decrypt-error').textContent(), /Wrong password/);
          await decrypt(page, passphrase);
          await result(page, secret);
          await page.locator('#copy').click();
          await page.waitForFunction(() => document.getElementById('copy-status').textContent.length > 0);
          assert.match(await page.locator('#copy-status').textContent(), /copied|selected/);
          assert.deepEqual(network.slice(beforeBrowser).filter((uri) => !uri.startsWith('blob:')), []);
          assert.deepEqual(requests.slice(before).filter(({ url: path }) => path !== base + 'sw.js'), []);

          // When any server request is refused, a fresh navigation must use the installed shell.
          offline = true;
          const beforeOffline = requests.length;
          await page.reload({ waitUntil: 'load' });
          await page.locator('#decrypt-title').waitFor();
          assert.equal(await page.locator('html').getAttribute('lang'), 'en');
          assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
          assert.equal(await page.locator('#plaintext').inputValue(), '');
          await upload(page, 'decrypt', 'received.png', bytes);
          await decrypt(page, passphrase);
          await result(page, secret);
          await navigate(page, 'encrypt');
          await upload(page, 'encrypt', 'offline.png', cover);
          await encrypt(page, 'Offline message');
          assert.ok((await exportDownload(page, engine + '-offline.png')).length > 0);
          assert.deepEqual(requests.slice(beforeOffline).filter(({ url: path }) => path !== base + 'sw.js'), []);
          offline = false;
          assert.deepEqual(problems, []);

          if (engine === 'chromium') {
            // Exercise a mainstream 12 MP input and one integrity-failed release.
            await upload(page, 'encrypt', 'large.png', await image(page, 4032, 3024));
            assert.equal(await page.locator('#encrypt-error').isVisible(), false);
            await encrypt(page, 'Large image');
            await navigate(page, 'settings');
            release = changedShell('test-rejected-release', true);
            assert.equal(await requestUpdate(page, 'redundant'), 'redundant');
            assert.equal(await page.locator('#update').isVisible(), false);
            release = changedShell('test-accepted-release', false);
            assert.equal(await requestUpdate(page, 'installed'), 'installed');
            await page.locator('#update').waitFor();
            const reloaded = page.waitForNavigation();
            await page.locator('#apply-update').click();
            await reloaded;
            await page.waitForFunction(async () => (await caches.keys()).some((name) => name.endsWith('test-accepted-release')));
            const keys = await page.evaluate(() => caches.keys());
            assert.equal(keys.filter((name) => name.startsWith('stega-shell:')).length, 1);
            release = contents;
          }
        } finally {
          offline = false;
          release = contents;
          await browser.close();
        }
      });
    }
    if (outgoing.size === engines.length && engines.length > 1) {
      await suite.test('transfert local entre moteurs', { timeout: 40_000 }, async () => {
        for (const [index, engine] of engines.entries()) {
          const browser = await playwright[engine].launch({ headless: true });
          try {
            const page = await browser.newPage();
            await page.goto(url + '#decrypt');
            const source = engines[(index + 1) % engines.length];
            await upload(page, 'decrypt', 'transfer.png', outgoing.get(source));
            await decrypt(page, passphrase);
            await result(page, secret);
          } finally {
            await browser.close();
          }
        }
      });
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(temp, { recursive: true, force: true });
  }
});
