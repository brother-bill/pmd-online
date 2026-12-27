/**
 * Story i18n validation (doc 14 §3) — every `story.*`, `dungeon.log.*` and
 * `transfer.*` key referenced in TS must exist (as a string) in en.json;
 * es/ja gaps only warn (English values at launch is the documented policy,
 * but the KEYS must exist).
 *
 * `dungeon.log.*` is the combat log (doc 30 §1.7). It is scanned by the same
 * pass and for the same reason: the log store carries a key, the HUD resolves
 * it at render, and a key with no row renders as itself — so the failure has
 * to land HERE rather than as `dungeon.log.combat.fainted` in a player's
 * scrollback.
 *
 * Also validates the dynamic-variant families that string-scanning can't
 * see (template literals like `story.act1.awakening.reply.${tone}`), and
 * that every choice prompt has its `-opt` option-label subtree.
 *
 * Run: node --experimental-strip-types scripts/validate-story-keys.ts
 *
 * CI does not run this script; the unit suite runs `src/app/i18n-keys.spec.ts`,
 * which covers every en.json namespace, imports the registries and unions
 * these lists copy by hand, and fails on a template-built key family it has
 * not been told about. Keep both green; that spec is the one that gates.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
    STORY_MARKS,
    storyMarkupCounts,
    storyMarkupProblems,
} from '../src/app/features/story/ui/dialog/story-text-dialog/story-markup.ts';
/**
 * Kept in step with the unions they mirror by hand: importing the app's
 * services here would drag Angular's DI into a node script. The specs that
 * assert `refusalKey()` for each member are the other half of the guard.
 */
const PLACEMENT_REASONS = [
    'unknown-piece', 'out-of-bounds', 'occupied', 'wall-only-on-wall',
    'not-a-wall-cell', 'needs-surface', 'surface-full', 'outdoors-only',
    'indoors-only', 'yard-only', 'bad-rotation', 'slots-full', 'blocks-door',
    // doc 33 §3 W5a: the yard's grid says here, the terrain says no.
    'not-your-ground',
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
 * doc 31 §2.1 / flower-genetics.ts — the garden's colour and stage unions.
 * Kept in step with them by hand for the reason at the top of this file:
 * importing the app's config here would drag its extensionless relative
 * imports into a node script that cannot resolve them. `flower-genetics.spec.ts`
 * is the other half of the guard. The SPECIES are not listed here: they are
 * rows in `flower-species.config.ts`, read by `flowerSpeciesRows()` below.
 */
const FLOWER_COLOURS = [
    'white', 'yellow', 'red', 'orange', 'gold', 'purple', 'blue', 'black',
];
const FLOWER_STAGES = ['seed', 'sprout', 'bud', 'bloom', 'wilted'];
/** doc 30 §1.5 / ally-tactics.ts ALLY_TACTICS — the ground menu's order list. */
const ALLY_TACTICS = [
    'together', 'go-after-foes', 'avoid-front', 'get-away',
    'wait-there', 'avoid-trouble', 'group-safety',
];
/** doc 30 §1.5 / leader-switch.ts LeaderSwitchRefusal — why a swap was declined. */
const LEADER_SWITCH_REFUSALS = [
    'no-run', 'not-your-turn', 'unknown-ally', 'ally-down', 'foe-adjacent', 'locked',
];
/**
 * pmd-types.ts PMDMoveRange / PMDMoveTarget and @pkmn's MoveCategory: the
 * move-details panel's range, target and category words.
 */
const MOVE_RANGES = [
    'front-1', 'front-1-wide', 'front-2', 'front-area', 'front-10',
    'front-10-piercing', 'front-endlessly', 'around-1', 'around-2', 'room', 'floor', 'self',
];
const MOVE_TARGETS = ['enemy', 'ally', 'party', 'allies-only', 'all', 'self'];
const MOVE_CATEGORIES = ['Physical', 'Special', 'Status'];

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

/**
 * Flower species and their Wild rows, read out of `flower-species.config.ts`
 * (doc 31 §2.4: a species is a table row). A regex for `furnitureIds`'
 * reason. The row format is the contract: each row's `id:` and `wildRow:`
 * lines, and a count mismatch between them is a loud failure.
 */
function flowerSpeciesRows(): { ids: string[]; wildRows: string[] } {
    const source = readFileSync(join(SRC, 'app', 'shared', 'config', 'flower-species.config.ts'), 'utf-8');
    const ids = [...source.matchAll(/^\s+id: '([a-z0-9_]+)',$/gm)].map(m => m[1]);
    const wildRows = [...source.matchAll(/^\s+wildRow: '([a-z0-9_]+)',$/gm)].map(m => m[1]);
    if (ids.length < 5 || wildRows.length !== ids.length) {
        fail(
            `flower-species.config.ts yielded ${ids.length} species and ${wildRows.length} Wild rows — ` +
                'the row scanner is stale (did `id:` or `wildRow:` change shape?)',
        );
    }
    return { ids, wildRows };
}

/**
 * Emote ids, read out of the registry's own rows (doc 23 §11).
 *
 * A regex and not an import, for `furnitureIds`' reason: `emote-registry.ts`
 * reaches balance.config / dojo.config / flower-genetics through
 * extensionless specifiers that `--experimental-strip-types` cannot resolve.
 *
 * This family is why the check exists at all. `emoteNameKey()` builds
 * `story.emote.<kind>.<slug>` at runtime, so the string scanner sees NO
 * literal for any of them — without this, a new registry row could ship with
 * no name in any locale and every gate would stay green while the wheel
 * showed a raw key.
 */
function emoteIds(): string[] {
    const source = readFileSync(
        join(SRC, 'app', 'shared', 'config', 'emotes', 'emote-registry.ts'),
        'utf-8',
    );
    const body = source.slice(source.indexOf('export const EMOTE_REGISTRY'));
    const ids = [...body.matchAll(/\n    (emoji|anim|portrait)\(\s*'([a-z0-9-]+)'/g)].map(
        m => `${m[1]}.${m[2]}`,
    );
    if (ids.length < 20) {
        fail(
            `emote-registry.ts yielded only ${ids.length} ids — the row scanner is stale ` +
                '(did emoji()/anim()/portrait() get renamed?)',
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
const FLOWER_ROWS = flowerSpeciesRows();

// ─── collect referenced keys ───

/**
 * Every file a key can be written in: `.ts` for the inline templates and the
 * services, and `.html` for the components with an external one.
 *
 * `.html` was added when the wiki's comment section (owner, 2026-09-21)
 * became the first template outside a `.ts` file to name a `story.*` key —
 * until then every one of them lived in a `template:` literal, so the
 * extension nobody scanned was also the extension nobody used. A key only a
 * template names is exactly the key this pass exists for: nothing else would
 * have noticed it missing from es/ja until it rendered as itself.
 */
function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path, out);
        else if (name.endsWith('.html')) out.push(path);
        else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
    }
    return out;
}

/**
 * `transfer.*` is the travelling-Pokémon copy (doc 46) — not story text, so
 * it has its own namespace, but it fails the same way when a key is missing
 * (the UI prints the key), so it is checked by the same pass.
 */
const KEY_RE = /['"`]((?:story|dungeon\.log|transfer)\.[a-zA-Z0-9_.$&{}-]+)['"`]/g;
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
if (![...referenced.keys()].some(key => key.startsWith('dungeon.log.'))) {
    fail('no dungeon.log.* keys found in src — the combat log scanner is broken');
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

// The scene editor (doc 90 §4, PS-8) names its keys off this prefix (`K` in
// editor-outline.ts and the editor dialog), the same shape as a keyBase:
// a subtree root, not a key. editor-choices.spec.ts walks every key the
// editor builds from it, in all three packs.
referenced.delete('story.playerStories.editor');
// The template shelf (doc 90 §5, PS-9) names its keys off its own prefix
// (`K` in lib/templates.ts); templates.spec.ts builds every template and
// holds each key it names to en.json.
referenced.delete('story.playerStories.templates');
// The story importer (doc 90 §7, PS-10) names its keys off its own prefix
// (`I` in the import dialog); pack-file.spec.ts resolves every key it
// builds, in all three packs.
referenced.delete('story.playerStories.import');

/**
 * Rock-paper-scissors opponents (doc 21 §4) — same shape, same reason: the
 * dialog builds every line as `${keyBase}.${suffix}`, so an opponent added
 * to `rps-opponents.ts` without their voice fails HERE rather than putting
 * a raw key in an NPC's mouth. The suffix list mirrors RPS_LINE_SUFFIXES.
 */
const RPS_FILE = join(SRC, 'app/shared/config/town/rps-opponents.ts');
const RPS_SUFFIXES = [
    'name', 'greet', 'tell', 'taunt',
    'round-win', 'round-loss', 'round-draw',
    'set-win', 'set-loss', 'again',
];
const rpsBases = [...readFileSync(RPS_FILE, 'utf-8').matchAll(/keyBase:\s*'([^']+)'/g)].map(
    match => match[1],
);
if (rpsBases.length === 0) {
    fail('no opponent keyBase values found in rps-opponents.ts — the reader is broken');
}
for (const base of rpsBases) referenced.delete(base);

/**
 * Daily hub visitors (doc 20 §8) work the same way: one `keyBase` per pool
 * species, three lines hanging off it. The pool itself lives in
 * @singularity/pmd-contracts (api-time draws from the same table), so the
 * table read here is the CLIENT's persona list — `daily-visitor.spec.ts` is
 * the other half of the guard and holds it to the pool.
 */
const VISITOR_FILE = join(SRC, 'app/shared/config/town/daily-visitor.ts');
const VISITOR_SUFFIXES = ['greet', 'want', 'opinion'];
const visitorBases = [
    ...readFileSync(VISITOR_FILE, 'utf-8').matchAll(/keyBase:\s*'([^']+)'/g),
].map(match => match[1]);
if (visitorBases.length < 20) {
    fail(
        `daily-visitor.ts yielded only ${visitorBases.length} visitor keyBase values — ` +
            'the reader is stale (did the persona row format change?)',
    );
}
for (const base of visitorBases) referenced.delete(base);

/**
 * doc 30 §1.7 — the combat log's two template-literal families.
 *
 * `statLabel()` (combat-resolver) builds `dungeon.log.stat.name.<slug>` from
 * whichever stage scale the caller used, and `weatherFlavorKey()`
 * (dungeon.scene) builds `dungeon.log.weather.flavor.<type>` from the
 * floor's weather pool. Neither is visible to the string scanner, so a new
 * stat or weather would ship with the raw key in a player's log.
 */
// `maxHp` joined the list with the bag's item-target picker (2026-09-21):
// it names the stat a Life Seed moves, and `permanent-stat` is the one
// caller whose stat union reaches beyond the four combat stages.
const LOG_STAT_SLUGS = [
    'atk', 'def', 'spAtk', 'spDef', 'speed', 'maxHp', 'accuracy', 'evasion',
];
const LOG_WEATHER_FLAVORS = [
    'sunny', 'rain', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog',
];

/**
 * The Status panel's two template-literal families (doc 30 §3.1).
 * `describeStatus()` builds `story.status.state.<StatusType>` and
 * `story.status.weather.<WeatherType>` from the state it is describing, so a
 * status added to the engine without its one-line explanation would render as
 * the raw key in the panel a player opened to understand it.
 *
 * The status list is READ from the union rather than retyped, for the reason
 * `furnitureIds()` reads the registry: a hand-copied list of 35 names is a
 * list that goes stale on the next `| 'newState'`. The floor check is what
 * turns a change to the union's formatting into a loud failure.
 */
function statusTypes(): string[] {
    const source = readFileSync(
        join(SRC, 'app/shared/types/status.ts'),
        'utf-8',
    );
    const block = source.slice(
        source.indexOf('export type StatusType ='),
        source.indexOf('export interface EntityStatus'),
    );
    const types = [...block.matchAll(/\|\s*'([a-zA-Z]+)'/g)].map(match => match[1]);
    if (types.length < 30) {
        fail(
            `shared/types/status.ts yielded only ${types.length} StatusType members — ` +
                'the union reader is stale (did the type move or change shape?)',
        );
    }
    return types;
}

// Dynamic families built with template literals, listed by hand:
const VARIANTS = [
    ...LOG_STAT_SLUGS.map(s => `dungeon.log.stat.name.${s}`),
    ...LOG_WEATHER_FLAVORS.map(w => `dungeon.log.weather.flavor.${w}`),
    // The Status panel (doc 30 §3.1): one line per status, one per weather.
    ...statusTypes().map(t => `story.status.state.${t}`),
    ...LOG_WEATHER_FLAVORS.map(w => `story.status.weather.${w}`),
    // Emotes (doc 23 §11): every registry row's name, plus the wheel's own
    // chrome and the one-line description of each kind.
    ...emoteIds().map(id => `story.emote.${id}`),
    ...[
        'label',
        'empty',
        'hintKeys',
        'hintTouch',
        'hintPicker',
        'pickerLabel',
        'pickerFor',
        'clear',
        'arrange',
        'arrangePick',
    ].map(k => `story.emote.wheel.${k}`),
    ...['ask', 'wait', 'sit-closer'].map(v => `story.act1.bell.reply.${v}`),
    // The Secret Bazaar's five counters (doc 30 §1.3.2): the dialog is one
    // component for all of them and names its copy `story.bazaar.<kind>.*`,
    // so a keeper added to BAZAAR_STALLS without their lines fails HERE.
    ...['heal', 'belly', 'escape', 'wares', 'trade'].flatMap(kind => [
        `story.bazaar.${kind}.title`,
        `story.bazaar.${kind}.lede`,
    ]),
    // Sparring (doc 25 §6): the lobby builds these from the live ruleset,
    // and the Start refusal from whichever check failed. Listing them here
    // is what keeps a ruleset option from shipping without its label.
    ...['1v1', '2v2', 'ffa'].map(v => `story.dojo.rules.mode-${v}`),
    ...['none', 'kit', 'bag'].map(v => `story.dojo.rules.items-${v}`),
    ...['none', 'traps', 'terrain', 'both'].map(v => `story.dojo.rules.hazards-${v}`),
    ...[
        'no-party', 'seats', 'not-ready', 'tickets', 'unattested', 'unsynced', 'seal-unavailable',
        'betting-host',
    ].map(
        v => `story.dojo.lobby.blocked-${v}`,
    ),
    // Guild Register (doc 28): tab/filter/sort/origin labels are built from
    // the enum member, so the scanner can't see them.
    ...['team', 'register'].flatMap(tab => [
        `story.register.tab.${tab}`,
        `story.register.hint.${tab}`,
    ]),
    ...['any', 'registered', 'unregistered'].map(o => `story.register.filter.seal_${o}`),
    // `vault` and `pond` are the Trade Post's and the fishing pond's recruits
    // (missing until 2026-09-27 — src/app/i18n-keys.spec.ts found them).
    ...['quiz', 'partner', 'wild', 'boss', 'raid', 'brobot', 'unfiled', 'vault', 'pond'].map(
        o => `story.register.origin.${o}`,
    ),
    ...[
        'registered-first',
        'recruited-desc',
        'recruited-asc',
        'level-desc',
        'level-asc',
        'species-asc',
        'dex-asc',
    ].map(s => `story.register.sort.${s}`),
    ...['hero', 'partner'].map(r => `story.register.free.refused_${r}`),
    // Marowak Dojo (dojo-config): belts, rulesets, tabs and bout names are
    // all built from ids, so the scanner can't see any of them.
    ...['white', 'yellow', 'orange', 'green', 'blue', 'brown', 'black'].map(
        v => `story.dojo.belt.${v}`,
    ),
    ...['bare', 'pillars', 'hazard', 'tide', 'master'].map(v => `story.dojo.ruleset.${v}`),
    ...['mazes', 'spar', 'belts', 'prizes'].map(v => `story.dojo.tab.${v}`),
    ...['dojo-prize-headband', 'dojo-prize-dummy'].map(v => `story.dojo.prizes.about.${v}`),
    ...[
        'marowak-first',
        'bidoof-gang',
        'magnemite-patrol',
        'kecleon-dispute',
        'team-rascal',
        'team-alakazam',
        'marowak-last',
    ].map(v => `story.dojo.bout.${v}.name`),
    ...personaBases.flatMap(base => PERSONA_SUFFIXES.map(suffix => `${base}.${suffix}`)),
    ...rpsBases.flatMap(base => RPS_SUFFIXES.map(suffix => `${base}.${suffix}`)),
    ...visitorBases.flatMap(base => VISITOR_SUFFIXES.map(suffix => `${base}.${suffix}`)),
    // Home building (doc 22). Listing these by hand is the point: a new
    // furniture piece, placement rule or resident mood cannot ship without
    // its line, because the family is enumerated here and checked below.
    ...furnitureIds().map(id => `story.home.furniture.${id}`),
    ...['floor', 'rug', 'object', 'wall', 'surface'].map(l => `story.home.layer.${l}`),
    ...['palette', 'sets', 'swatches'].map(t => `story.home.editor.tab.${t}`),
    ...['wall', 'floor'].map(s => `story.home.editor.section.${s}`),
    ...['main', 'ext', 'yard'].map(r => `story.home.room.${r}`),
    // The garden (doc 31 §2.1, D4). Species, colours and stages are all
    // built from their unions (`flowerSpeciesKey` and friends), so the
    // scanner sees none of them — and the Ledger page would happily render
    // `story.home.garden.colour.blue` as its own key to a player. Species
    // come off their rows; colours and stages are listed by hand for the same
    // reason the furniture ids are. A new species or a ninth colour cannot
    // ship without a name.
    ...FLOWER_ROWS.ids.map(s => `story.home.garden.species.${s}`),
    ...FLOWER_COLOURS.map(c => `story.home.garden.colour.${c}`),
    ...FLOWER_STAGES.map(s => `story.home.garden.stage.${s}`),
    // The Wild variants are `animatedProp()` rows, which the furniture
    // scanner deliberately does not match (it reads `prop(`/`placeholder(`),
    // so their display names are enumerated here instead.
    ...FLOWER_ROWS.wildRows.map(row => `story.home.furniture.${row}`),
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
    // Ally tactics + the leader switch (doc 30 §1.5). Both families are
    // built from their unions (`allyTacticLabelKey`, `leaderSwitchRefusalKey`),
    // so the scanner sees neither — enumerating them here is what stops a
    // new tactic or a new refusal shipping without its line.
    ...ALLY_TACTICS.flatMap(t => [
        `story.party.tactics.${t}.label`,
        `story.party.tactics.${t}.hint`,
    ]),
    ...LEADER_SWITCH_REFUSALS.map(r => `story.party.switch.refuse.${r}`),
    // The move-details panel (move-details.component.ts).
    ...MOVE_RANGES.map(r => `story.moveDetails.range.${r}`),
    ...MOVE_TARGETS.map(t => `story.moveDetails.target.${t}`),
    ...MOVE_CATEGORIES.map(c => `story.moveDetails.category.${c}`),
];

// Quick Chat (doc 23): keys are built as `story.quickchat.${group}.${id}`
// and `story.chat.groups.${group}`, so string-scanning can't see them.
// Derive the full family from the config file itself (one source of truth):
// each `id: '...'` group block contributes its `p('...')` phrase rows.
{
    const config = readFileSync(
        join(SRC, 'app', 'features', 'multiplayer', 'config', 'quick-chat.config.ts'),
        'utf-8',
    );
    const groupBlocks = config.split(/\bid:\s*'/).slice(1);
    let sawPhrase = false;
    for (const block of groupBlocks) {
        const group = block.slice(0, block.indexOf("'"));
        VARIANTS.push(`story.chat.groups.${group}`);
        for (const match of block.matchAll(/\bp\('([a-z0-9-]+)'/g)) {
            VARIANTS.push(`story.quickchat.${group}.${match[1]}`);
            sawPhrase = true;
        }
    }
    if (!sawPhrase) {
        fail('quick-chat.config.ts yielded no phrases — the extractor regex is broken');
    }
}
// ─── config-module keyBase families (doc 20 §9) ───
//
// Town features and board notices build their keys from config `keyBase`
// values, so the literal scanner above never sees them. Scrape the config
// modules for the bases and expand the documented suffix families here.
// (Importing the modules would be nicer, but app source uses extensionless
// relative imports, which node --experimental-strip-types can't resolve.)

const KEYBASE_RE = /keyBase:\s*'(story\.[a-z0-9_.-]+)'/g;
const STATION_RE = /station:\s*'([a-z0-9-]+)'/g;

function scrape(path: string, re: RegExp): string[] {
    const text = readFileSync(join(SRC, path), 'utf-8');
    return [...text.matchAll(re)].map(m => m[1]);
}

const CONFIG_KEYS: { key: string; from: string }[] = [];

// town-features.ts: every feature has .name/.hint/.open/.notice; stationed
// features (station value === feature id) add .closed and .soon.
{
    const file = 'app/shared/config/town/town-features.ts';
    const bases = scrape(file, KEYBASE_RE);
    const stationed = new Set(scrape(file, STATION_RE));
    if (bases.length === 0) fail(`${file}: no keyBase values found — scraper broken?`);
    for (const base of bases) {
        const id = base.split('.').pop()!;
        const suffixes = ['name', 'hint', 'open', 'notice'];
        if (stationed.has(id)) suffixes.push('closed', 'soon');
        for (const suffix of suffixes) {
            CONFIG_KEYS.push({ key: `${base}.${suffix}`, from: file });
        }
    }
}

// hub-chatter.ts (doc 20 §5): the ambient layer is entirely keyBase-built —
// every cast member has `${keyBase}.name` and every chatter entry has
// `${keyBase}.1 … .${lines}`. Without this block the whole town is invisible
// to CI, which is exactly the failure doc 20 §9 warns about.
{
    const file = 'app/shared/config/town/hub-chatter.ts';
    const text = readFileSync(join(SRC, file), 'utf-8');

    const castBases = [...text.matchAll(/keyBase:\s*'(story\.cast\.[a-z0-9-]+)'/g)].map(
        m => m[1],
    );
    if (castBases.length === 0) fail(`${file}: no cast keyBase values found — scraper broken?`);
    for (const base of castBases) CONFIG_KEYS.push({ key: `${base}.name`, from: file });

    // `keyBase` and `lines` are adjacent rows of the same literal, and the
    // count is what says how many lines must exist — reading them as a pair
    // is what makes "entry added, lines forgotten" fail here.
    const entries = [
        ...text.matchAll(/keyBase:\s*'(story\.chatter\.[a-z0-9-]+)',\s*\n\s*lines:\s*(\d+)/g),
    ];
    if (entries.length === 0) {
        fail(`${file}: no chatter keyBase/lines pairs found — scraper broken?`);
    }
    for (const [, base, count] of entries) {
        for (let i = 1; i <= Number(count); i++) {
            CONFIG_KEYS.push({ key: `${base}.${i}`, from: file });
        }
    }
}

// regions.config.ts: a story road (doc 71 §16.3, `STORY_ROADS`) renders
// `${keyBase}.name` and `${keyBase}.blurb`. Only the `story.*` bases are the
// story's; the regions' own `dungeon_select.*` bases are not scanned here.
{
    const file = 'app/shared/config/regions/regions.config.ts';
    const bases = scrape(file, /keyBase:\s*'(story\.[a-z0-9.-]+)'/g);
    if (bases.length === 0) fail(`${file}: no story road keyBase values found — scraper broken?`);
    for (const base of bases) {
        for (const suffix of ['name', 'blurb']) CONFIG_KEYS.push({ key: `${base}.${suffix}`, from: file });
    }
}

// board-notices.ts: every notice renders `${keyBase}.notice`.
{
    const file = 'app/features/town/config/board-notices.ts';
    const bases = scrape(file, KEYBASE_RE);
    if (bases.length === 0) fail(`${file}: no keyBase values found — scraper broken?`);
    for (const base of bases) {
        CONFIG_KEYS.push({ key: `${base}.notice`, from: file });
    }
    // A notice's button (doc 70 item 15) names its label key outright; no
    // shipped notice need carry one, so an empty read is not a failure.
    for (const key of scrape(file, /labelKey:\s*'(story\.[a-z0-9_.-]+)'/g)) {
        CONFIG_KEYS.push({ key, from: file });
    }
}

// restaurant-quests.config.ts (doc 45 §16.4, R14): Spinda's board builds its
// wording from the config's ids (`restaurant-summary.model.ts`'s questKey /
// milestoneKey / accessoryKey / cosmeticKey / slotKey), so a quest, a
// milestone, an accessory or a café cosmetic added without its row fails HERE.
{
    const file = 'app/features/restaurant/config/restaurant-quests.config.ts';
    const text = readFileSync(join(SRC, file), 'utf-8');
    const ids = (re: RegExp) => [...text.matchAll(re)].map(m => m[1]);
    const quests = ids(/\{ id: '([a-z0-9_]+)', measure:/g);
    const milestones = ids(/\{ id: '([a-z0-9_]+)', furniture:/g);
    const cosmetics = ids(/\{ id: '([a-z0-9_]+)', slot:/g);
    const slots = [...new Set(ids(/slot: '([a-z]+)'/g))];
    const accessories = [
        ...new Set([...text.matchAll(/accessories: \[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map(a => a[1]))),
    ];
    if (quests.length === 0 || milestones.length === 0 || cosmetics.length === 0 || accessories.length === 0) {
        fail(`${file}: a quest / milestone / cosmetic / accessory list read empty — scraper broken?`);
    }
    for (const id of quests) CONFIG_KEYS.push({ key: `story.restaurant.quest.${id}`, from: file });
    for (const id of milestones) CONFIG_KEYS.push({ key: `story.restaurant.reward.${id}`, from: file });
    for (const id of accessories) CONFIG_KEYS.push({ key: `story.restaurant.reward.accessory.${id}`, from: file });
    for (const id of cosmetics) CONFIG_KEYS.push({ key: `story.restaurant.cosmetic.${id}`, from: file });
    for (const slot of slots) CONFIG_KEYS.push({ key: `story.restaurant.cosmetic.slot.${slot}`, from: file });
}

// The bases themselves are subtree roots, not leaf keys — the literal
// scanner above will have picked them up as `story.*` strings; drop them.
for (const { key } of CONFIG_KEYS) {
    referenced.delete(key.slice(0, key.lastIndexOf('.')));
}
// Choice prompts → their `-opt` option-label subtrees (doc 14 §4):
const CHOICE_OPTIONS: Record<string, string[]> = {
    'story.square.townsfolk.anthony-hater.1': ['no', 'yes'],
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
    ...CONFIG_KEYS,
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

// ─── inline markup (#5072 R32, story-markup.ts) ───
//
// Every string of every pack, not just the referenced keys: a line the box
// draws can come from any namespace, and a broken tag is a bracket on a
// player's screen. Each line's tags must balance and never nest, and a
// translation must carry the same marks as its English (a key term marked in
// en and not in ja is a highlight the Japanese player never gets).

function flatten(tree: Tree, prefix = '', out = new Map<string, string>()): Map<string, string> {
    for (const [key, value] of Object.entries(tree)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') out.set(path, value);
        else flatten(value, path, out);
    }
    return out;
}

const flatPacks = new Map([...packs].map(([lang, tree]) => [lang, flatten(tree)]));
const marksOf = (text: string) =>
    STORY_MARKS.map(mark => `${mark}×${storyMarkupCounts(text)[mark]}`).join(' ');
let markedLines = 0;
for (const [lang, flat] of flatPacks) {
    for (const [key, text] of flat) {
        for (const problem of storyMarkupProblems(text)) fail(`${lang}.json ${key}: ${problem}`);
        if (lang === 'en' && marksOf(text) !== marksOf('')) markedLines++;
    }
}
for (const [key, en] of flatPacks.get('en')!) {
    for (const lang of ['es', 'ja']) {
        const other = flatPacks.get(lang)!.get(key);
        if (other !== undefined && marksOf(other) !== marksOf(en)) {
            fail(`${key}: ${lang}.json marks ${marksOf(other)}, en.json marks ${marksOf(en)}`);
        }
    }
}
if (markedLines === 0) fail('no en.json line carries a markup tag — the markup scan is reading nothing');

// ─── report ───

for (const w of warnings) console.warn(`⚠ ${w}`);
if (errors.length > 0) {
    for (const e of errors) console.error(`✖ ${e}`);
    console.error(`\n${errors.length} story-key error(s).`);
    process.exit(1);
}
console.log(`✔ ${allKeys.length} story keys validated (${warnings.length} warnings).`);
