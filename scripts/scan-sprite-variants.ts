/**
 * Sprite variant scan (2026-12-15, from the Lycanroc report #6646): every
 * form SpriteCollab has art for, per dex number, beside the @pkmn forme it
 * is and whether the game can hand a player one.
 *
 * Read with docs/variant-scan-2026-12.md, which this script's output fed.
 * Two halves:
 *  - the ART: tracker.json at the commit the CDN was built from (the same
 *    read as generate-portrait-forms.ts, through lib/spritecollab-tracker.ts):
 *    each named form's portrait and sprite phase (0 incomplete, 1 exists,
 *    2 full), its emotion and animation counts, its shiny and female
 *    variants, and the base form's female sprite;
 *  - the GAME: which of those formes any source of Pokémon in the game
 *    names. It reads the generated tables the game ships as TEXT (each a
 *    list of species names), so it runs under --experimental-strip-types
 *    with no app import. A forme no source names is one a player cannot get.
 *
 * Run:
 *   node --experimental-strip-types scripts/scan-sprite-variants.ts [--tracker <file>] [--json]
 * `--tracker` reads a saved tracker.json instead of fetching it (offline,
 * and the same bytes give the same report); `SPRITECOLLAB_COMMIT` pins the
 * commit as for the generator. Output is sorted, so two runs over one
 * tracker print the same thing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';
import {
    allFormes,
    BASE_FORM,
    FEMALE,
    fetchTracker,
    PLAIN,
    SHINY,
    trackerCommit,
    trackerUrl,
    variantFor,
    type Forme,
    type Tracker,
    type TrackerNode,
} from './lib/spritecollab-tracker.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Arguments ───────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const trackerArg = args.includes('--tracker') ? args[args.indexOf('--tracker') + 1] : undefined;
const asJson = args.includes('--json');

const commit = trackerArg
    ? process.env['SPRITECOLLAB_COMMIT'] ?? 'local file'
    : await trackerCommit();
const tracker: Tracker = trackerArg
    ? (JSON.parse(readFileSync(trackerArg, 'utf8')) as Tracker)
    : await fetchTracker(commit);

// ── The art ─────────────────────────────────────────────────────────────

/** How a form would come into the game: the report's groups. */
type Group =
    | 'regional'
    | 'branch-evolution'
    | 'inherited-evolution'
    | 'gender'
    | 'cosmetic'
    | 'variant'
    | 'event'
    | 'held-item'
    | 'form-change'
    | 'battle-only'
    | 'mega'
    | 'gmax'
    | 'totem'
    | 'not-in-dex'
    | 'fan-art';

/** One drawing of a node: its phase and how many files it has. */
interface Art {
    /** 0 incomplete, 1 exists, 2 full. */
    phase: number;
    files: number;
}

/** One SpriteCollab form of one dex number, with the formes it is. */
interface FormRow {
    num: number;
    /** SpriteCollab's species name ('Lycanroc'). */
    species: string;
    /** SpriteCollab's form number ('0001'), or '0000/0000/0002' for the base female. */
    form: string;
    /** SpriteCollab's form name ('Midnight', 'Female'). */
    name: string;
    /** False for SpriteCollab's own forms (Altcolor, Cutscene, Alternate...). */
    canon: boolean;
    portrait: Art;
    sprite: Art;
    shinySprite: number;
    femaleSprite: number;
    /** The @pkmn formes drawn with it ('Lycanroc-Midnight'), dex order. */
    formes: string[];
    group: Group;
}

const art = (node: TrackerNode | undefined, kind: 'portrait' | 'sprite'): Art => ({
    phase: node?.[`${kind}_complete`] ?? 0,
    files: Object.keys(node?.[`${kind}_files`] ?? {}).length,
});

/** The female sprite under a form (or under the base form's plain and shiny coats). */
function femalePhase(form: TrackerNode | undefined): number {
    return Math.max(
        form?.subgroups?.[PLAIN]?.subgroups?.[FEMALE]?.sprite_complete ?? 0,
        form?.subgroups?.[FEMALE]?.sprite_complete ?? 0,
        form?.subgroups?.[SHINY]?.subgroups?.[FEMALE]?.sprite_complete ?? 0,
    );
}

const formeName = (forme: Forme) => `${forme.baseSpecies}-${forme.forme}`;

/** Every @pkmn forme by the tracker variant it is drawn with ('745/0001'). */
const formesByVariant = new Map<string, Forme[]>();
for (const forme of allFormes()) {
    const variant = variantFor(tracker, forme);
    if (!variant) continue;
    const key = `${forme.num}/${variant}`;
    const known = formesByVariant.get(key) ?? [];
    // Burmy-Sandy is in the dex twice, as a forme and as a cosmetic forme: keep the forme.
    if (!known.some(other => formeName(other) === formeName(forme)))
        formesByVariant.set(key, [...known, forme]);
}

/** The dex entry of a forme, or undefined for a cosmetic one the dex does not resolve. */
function dexOf(forme: Forme) {
    const species = Dex.species.get(formeName(forme));
    return species.exists && species.forme === forme.forme ? species : undefined;
}

/**
 * Formes the main series only ever handed out at an event, a promotion or in
 * one game's story (a costume, a cap, a one-off), named by the dex's
 * spelling. Set by hand: the dex has no field for it.
 */
const EVENT_FORMES: ReadonlySet<string> = new Set([
    'Pichu-Spiky-eared',
    'Floette-Eternal',
    'Greninja-Bond',
    'Magearna-Original',
    'Zarude-Dada',
]);

/** The group of one @pkmn forme: how it would come into the game. */
function groupOf(forme: Forme): Group {
    const species = dexOf(forme);
    const name = forme.forme;
    if (/^(Mega|Primal)/.test(name)) return 'mega';
    if (/(^|-)(Gmax|Eternamax)$/.test(name)) return 'gmax';
    if (/-Totem$/.test(name)) return 'totem';
    // Pikachu's caps and Cosplay costumes, and the dex's other one-offs.
    if (forme.baseSpecies === 'Pikachu' || EVENT_FORMES.has(formeName(forme))) return 'event';
    // A family the dex calls cosmetic (Vivillon) keeps its odd real forme there too (Vivillon-Fancy).
    if (forme.cosmetic || !species || Dex.species.get(forme.baseSpecies).cosmeticFormes?.length)
        return 'cosmetic';
    if (species.isNonstandard && species.isNonstandard !== 'Past') return 'not-in-dex';
    const region = name.split('-')[0];
    if (
        ['Alola', 'Galar', 'Hisui', 'Paldea'].includes(region) &&
        !species.battleOnly &&
        forme.baseSpecies !== 'Pikachu'
    ) {
        return 'regional';
    }
    if (forme.female) return 'gender';
    if (species.requiredItem || species.requiredItems?.length) return 'held-item';
    if (species.battleOnly) return 'battle-only';
    if (species.changesFrom) return 'form-change';
    if (species.prevo)
        return species.prevo.includes('-') ? 'inherited-evolution' : 'branch-evolution';
    return 'variant';
}

/** The group of a row: its first forme's, or what a form with no forme is. */
function rowGroup(name: string, canon: boolean, formes: Forme[]): Group {
    if (formes.length) return groupOf(formes[0]);
    if (!canon) return 'fan-art';
    if (/Gigantamax|Eternamax/.test(name)) return 'gmax';
    if (/^Mega/.test(name)) return 'mega';
    return 'not-in-dex';
}

const rows: FormRow[] = [];
for (const [id, node] of Object.entries(tracker).sort(([a], [b]) => a.localeCompare(b))) {
    const num = Number(id);
    if (!(num >= 1 && num <= 1025)) continue;
    // The base form's female, the one variant of the base form with art of its own.
    const baseFemale = femalePhase(node.subgroups?.[BASE_FORM]);
    if (baseFemale > 0) {
        const female = formesByVariant.get(`${num}/${BASE_FORM}/${PLAIN}/${FEMALE}`) ?? [];
        rows.push({
            num,
            species: node.name,
            form: `${BASE_FORM}/${PLAIN}/${FEMALE}`,
            name: 'Female',
            canon: true,
            portrait: art(
                node.subgroups?.[BASE_FORM]?.subgroups?.[PLAIN]?.subgroups?.[FEMALE],
                'portrait',
            ),
            sprite: art(
                node.subgroups?.[BASE_FORM]?.subgroups?.[PLAIN]?.subgroups?.[FEMALE],
                'sprite',
            ),
            shinySprite:
                node.subgroups?.[BASE_FORM]?.subgroups?.[SHINY]?.subgroups?.[FEMALE]
                    ?.sprite_complete ?? 0,
            femaleSprite: baseFemale,
            formes: female.map(formeName),
            group: 'gender',
        });
    }
    for (const [form, sub] of Object.entries(node.subgroups ?? {}).sort(([a], [b]) =>
        a.localeCompare(b),
    )) {
        if (form === BASE_FORM || !sub.name) continue;
        const formes = formesByVariant.get(`${num}/${form}`) ?? [];
        const canon = sub.canon !== false;
        rows.push({
            num,
            species: node.name,
            form,
            name: sub.name,
            canon,
            portrait: art(sub, 'portrait'),
            sprite: art(sub, 'sprite'),
            shinySprite: sub.subgroups?.[SHINY]?.sprite_complete ?? 0,
            femaleSprite: femalePhase(sub),
            formes: formes.map(formeName),
            group: rowGroup(sub.name, canon, formes),
        });
    }
}

// ── The game ────────────────────────────────────────────────────────────

/**
 * Where a player gets a Pokémon, each a table the game ships, read as
 * text. A forme is in a source when the table names it in quotes
 * ('Raichu-Alola'). `play` sources are normal play; `mode` ones need
 * something outside it (an admin's gift). A missing file is skipped and
 * said so, so a moved table shows up as a source with nothing in it rather
 * than a crash.
 */
const SOURCES: Readonly<Record<string, { path: string; kind: 'play' | 'mode' }>> = {
    // Wild Pokémon by dungeon, the ones a player meets and recruits. The
    // Guild Register's wild pool (acquisition-catalog.generated.ts) is built from it.
    spawns: {
        path: 'src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts',
        kind: 'play',
    },
    // Evolutions to a named forme: Rockruff's hours (`HOUR_EVOLUTIONS`) and the EoS table.
    evolution: { path: 'src/app/features/dungeon/lib/progression/evolution.ts', kind: 'play' },
    'eos evolution': {
        path: 'src/app/features/dungeon/lib/progression/pmd-evolution.generated.ts',
        kind: 'play',
    },
    fishing: { path: 'src/app/features/fishing/config/fishing-pools.generated.ts', kind: 'play' },
    // A forme a move switches a body into in a fight (Relic Song: Meloetta-Pirouette).
    'battle forme': { path: 'src/app/shared/lib/pokemon-data/battle-formes.ts', kind: 'play' },
    // What an admin may gift a player (gift.service.ts).
    'admin gift': {
        path: 'libs/pmd-shared/pmd-contracts/src/gift-catalog.generated.ts',
        kind: 'mode',
    },
};

const sourceText = new Map<string, string>();
const missingSources: string[] = [];
for (const [source, { path }] of Object.entries(SOURCES)) {
    const file = join(APP, path);
    if (existsSync(file)) sourceText.set(source, readFileSync(file, 'utf8'));
    else missingSources.push(`${source} (${path})`);
}

/** The sources that name `forme` in quotes. */
function tableSourcesOf(forme: string): string[] {
    const quoted = [`'${forme}'`, `"${forme}"`];
    return [...sourceText.entries()]
        .filter(([, text]) => quoted.some(q => text.includes(q)))
        .map(([source]) => source);
}

const idOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Minecraft arrivals (`MinecraftTransferService`, PMD Travel), read off the
 * contracts' generated Cobblemon table by its row text. A form whose row is
 * `implemented` arrives AS its catalogue forme when the bucket is exact or
 * mapped, and as the forme an aspect picks (`aspectFormes`: a Vivillon
 * pattern, a Minior core). A `base-only` one arrives as its base species
 * with the form kept in `arrivedAs`, which only the art reads.
 */
const COBBLEMON = 'libs/pmd-shared/pmd-contracts/src/cobblemon-forms.generated.ts';
const minecraftAs = new Map<string, 'minecraft' | 'minecraft (art only)'>();
if (existsSync(join(APP, COBBLEMON))) {
    const row =
        /\{ cobblemonId: "([a-z0-9]+)".*?implemented: (true|false).*?catalogueId: "([a-z0-9]+)", bucket: "([a-z-]+)", aspectFormes: \[(.*?)\] \}/g;
    for (const [, cobblemonId, implemented, catalogueId, bucket, aspects] of readFileSync(
        join(APP, COBBLEMON),
        'utf8',
    ).matchAll(row)) {
        if (implemented !== 'true') continue;
        if (bucket === 'exact' || bucket === 'mapped') minecraftAs.set(catalogueId, 'minecraft');
        for (const [, picked] of aspects.matchAll(/catalogueId: "([a-z0-9]+)"/g))
            minecraftAs.set(picked, 'minecraft');
        if (bucket === 'base-only' && !minecraftAs.has(cobblemonId))
            minecraftAs.set(cobblemonId, 'minecraft (art only)');
    }
} else {
    missingSources.push(`minecraft (${COBBLEMON})`);
}

/**
 * The Luminous Springs' regional evolutions (`regional-evolution.ts`): a
 * usual form evolves into its regional form at that region's Spring
 * (Pikachu → Raichu-Alola), and a regional form into the next one of its
 * own region anywhere (Vulpix-Alola → Ninetales-Alola). The regions with a
 * Spring are read off `REGIONAL_SPRINGS`' rows (`form: 'Alola'`). A usual
 * pre-evolution is taken as reachable: the dex is open in normal play.
 */
const REGIONAL_EVOLUTION = 'src/app/features/dungeon/lib/progression/regional-evolution.ts';
const springRegions = new Set(
    [
        ...readFileSync(join(APP, REGIONAL_EVOLUTION), 'utf8').matchAll(
            /\{ form: '([A-Za-z]+)', regionId:/g,
        ),
    ].map(m => m[1]),
);
function regionOf(name: string): string | null {
    const species = Dex.species.get(name);
    const region = species.forme.split('-')[0];
    const regional =
        species.forme &&
        !species.battleOnly &&
        !/Totem/.test(species.forme) &&
        species.baseSpecies !== 'Pikachu';
    return regional && ['Alola', 'Galar', 'Hisui', 'Paldea'].includes(region) ? region : null;
}

/** How a forme reaches a player: in normal play, only through a mode, or not at all. */
type Status = 'play' | 'mode' | 'none';

interface Reach {
    status: Status;
    sources: string[];
}

const PLAY_SOURCES = new Set(
    Object.entries(SOURCES)
        .filter(([, s]) => s.kind === 'play')
        .map(([name]) => name),
);

/**
 * A Mega a dungeon's leader can turn into (`pmd-mega.ts`): a dex Mega with a
 * stone, or Rayquaza's (Dragon Ascent). Never a roster species: the body
 * changes for the floor and the roster keeps the base.
 */
function megaSource(forme: string): string | null {
    const species = Dex.species.get(forme);
    if (!/^Mega/.test(species.forme) || (species.isNonstandard && species.isNonstandard !== 'Past'))
        return null;
    if (species.requiredItem) return `mega stone (${species.requiredItem}, in a dungeon)`;
    return species.baseSpecies === 'Rayquaza' ? 'Dragon Ascent (in a dungeon)' : null;
}

/** Every source of `forme`: the tables that name it, Minecraft, and evolution into it. */
function reachOf(forme: string, seen: ReadonlySet<string> = new Set()): Reach {
    const sources = tableSourcesOf(forme);
    let play = sources.some(source => PLAY_SOURCES.has(source));
    const mega = megaSource(forme);
    if (mega) {
        sources.push(mega);
        play = true;
    }
    const minecraft = minecraftAs.get(idOf(forme));
    if (minecraft) sources.push(minecraft);
    const species = Dex.species.get(forme);
    const region = regionOf(forme);
    if (region && species.prevo && !seen.has(forme)) {
        const prevoRegion = regionOf(species.prevo);
        if (!prevoRegion && springRegions.has(region)) {
            sources.push(`spring (${species.prevo})`);
            play = true;
        } else if (prevoRegion === region) {
            const prevo = reachOf(species.prevo, new Set([...seen, forme]));
            if (prevo.status === 'play') {
                sources.push(`evolution (${species.prevo})`);
                play = true;
            } else if (prevo.status === 'mode') {
                sources.push(`evolution (${species.prevo}, itself mode only)`);
            }
        }
    }
    const status: Status = play ? 'play' : sources.length ? 'mode' : 'none';
    return { status, sources };
}

/**
 * What the CDN carries, from the committed fixture `pnpm emit:sprite-sets`
 * writes off every sprite manifest (src/testing/fixtures/sprite-sets.json):
 * per dex directory, the variants by key and the core animations each lacks.
 */
interface SpriteSetsFixture {
    sprites: Record<string, { variants: Record<string, string>; gaps?: Record<string, string[]> }>;
}
const SPRITE_SETS = 'src/testing/fixtures/sprite-sets.json';
const spriteSets = JSON.parse(readFileSync(join(APP, SPRITE_SETS), 'utf8')) as SpriteSetsFixture;

/** 'yes', 'gaps: Walk, Sleep' (core animations it lacks) or 'no' for a variant on the CDN. */
function onCdn(num: number, form: string): string {
    const entry = spriteSets.sprites[String(num).padStart(4, '0')];
    if (!entry || !(form in entry.variants)) return 'no';
    const gaps = entry.gaps?.[form];
    return gaps?.length ? `gaps: ${gaps.join(', ')}` : 'yes';
}

/**
 * Where a forme's starting moves come from in game (`getDefaultMoveset`,
 * which reads `levelUpLearnset`): 'own' when @pkmn has level-up moves under
 * the forme's own id, 'base' when it has none and its base species
 * (`changesFrom`, else `baseSpecies`) has some, as Rotom-Wash reads Rotom's,
 * else 'tackle': the game starts it on Tackle alone. The Explorers of Sky
 * table this used to check first was deleted in #6785 part 5.
 */
function hasLevelUpMoves(learnset: Record<string, string[]> | undefined): boolean {
    return Object.values(learnset ?? {}).some(sources => sources.some(source => /^\dL\d+$/.test(source)));
}
async function learnsetOf(forme: string): Promise<'own' | 'base' | 'tackle'> {
    if (hasLevelUpMoves((await Dex.learnsets.get(idOf(forme)))?.learnset)) return 'own';
    const species = Dex.species.get(forme);
    const base = species.changesFrom ?? species.baseSpecies;
    if (base && base !== species.name && hasLevelUpMoves((await Dex.learnsets.get(idOf(base)))?.learnset))
        return 'base';
    return 'tackle';
}

interface ScannedForme {
    name: string;
    status: Status;
    sources: string[];
    /** Where its starting moves come from (`learnsetOf`). */
    moves: 'own' | 'base' | 'tackle';
}

interface ScannedRow extends Omit<FormRow, 'formes'> {
    /** Whether the CDN's sprite manifest carries the variant ('yes', 'gaps: ...', 'no'). */
    cdn: string;
    formes: ScannedForme[];
}

const scanned: ScannedRow[] = [];
for (const row of rows) {
    const formes: ScannedForme[] = [];
    for (const name of row.formes)
        formes.push({ name, ...reachOf(name), moves: await learnsetOf(name) });
    scanned.push({ ...row, cdn: onCdn(row.num, row.form), formes });
}

// ── Output ──────────────────────────────────────────────────────────────

/** The row's best status over its formes, or '—' for a form no forme is drawn with. */
const rowStatus = (row: ScannedRow): Status | '—' =>
    !row.formes.length
        ? '—'
        : (['play', 'mode', 'none'] as const).find(s => row.formes.some(f => f.status === s))!;

if (asJson) {
    console.log(
        JSON.stringify(
            {
                commit,
                source: trackerArg ? null : trackerUrl(commit),
                missingSources,
                rows: scanned,
            },
            null,
            1,
        ),
    );
} else {
    const phase = (a: Art) =>
        a.phase === 0
            ? a.files
                ? `partial (${a.files})`
                : '—'
            : `${['', 'exists', 'full'][a.phase]} (${a.files})`;
    const yes = (p: number) => (p > 0 ? 'yes' : '—');
    console.log(`# Sprite variant scan — SpriteCollab ${commit}\n`);
    if (missingSources.length) console.log(`Sources not found: ${missingSources.join(', ')}\n`);
    const groups = [...new Set(scanned.map(row => row.group))].sort();
    console.log(
        '| group | forms | sprite in tracker | sprite on CDN | no @pkmn forme | in play | mode only | not reachable | a forme starts on Tackle |',
    );
    console.log('|---|---|---|---|---|---|---|---|---|');
    for (const group of groups) {
        const inGroup = scanned.filter(row => row.group === group);
        const count = (test: (row: ScannedRow) => boolean) => inGroup.filter(test).length;
        console.log(
            `| ${group} | ${inGroup.length} | ${count(r => r.sprite.phase > 0)} | ${count(
                r => r.cdn !== 'no',
            )} | ${count(r => !r.formes.length)} | ${count(r => rowStatus(r) === 'play')} | ${count(
                r => rowStatus(r) === 'mode',
            )} | ${count(r => rowStatus(r) === 'none')} | ${count(r =>
                r.formes.some(f => f.moves === 'tackle'),
            )} |`,
        );
    }
    for (const group of groups) {
        console.log(`\n## ${group}\n`);
        console.log(
            '| # | species | form | name | portrait | sprite | on CDN | shiny sprite | female sprite | @pkmn forme: status (moves) | sources |',
        );
        console.log('|---|---|---|---|---|---|---|---|---|---|---|');
        for (const row of scanned.filter(r => r.group === group)) {
            const formes =
                row.formes.map(f => `${f.name}: ${f.status} (${f.moves})`).join('; ') || '—';
            const sources =
                row.formes.map(f => `${f.name}: ${f.sources.join(', ') || 'none'}`).join('; ') ||
                '—';
            console.log(
                `| ${row.num} | ${row.species} | ${row.form} | ${row.name} | ${phase(
                    row.portrait,
                )} | ${phase(row.sprite)} | ${row.cdn} | ${yes(row.shinySprite)} | ${yes(
                    row.femaleSprite,
                )} | ${formes} | ${sources} |`,
            );
        }
    }
}
