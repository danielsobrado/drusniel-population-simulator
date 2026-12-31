/** Puts the licences of what a build of the Lab contains beside it, as those licences ask. */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = new URL('lab/dist/licenses/', root);
mkdirSync(out, { recursive: true });
for (const name of ['LICENSE', 'LICENSE-LAB.md', 'THIRD_PARTY_NOTICES.md']) copyFileSync(new URL(name, root), new URL(name, out));
for (const name of ['three', ...readdirSync(new URL('lab/node_modules/@drusniel/', root)).map((n) => `@drusniel/${n}`)]) {
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const from = new URL(`lab/node_modules/${name}/${file}`, root);
    if (existsSync(from)) copyFileSync(from, new URL(`${name.replace('@drusniel/', '')}-${file}`, out));
  }
}
for (const [name, file] of [['@mlc-ai/web-llm', 'LICENSE'], ['loglevel', 'LICENSE-MIT']]) copyFileSync(new URL(`node_modules/${name}/${file}`, root), new URL(`${name.replace('@mlc-ai/', '')}-${file}`, out));
