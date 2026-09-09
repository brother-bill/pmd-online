/**
 * Story i18n validation (doc 14 §3) — every `story.*` key referenced in TS
 * must exist (as a string) in en.json; es/ja gaps only warn (English values
 * at launch is the documented policy, but the KEYS must exist).
 *
 * Also validates the dynamic-variant families that string-scanning can't
 * see (template literals like `story.act1.awakening.reply.${tone}`), and
 * that every choice prompt has its `-opt` option-label subtree.
 *
 * Run: node --experimental-strip-types scripts/validate-story-keys.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

// argv[1] = this script's path — avoids import.meta, which the app tsconfig
// (module preserve/esnext mismatch in the IDE) flags with TS1343
const ROOT = join(dirname(process.argv[1]), '..');
const SRC = join(ROOT, 'src');
const I18N = join(ROOT, 'public', 'i18n');

const errors: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => errors.push(msg);
const warn = (msg: string) => warnings.push(msg);

// ─── collect referenced keys ───

function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path, out);
        else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
    }
    return out;
}

const KEY_RE = /['"`](story\.[a-zA-Z0-9_.$&{}-]+)['"`]/g;
const referenced = new Map<string, string>(); // key → first referencing file
for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf-8');
    for (const match of text.matchAll(KEY_RE)) {
        const key = match[1];
        if (key.includes('${')) continue; // dynamic — covered by VARIANTS below
        if (!referenced.has(key)) referenced.set(key, file.slice(ROOT.length + 1));
    }
}

if (referenced.size === 0) {
    fail('no story.* keys found in src — the scanner regex is probably broken');
}

/**
 * Play Yard personas (doc 26 §4) declare a `keyBase` and every line hangs off
 * it as `${keyBase}.${suffix}` — invisible to the scanner. Read the bases
 * out of the config so a persona added without its lines fails HERE rather
 * than shipping raw keys into Munchlax's mouth.
 */
const PERSONA_FILE = join(SRC, 'app/shared/config/yard-personas.ts');
const PERSONA_SUFFIXES = ['name', 'greet', 'tell', 'win', 'lose', 'draw'];
const personaBases = [
    ...readFileSync(PERSONA_FILE, 'utf-8').matchAll(/keyBase:\s*'([^']+)'/g),
].map(match => match[1]);
if (personaBases.length === 0) {
    fail('no persona keyBase values found in yard-personas.ts — the reader is broken');
}
// A keyBase is a PREFIX, not a key: it resolves to an object, so drop it
// from the scanned set or every persona would report as "missing".
for (const base of personaBases) referenced.delete(base);

// Dynamic families built with template literals, listed by hand:
const VARIANTS = [
    ...['ask', 'wait', 'sit-closer'].map(v => `story.act1.bell.reply.${v}`),
    ...personaBases.flatMap(base => PERSONA_SUFFIXES.map(suffix => `${base}.${suffix}`)),
];
// Choice prompts → their `-opt` option-label subtrees (doc 14 §4):
const CHOICE_OPTIONS: Record<string, string[]> = {
    'story.act1.awakening.anthony': ['yes', 'no'],
    'story.act1.bell.5': ['ask', 'wait', 'sit-closer'],
    'story.act1.bidoof.savings': ['take', 'refuse'],
};

// ─── resolve against the language packs ───

type Tree = { [key: string]: Tree | string };
function resolve(tree: Tree, key: string): unknown {
    let node: unknown = tree;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Tree)[part];
    }
    return node;
}

const packs = new Map<string, Tree>();
for (const lang of ['en', 'es', 'ja']) {
    packs.set(lang, JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf-8')));
}

const allKeys = [
    ...[...referenced.keys()].map(key => ({ key, from: referenced.get(key)! })),
    ...VARIANTS.map(key => ({ key, from: '(dynamic variant list)' })),
    ...Object.entries(CHOICE_OPTIONS).flatMap(([prompt, options]) =>
        options.map(option => ({
            key: `${prompt}-opt.${option}`,
            from: '(choice options)',
        })),
    ),
];

for (const { key, from } of allKeys) {
    const en = resolve(packs.get('en')!, key);
    if (typeof en !== 'string') {
        fail(`${key} missing from en.json (referenced by ${from})`);
        continue;
    }
    for (const lang of ['es', 'ja']) {
        if (typeof resolve(packs.get(lang)!, key) !== 'string') {
            warn(`${key} missing from ${lang}.json`);
        }
    }
}

// ─── report ───

for (const w of warnings) console.warn(`⚠ ${w}`);
if (errors.length > 0) {
    for (const e of errors) console.error(`✖ ${e}`);
    console.error(`\n${errors.length} story-key error(s).`);
    process.exit(1);
}
console.log(`✔ ${allKeys.length} story keys validated (${warnings.length} warnings).`);
