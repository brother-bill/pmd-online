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
/**
 * Kept in step with the unions they mirror by hand: importing the app's
 * services here would drag Angular's DI into a node script. The specs that
 * assert `refusalKey()` for each member are the other half of the guard.
 */
const PLACEMENT_REASONS = [
    'unknown-piece', 'out-of-bounds', 'occupied', 'wall-only-on-wall',
    'not-a-wall-cell', 'needs-surface', 'surface-full', 'outdoors-only',
    'indoors-only', 'bad-rotation', 'slots-full', 'blocks-door',
];
const RESIDENT_REFUSALS = [
    'in-party', 'is-partner', 'house-full', 'already-resident', 'not-found',
];
const DEED_REFUSALS = ['no-next-tier', 'gate-locked', 'not-enough-banked'];
const RESIDENT_MOODS = ['settled', 'restless', 'fond'];
const RESIDENT_LINE_COUNT = 2;
/** doc 22 §4 / home-snapshot.ts HOME_VISIBILITIES — the visit dialog's chips. */
const HOME_VISIBILITIES = ['private', 'friends', 'public'];

/**
 * Furniture ids, read out of the registry's own rows.
 *
 * Deliberately a regex and not an import: `furniture-registry.ts` reaches
 * `dungeon-object-types`/`balance.config` through extensionless specifiers,
 * which `node --experimental-strip-types` cannot resolve (this is why
 * `dungeon-registry.ts` is documented as dependency-free). The row format is
 * the contract, and the floor check below turns a rename of `prop`/
 * `placeholder` into a loud failure rather than a silently empty family.
 */
function furnitureIds(): string[] {
    const source = readFileSync(
        join(SRC, 'app', 'shared', 'config', 'furniture-registry.ts'),
        'utf-8',
    );
    const ids = [...source.matchAll(/\b(?:prop|placeholder)\(\s*'([a-z0-9_]+)'/g)].map(m => m[1]);
    if (ids.length < 40) {
        fail(
            `furniture-registry.ts yielded only ${ids.length} ids — the row scanner is stale ` +
                '(did prop()/placeholder() get renamed?)',
        );
    }
    return ids;
}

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

// Dynamic families built with template literals, listed by hand:
const VARIANTS = [
    ...['ask', 'wait', 'sit-closer'].map(v => `story.act1.bell.reply.${v}`),
    // Home building (doc 22). Listing these by hand is the point: a new
    // furniture piece, placement rule or resident mood cannot ship without
    // its line, because the family is enumerated here and checked below.
    ...furnitureIds().map(id => `story.home.furniture.${id}`),
    ...['floor', 'rug', 'object', 'wall', 'surface'].map(l => `story.home.layer.${l}`),
    ...['cursor', 'palette', 'swatches'].map(t => `story.home.editor.tab.${t}`),
    ...['wall', 'floor'].map(s => `story.home.editor.section.${s}`),
    ...['main', 'ext', 'yard'].map(r => `story.home.room.${r}`),
    ...PLACEMENT_REASONS.map(r => `story.home.editor.blocked.${r}`),
    ...RESIDENT_REFUSALS.map(r => `story.home.residents.refused.${r}`),
    ...DEED_REFUSALS.map(r => `story.home.deed.refused.${r}`),
    ...[1, 2, 3, 4].map(t => `story.home.persian.tier${t}.buy`),
    // Visiting (doc 22 §6): the visibility chips and their announcements are
    // built from the union, so both families are enumerated here.
    ...HOME_VISIBILITIES.map(v => `story.home.visit.visibility.${v}`),
    ...HOME_VISIBILITIES.map(v => `story.home.visit.visibility.set.${v}`),
    ...RESIDENT_MOODS.flatMap(mood =>
        Array.from({ length: RESIDENT_LINE_COUNT }, (_, i) => `story.home.resident.${mood}.${i + 1}`),
    ),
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
