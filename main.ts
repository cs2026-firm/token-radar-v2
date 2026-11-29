// Token Radar entry, radar-3 (Node 22, standard library only).
//
// Reads the sealed snapshot, scores every rankable pre-token protocol
// with the fitted model in lib/model.ts, writes board.json + data.js,
// copies dashboard/ and screenshots/ to the output, and writes
// dossier.json with the vendored make.fun library. Run locally with:
//   node main.ts --input snapshot.json --output out

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardDigest, boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const VERSION = 'radar-3';
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stdout.write(
    `token radar ${VERSION}: rank pre-token protocols by implied value\n` +
    `usage: node main.ts [--input <snapshot.json>] [--output <dir>]\n` +
    `  --input   snapshot file, or a directory holding snapshot.json (default /input)\n` +
    `  --output  directory for board.json, data.js, dashboard, screenshots and dossier.json\n` +
    `            (default $MAKEFUN_OUTPUT_DIR, else /output)\n` +
    `  --help    print this text and stop\n` +
    `  --version print the model version and stop\n` +
    `reproduce the fit: node scripts/fit-eval.mjs --input <snapshot.json>\n`,
  );
  process.exit(0);
}
if (process.argv.includes('--version')) {
  process.stdout.write(`token radar ${VERSION}\n`);
  process.exit(0);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board refused: ${issue}\n`);
  process.exit(1);
}
const accounted = radar.board_size + radar.live_total + radar.excluded_size;
if (accounted !== snapshot.protocols.length) {
  process.stderr.write(`token radar: accounting refused: ${accounted} of ${snapshot.protocols.length} protocols accounted for\n`);
  process.exit(1);
}
const digest = boardDigest(board, snapshot);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: bad name\n`);
    process.exit(1);
  }
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.live_total} live set aside, ${radar.excluded_size} excluded, ${accounted} accounted for)\n` +
  `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
  `token radar: ${digest}\n`,
);
