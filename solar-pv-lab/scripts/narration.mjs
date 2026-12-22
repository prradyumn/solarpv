// Generates the per-screen narration clips with Narakeet text-to-speech.
//
//   NARAKEET_API_KEY=… node scripts/narration.mjs          (only new or changed lines)
//   NARAKEET_API_KEY=… node scripts/narration.mjs --force  (all lines)
//   node scripts/narration.mjs --dry                       (print the spoken text, no API calls)
//
// One clip per on-screen instruction (scene instruction, install step, stall-demo step) in each language:
// English: "sheela" (Indian accent) · Gujarati: "sandy" (female polyglot voice).
// Narakeet returns MP3; each clip is re-encoded with ffmpeg to Ogg Opus 64 kbps (about 40 % of the MP3; must come out
// smaller) and to AAC .m4a 64 kbps for Safari / iPhone / iPad. Clips go to public/audio/<lang>/<id>.ogg and src/narration.json records the text each clip was made from,
// so a clip is regenerated only when its wording changes. The API key is read from the environment only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DICTIONARY } from '../src/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VOICES = { en: 'sheela', gu: 'sandy' };
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry'), FORCE = args.has('--force');
const KEY = process.env.NARAKEET_API_KEY;
if (!DRY && !KEY) { console.error('Set NARAKEET_API_KEY (or use --dry).'); process.exit(1); }

/** Every narrated line: id → [dictionary key, vars]. The id is what the HUD looks up (src/narration.js). */
export function narrationLines() {
  const lines = [];
  const add = (key, vars) => lines.push({ id: vars?.n != null ? `${key}-${vars.n}` : key, key, vars });
  for (let i = 0; i <= 14; i++) add(`s${String(i).padStart(2, '0')}.instr`);
  for (const k of ['ppe', 'ballast', 'structure', 'tilt', 'earth', 'la', 'ajb', 'dcdb', 'inverter', 'acdb', 'meter', 'meas', 'sw', 'done', 'dArray', 'dBoard', 'dOn']) add(`b.${k}`);
  for (let n = 1; n <= 4; n++) add('b.mod', { n });
  for (let n = 1; n <= 2; n++) add('b.str', { n });
  for (let n = 1; n <= 7; n++) add(`demo.${n}`);
  return lines.filter((l) => DICTIONARY[l.key]);
}

const text = (l, lang) => DICTIONARY[l.key][lang === 'gu' ? 1 : 0].replace(/\{(\w+)\}/g, (_, k) => l.vars?.[k] ?? '');

/** Symbols read badly aloud: say them as words. */
function spoken(s, lang) {
  const gu = lang === 'gu';
  return s
    .replace(/≈/g, gu ? ' લગભગ ' : ' about ')
    .replace(/→/g, gu ? ' થી ' : ' to ')
    .replace(/(\d)\s*°\s*(N|ઉ\.)/g, gu ? '$1 ડિગ્રી ઉત્તર' : '$1 degrees north')
    .replace(/(\d)\s*°/g, gu ? '$1 ડિગ્રી' : '$1 degrees')
    .replace(/(\d)\s*kW\b/g, gu ? '$1 કિલોવોટ' : '$1 kilowatt')
    .replace(/(\d)\s*W\b/g, gu ? '$1 વોટ' : '$1 watts')
    .replace(/I[–-]V/g, 'I V')
    .replace(/[‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function tts(str, voice) {
  const res = await fetch(`https://api.narakeet.com/text-to-speech/mp3?voice=${voice}`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'content-type': 'text/plain', accept: 'application/octet-stream' },
    body: str,
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

const manPath = path.join(ROOT, 'src/narration.json');
const manifest = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : {};
let made = 0, kept = 0;
for (const l of narrationLines()) {
  for (const lang of ['en', 'gu']) {
    const say = spoken(text(l, lang), lang);
    const file = path.join(ROOT, 'public/audio', lang, `${l.id}.ogg`);
    if (DRY) { console.log(`${lang} ${l.id}: ${say}`); continue; }
    if (!FORCE && manifest[l.id]?.[lang] === say && fs.existsSync(file)) { kept++; continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const mp3 = `${file}.src.mp3`;
    fs.writeFileSync(mp3, await tts(say, VOICES[lang]));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp3, '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'audio', file]);
    if (fs.statSync(file).size >= fs.statSync(mp3).size) throw new Error(`${file}: Ogg not smaller than its MP3`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp3, '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-movflags', '+faststart', file.replace(/\.ogg$/, '.m4a')]);
    fs.rmSync(mp3);
    (manifest[l.id] ||= {})[lang] = say;
    made++;
    process.stdout.write(`${lang} ${l.id}\n`);
    fs.writeFileSync(manPath, `${JSON.stringify(manifest, null, 1)}\n`);
  }
}
if (!DRY) console.log(`done: ${made} generated, ${kept} unchanged`);
