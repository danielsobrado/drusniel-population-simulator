/**
 * Moves the Lab to the newest version of each Drusniel library: the head of its main branch, pinned by commit.
 * `--check` only says which are behind. Afterwards install, run `npm run check:libraries` and the tests, and look at a town.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../lab/package.json', import.meta.url);
const manifest = JSON.parse(readFileSync(file, 'utf8'));
const only = process.argv.includes('--check');
let behind = 0;
for (const [name, spec] of Object.entries(manifest.dependencies)) {
  const [, repository, pinned] = /^github:([\w-]+\/[\w.-]+)#([0-9a-f]{40})$/.exec(spec) ?? [];
  if (!repository) continue;
  const [head] = execFileSync('git', ['ls-remote', `https://github.com/${repository}.git`, 'refs/heads/main'], { encoding: 'utf8' }).split('\t');
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`${repository} has no main branch`);
  console.log(`${name}: ${head === pinned ? 'newest' : `${pinned.slice(0, 7)} -> ${head.slice(0, 7)}`}`);
  if (head === pinned) continue;
  behind += 1;
  manifest.dependencies[name] = `github:${repository}#${head}`;
}
if (behind > 0 && !only) {
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('lab/package.json is changed. Next: npm run install:lab, npm run measure:houses, npm run check:libraries, npm test');
}
