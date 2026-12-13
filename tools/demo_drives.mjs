// Keeps the demo drives shipped with the site (demo-drives/): add or replace one from a saved drive file, remove, move,
// list, check. Node only, no dependencies. Run `node tools/demo_drives.mjs --help` for the commands.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { checkFolder, entryFor, entryLine, ID_RULE, indexText, patchDrive, validId, withEntry, withMoved, withoutEntry } from './demo_drives_lib.mjs';
import { distanceText } from '../js/setups/telemetry.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPLAY_CARS = resolve(HERE, '../setups-data/replay-cars.json');

const USAGE = `Demo drives shipped with the site (the demo-drives folder).

  node tools/demo_drives.mjs add <drive.acrdrive> --id <id> [--setup-name "<name>"] [--started <ISO time>]
      Adds the drive as <id>.acrdrive.gz and its entry in index.json; an id that is there is replaced in place.
      The drive file is only read. --setup-name is required when the drive holds a setup (it replaces the name
      from the player's save). The time of day of the start becomes 12:00:00 UTC unless --started gives a time.
  node tools/demo_drives.mjs remove <id>
  node tools/demo_drives.mjs move <id> <position>      (1 = first)
  node tools/demo_drives.mjs list
  node tools/demo_drives.mjs check                      (exit 0 when the folder and the index agree)

  --dir <folder>   use this folder in place of demo-drives/
`;

class Usage extends Error {}

function parse(argv) {
  const opts = {}, args = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (['--id', '--setup-name', '--started', '--dir'].includes(a)) {
      if (i + 1 >= argv.length) throw new Usage(`${a} needs a value.`);
      opts[a.slice(2)] = argv[++i];
    } else if (a.startsWith('--')) throw new Usage(`Unknown option ${a}.`);
    else args.push(a);
  }
  return { opts, args };
}

const readIndex = (dir, create) => {
  const file = join(dir, 'index.json');
  if (!existsSync(file)) {
    if (create) return { version: 1, drives: [] };
    throw new Error(`${file} does not exist.`);
  }
  let index;
  try { index = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not JSON.`); }
  if (!index || index.version !== 1 || !Array.isArray(index.drives)) throw new Error(`${file} is not a version 1 index.`);
  return index;
};
const writeIndex = (dir, index) => writeFileSync(join(dir, 'index.json'), indexText(index));
const carModels = () => new Set(Object.keys(JSON.parse(readFileSync(REPLAY_CARS, 'utf8'))));

function add(dir, args, opts, log) {
  if (args.length !== 1) throw new Usage('add needs one drive file.');
  if (opts.id === undefined) throw new Usage('add needs --id <id>.');
  if (!validId(opts.id)) throw new Error(`The id is not valid: ${ID_RULE}.`);
  const source = readFileSync(args[0]);
  const { bytes, drive } = patchDrive(source, { setupName: opts['setup-name'], started: opts.started });
  if (!carModels().has(drive.carModel)) throw new Error(`The site does not replay the car model ${drive.carModel} (it is not in setups-data/replay-cars.json).`);
  const gz = gzipSync(bytes, { level: 9 });
  const entry = entryFor(opts.id, drive, gz.length);
  const index = readIndex(dir, true);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, entry.file), gz);
  writeIndex(dir, withEntry(index, entry));
  log(`${entry.id}  ${entry.carModel}  ${entry.track}  ${distanceText(entry.lengthM)}  ${entry.seconds} s  ${source.length} bytes -> ${gz.length} bytes`);
}

function remove(dir, args, log) {
  if (args.length !== 1) throw new Usage('remove needs one id.');
  const index = readIndex(dir, false);
  const next = withoutEntry(index, args[0]);
  const file = join(dir, `${args[0]}.acrdrive.gz`);
  writeIndex(dir, next);
  if (existsSync(file)) rmSync(file);
  log(`removed ${args[0]}`);
}

function move(dir, args, log) {
  if (args.length !== 2) throw new Usage('move needs an id and a position.');
  const position = /^\d+$/.test(args[1]) ? Number(args[1]) : NaN;
  writeIndex(dir, withMoved(readIndex(dir, false), args[0], position));
  log(`${args[0]} is now number ${position}`);
}

function list(dir, log) {
  const index = readIndex(dir, false);
  index.drives.forEach((e, k) => log(`${k + 1}  ${entryLine(e)}`));
}

function check(dir, log) {
  const indexFile = join(dir, 'index.json');
  const names = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).map(e => ({ name: e.name, dir: e.isDirectory() })) : [];
  const problems = checkFolder({ indexSource: existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : null, names,
    read: name => readFileSync(join(dir, name)), cars: carModels() });
  for (const p of problems) log(p);
  if (!problems.length) log('ok');
  return problems.length ? 1 : 0;
}

/** Runs one command line; gives the exit code. */
export function run(argv, { out = console.log, err = console.error } = {}) {
  try {
    const { opts, args } = parse(argv);
    const [command, ...rest] = args;
    if (opts.help || command === undefined) { out(USAGE); return 0; }
    const dir = resolve(opts.dir ?? join(HERE, '../demo-drives'));
    switch (command) {
      case 'add': add(dir, rest, opts, out); return 0;
      case 'remove': remove(dir, rest, out); return 0;
      case 'move': move(dir, rest, out); return 0;
      case 'list': list(dir, out); return 0;
      case 'check': return check(dir, line => (line === 'ok' ? out(line) : err(line)));
      default: throw new Usage(`Unknown command ${command}.`);
    }
  } catch (e) {
    err(e.message);
    if (e instanceof Usage) err(`\n${USAGE}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = run(process.argv.slice(2));
