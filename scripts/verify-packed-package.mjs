/** Packs the library as npm would, installs it into an empty project, and plays a month with it there. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const place = mkdtempSync(join(tmpdir(), 'population-simulator-'));
const windows = process.platform === 'win32';
// Windows runs npm through its shell, which splits at spaces.
const quoted = (path) => (windows ? `"${path}"` : path);
const npm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8', shell: windows });
try {
  const packed = npm(['pack', '--json', '--ignore-scripts', '--pack-destination', quoted(place)], root);
  // Some versions of npm print what `prepare` says before it.
  const [{ filename, files, unpackedSize }] = JSON.parse(packed.slice(packed.search(/^\[\s*\{/m)));
  const stray = files.map((f) => f.path).filter((path) => path.startsWith('lab/') || path.startsWith('tests/'));
  if (stray.length > 0) throw new Error(`The package carries ${stray.join(', ')}`);
  writeFileSync(join(place, 'package.json'), JSON.stringify({ name: 'try-it', private: true, type: 'module' }));
  npm(['install', '--no-audit', '--no-fund', '--ignore-scripts', `./${filename}`], place);
  copyFileSync(join(root, 'lab/public/ilondar.map.json'), join(place, 'map.json'));
  writeFileSync(join(place, 'play.mjs'), `
import { readFileSync } from 'node:fs';
import { SimulationHost } from '@drusniel/population-simulator';
import { TALK_CONFIG, talkMessages, talkPerson } from '@drusniel/population-simulator/talk';
const host = new SimulationHost();
host.loadWorld(readFileSync('map.json', 'utf8'));
const { towns } = host.create({ seed: 42 });
const { overview } = host.step(30);
if (towns.length === 0 || overview.date.day !== 30) throw new Error('The month was not played');
const view = host.person(host.people(towns[0].id)[0].id);
if (talkMessages({ person: talkPerson(view), history: [], said: 'Hello', config: TALK_CONFIG }).length !== 2) throw new Error('Nobody can be talked with');
console.log(\`\${towns.length} towns, day \${overview.date.day}\`);
`);
  console.log(`${filename}: ${files.length} files, ${Math.round(unpackedSize / 1024)} KB`);
  console.log(execFileSync('node', ['play.mjs'], { cwd: place, encoding: 'utf8' }).trim());
} finally {
  rmSync(place, { recursive: true, force: true });
}
