import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Version attendue au format X.Y.Z');
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(new URL('public/', root), dist, { recursive: true });
for (const file of (await readdir(new URL('src/', root))).sort()) {
  if (!file.endsWith('.ts')) continue;
  const source = await readFile(new URL('src/' + file, root), 'utf8');
  const emitted = stripTypeScriptTypes(source, { mode: 'strip' });
  await writeFile(new URL(file.replace(/\.ts$/, '.js'), dist), emitted);
}
const index = new URL('index.html', dist);
const html = (await readFile(index, 'utf8')).replace(/(<span data-version>)\d+\.\d+\.\d+(<\/span>)/g, (_, before, after) => before + pkg.version + after);
await writeFile(index, html);
const template = await readFile(new URL('scripts/sw.js', root), 'utf8');
const hash = createHash('sha256').update(template);
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => entry.parentPath.slice(fileURLToPath(dist).length).replaceAll('\\', '/') + '/' + entry.name)
  .map((file) => file.replace(/^\//, ''))
  .filter((file) => !file.split('/').some((part) => part.startsWith('.')))
  .sort();
const integrity = {};
for (const file of files) {
  const contents = await readFile(new URL(file, dist));
  integrity[file] = 'sha384-' + createHash('sha384').update(contents).digest('base64');
  hash.update(file + '\0' + integrity[file] + '\0');
}
const release = pkg.version + '-' + hash.digest('hex').slice(0, 24);
const worker = template.replace('/* @release */ null', JSON.stringify(release))
  .replace('/* @assets */ {}', JSON.stringify(integrity));
await writeFile(new URL('sw.js', dist), worker);
console.log('STEGA ' + release + ' · ' + files.length + ' ressources statiques');
