import { ACQUISITION_CATALOG, EVOLUTION_EDGES, GIFT_CATALOG } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';

import SETS from '../testing/fixtures/sprite-sets.json';
import { CORE_SPRITE_ANIMATIONS, coreGaps } from '../testing/sprite-sets';
import type { SpriteSetEntry, SpriteSets } from '../testing/sprite-sets';
import { DUNGEON_SPAWN_TABLES } from './features/dungeon/config/dungeon-spawn-tables.generated';
import { PARTNER_CANDIDATES } from './features/story/config/partner-registry';
import { QUIZ_CONFIG } from './features/story/scenes/personality-quiz/game-config';
import { MISSING_SPRITE_DEX_NOS } from './shared/config/sprite-coverage';
import { SPRITELESS_FORMS, SPRITELESS_WILD, dollAnimationsOf, spriteDirectoryOf } from './shared/config/substitute-art';
import { getPMDSpecies, getPMDSpriteInfo } from './shared/lib/pokemon-data';
import { drawnVariantId, drawsShinyArt, speciesFormVariant } from './shared/lib/sprites/sprite-variant';
import type { SpriteVariant, SpriteVariantManifest } from './shared/lib/sprites/sprite-variant';

/**
 * Every species a player can meet or own draws a COMPLETE sprite (player
 * report 2026-12-03: Gimmighoul rendered broken).
 *
 * The data is what the CDN offers, frozen by `pnpm run emit:sprite-sets`
 * (`src/testing/fixtures/sprite-sets.json`). The species are every one the
 * game can put in front of a player or into a roster: the gift catalog
 * (every species the client renders with its own sprite, so every one an
 * admin gift or a Minecraft arrival can hand over), the wild spawn tables,
 * the wild-recruit pools, the quiz starters and newcomers, the partner candidates, and
 * everything those evolve into (`EVOLUTION_EDGES`, transitively). The gift
 * catalog and the spawn tables leave a sprite-less species out, so an
 * evolution is the one way a player comes to own one (#5083: Trumbeak, from
 * the wild Pikipek, never failed here before). Each goes through the SAME
 * rules the game draws with:
 * `getPMDSpriteInfo` for its sprite directory, `speciesFormVariant` for the
 * form it asks for, and `drawnVariantId` for the variant it gets.
 *
 * A species fails here when:
 *  - it has no sprite of its own (`substitute`) or no manifest (`no-manifest`);
 *  - its manifest has no variant at all to draw (`no-variant`);
 *  - the variant drawn is not its own form (`stand-in <key> for <key>`): the
 *    form's art is not on the CDN and another form of the species stands in;
 *  - the variant drawn, plain or shiny, lacks a core animation
 *    (`CORE_SPRITE_ANIMATIONS`: `lacks Attack`, `shiny lacks Hurt`…). The
 *    driver falls back (Idle for an attack, a slowed Walk for Idle), so the
 *    sprite is never blank, but it is incomplete.
 *
 * `KNOWN` is the list of what the CDN cannot draw today, each a fix for the
 * asset pipeline (SpriteCollab art, then a re-dump), never for the game. It
 * only shrinks: a species whose art lands drops out and this fails until its
 * row goes, and a new gap fails until somebody looks at it.
 */

const sets = SETS as SpriteSets;

/**
 * The gaps on the CDN as of 2026-12-18 (`emit:sprite-sets`), by species:
 * 67 of the 1,188 checked, 24 of them met in the wild. Grouped by what is
 * missing. `stand-in A for B` is manifest keys: drawn A, its own form B.
 * Oricorio's three styles left on 2026-12-18: the 2026-12-09 re-ingest
 * (#6011) brought Baile, Pa'u and Sensu.
 */
const KNOWN: Readonly<Record<string, readonly string[]>> = {
    // ── No sprite at all: it draws the Substitute (0000). All but the two
    // Paradox Pokémon below are only ever
    // owned by evolving a species that has one (#5083), never met in the
    // wild. Brambleghast, Carkol, Coalossal and Gumshoos joined on
    // 2026-12-18, when the coverage refresh put Bramblin, Rolycoly and
    // Yungoos in the gift catalog. Carkol 0838 has a plain sprite (no shiny)
    // on SpriteCollab since 2026-12-15, after the CDN's 2026-12-09
    // re-ingest, so the CDN lacks it. Checked 2026-12-18: the CDN has no manifest for any of them
    // (cache bypassed), and SpriteCollab's HEAD (f37ef016) has a portrait and
    // no sprite, plain or shiny, for each, so there is nothing to re-ingest
    // yet. Trumbeak 0732: portrait and shiny portrait only. Barraskewda 0847
    // left on 2026-12-18 with the coverage refresh: its art was on the CDN.
    Amoonguss: ['substitute'],
    Brambleghast: ['substitute'],
    Carkol: ['substitute'],
    Coalossal: ['substitute'],
    Crustle: ['substitute'],
    Espathra: ['substitute'],
    Gumshoos: ['substitute'],
    'Mr. Rime': ['substitute'],
    Rabsca: ['substitute'],
    Shiinotic: ['substitute'],
    // No sprite at all, each wild in one dungeon as the doll (doc 115 §4).
    'Brute Bonnet': ['substitute'],
    'Iron Jugulis': ['substitute'],
    Simipour: ['substitute'],
    Simisear: ['substitute'],
    Toedscruel: ['substitute'],
    Tranquill: ['substitute'],
    Trumbeak: ['substitute'],
    // A form with no sprite on a species that has one, wild in Deep Boulder
    // Quarry as the doll (`SPRITELESS_FORMS`, owner 2026-12-29).
    'Stunfisk-Galar': ['substitute'],
    // No sprite at all, each wild in one dungeon as the doll
    // (`SPRITELESS_WILD`, doc 115 §4). When the art lands, the row there goes too.
    'Brute Bonnet': ['substitute'],
    'Iron Jugulis': ['substitute'],
    // A form again, by doc 113 §10.
    'Necrozma-Dawn-Wings': ['substitute'],
    'Necrozma-Dusk-Mane': ['substitute'],
    // ── A form with no sprite: another form of the species stands in. The
    // manifest names a default it does not carry (`baseVariantId`), or the
    // forme's SpriteCollab form (`speciesFormVariant`) has a portrait and no
    // sprite. Gimmighoul 0999: SpriteCollab has no Chest Form sprite, so a
    // Chest Gimmighoul walks as the Roaming Form (the player report).
    'Calyrex-Ice': ['stand-in 0000 for 0001'],
    'Calyrex-Shadow': ['stand-in 0000 for 0002'],
    'Dudunsparce-Three-Segment': ['stand-in 0000 for 0001'],
    Falinks: ['stand-in 0002 for 0000'],
    Gimmighoul: ['stand-in 0001 for 0000'],
    'Gourgeist-Large': ['stand-in 0000 for 0002'],
    'Gourgeist-Small': ['stand-in 0000 for 0001'],
    'Keldeo-Resolute': ['stand-in 0000 for 0001'],
    Miraidon: ['stand-in 0001 for 0000'],
    // The one female forme with a portrait and no sprite (checked 2026-12-24).
    'Oinkologne-F': ['stand-in 0000 for 0000/0000/0002'],
    'Pikachu-Alola': ['stand-in 0000 for 0013'],
    'Pikachu-Belle': ['stand-in 0000 for 0003'],
    'Pikachu-Hoenn': ['stand-in 0000 for 0009'],
    'Pikachu-Kalos': ['stand-in 0000 for 0012'],
    'Pikachu-Original': ['stand-in 0000 for 0008'],
    'Pikachu-Partner': ['stand-in 0000 for 0014'],
    'Pikachu-PhD': ['stand-in 0000 for 0005'],
    'Pikachu-Pop-Star': ['stand-in 0000 for 0004'],
    'Pikachu-Rock-Star': ['stand-in 0000 for 0002'],
    'Pikachu-Sinnoh': ['stand-in 0000 for 0010'],
    'Pikachu-Unova': ['stand-in 0000 for 0011'],
    'Pikachu-World': ['stand-in 0000 for 0015'],
    Pyroar: ['stand-in 0000/0000/0002 for 0000', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    'Thundurus-Therian': ['stand-in 0000 for 0001'],
    'Tornadus-Therian': ['stand-in 0000 for 0001'],
    // ── No Walk: the sheet is Idle and little else, so the body glides in
    // its Idle (and attacks, flinches and sleeps in it too).
    Aromatisse: ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    Dolliv: ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    'Gouging Fire': ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    Grafaiai: ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    'Iron Treads': ['lacks Walk', 'lacks Attack', 'lacks Hurt'],
    'Raging Bolt': ['lacks Walk', 'lacks Attack', 'lacks Hurt'],
    Stunfisk: ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    'Ting-Lu': ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    Toucannon: ['lacks Walk', 'lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    // ── No Idle: it stands in a slowed Walk (`ANIMATION_FALLBACKS`).
    Beedrill: ['lacks Idle'],
    Cascoon: ['lacks Idle'],
    Dragonair: ['lacks Idle'],
    Lileep: ['lacks Idle'],
    Mothim: ['lacks Idle'],
    Silcoon: ['lacks Idle'],
    // ── Short of an attack, a flinch or a sleep pose: the driver falls back
    // to Idle for the missing one. Sirfetch'd has the Substitute doll play
    // its three instead (`dollAnimationsOf`, owner 2026-12-29).
    Arctovish: ['lacks Hurt', 'lacks Sleep'],
    Copperajah: ['lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    Dedenne: ['shiny lacks Hurt'],
    'Eternatus-Eternamax': ['lacks Hurt', 'lacks Sleep'],
    Jellicent: ['lacks Attack', 'lacks Hurt'],
    Orthworm: ['lacks Hurt'],
    Pecharunt: ['lacks Attack'],
    'Sirfetch’d': ['lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    Stonjourner: ['lacks Hurt', 'lacks Sleep'],
    Toedscool: ['lacks Attack', 'lacks Hurt'],
};

/**
 * Sprite-less species that evolve from another species, which no player can
 * own today: the whole line is sprite-less, so nothing hands over the first
 * stage (the gift catalog and the spawn tables leave it out). Each one
 * enters the roster, and so `KNOWN`, the day its first stage does.
 * SpriteCollab HEAD (f37ef016, 2026-12-18) has a portrait and no sprite for
 * each. Brambleghast, Carkol, Coalossal and Gumshoos left this list on 2026-12-18:
 * the coverage refresh put Bramblin, Rolycoly and Yungoos in the gift
 * catalog, so they are owned by evolving now (`KNOWN`).
 */
const OUT_OF_REACH = ['Carracosta', 'Mabosstiff', 'Zebstrika'];

/**
 * Dex numbers `MISSING_SPRITE_DEX_NOS` lists that the CDN has a manifest
 * for: the game would draw each as the Substitute although its art is there.
 * Empty since the 2026-12-18 coverage refresh, which took out Yungoos,
 * Rolycoly, Barraskewda, Cufant, Glastrier, Bramblin and Bombirdier. Art
 * that lands later shows up here until `pnpm sync:sprite-coverage` (then
 * `pnpm generate:spawn-tables`) runs again (docs/asset-pipeline.md).
 */
const STALE_COVERAGE: readonly string[] = [];

/** The species to check, each with where it comes from (for the failure message). */
function roster(): Map<string, Set<string>> {
    const species = new Map<string, Set<string>>();
    const add = (name: string, source: string) => {
        const sources = species.get(name) ?? new Set<string>();
        sources.add(source);
        species.set(name, sources);
    };
    for (const name of Object.keys(GIFT_CATALOG.species)) add(name, 'gift catalog');
    for (const [dungeon, pool] of Object.entries(DUNGEON_SPAWN_TABLES)) {
        for (const entry of pool) add(entry.species, `spawns in ${dungeon}`);
    }
    for (const [dungeon, { pool }] of Object.entries(ACQUISITION_CATALOG.dungeons)) {
        for (const entry of pool) add(entry.species, `recruitable in ${dungeon}`);
    }
    for (const pair of Object.values(QUIZ_CONFIG.nature_to_pokemon)) {
        for (const name of pair) add(name, 'quiz starter');
    }
    for (const { species: name } of Object.values(QUIZ_CONFIG.nature_to_newcomer)) add(name, 'quiz newcomer');
    for (const name of PARTNER_CANDIDATES) add(name, 'partner candidate');
    // What an evolution hands over, transitively: Pikipek is wild, so its
    // Trumbeak and Toucannon are rostered too.
    const queue = [...species.keys()];
    for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
        for (const [into, edge] of Object.entries(EVOLUTION_EDGES)) {
            if (!edge.from.includes(from)) continue;
            if (!species.has(into)) queue.push(into);
            add(into, `evolves from ${from}`);
        }
    }
    return species;
}

/** A fixture row as the manifest the variant rules read: names only, no animations. */
function asManifest(entry: SpriteSetEntry): SpriteVariantManifest {
    const variants: SpriteVariantManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { default_variant: entry.default, variants };
}

/** What `species` draws, and every way it falls short of complete. */
function audit(species: string): { spriteId: string; drawn?: string; faults: string[] } {
    const info = getPMDSpriteInfo(species);
    if (info.isSubstitute) return { spriteId: info.spriteId, faults: ['substitute'] };
    const entry = sets.sprites[info.spriteId];
    if (!entry) return { spriteId: info.spriteId, faults: ['no-manifest'] };

    const manifest = asManifest(entry);
    const form = speciesFormVariant(species) ?? undefined;
    const want: SpriteVariant = form ? { form } : {};
    const drawn = drawnVariantId(manifest, want);
    if (!drawn) return { spriteId: info.spriteId, faults: ['no-variant'] };

    const faults: string[] = [];
    const own = form ?? entry.default;
    if (drawn !== own) faults.push(`stand-in ${drawn} for ${own}`);
    const plainGaps = entry.gaps?.[drawn] ?? [];
    for (const gap of plainGaps) faults.push(`lacks ${gap}`);
    // The shiny coat is its own sheet: only what IT lacks beyond the plain one.
    const shiny = drawnVariantId(manifest, { ...want, shiny: true });
    for (const gap of shiny && shiny !== drawn ? (entry.gaps?.[shiny] ?? []) : []) {
        if (!plainGaps.includes(gap)) faults.push(`shiny lacks ${gap}`);
    }
    return { spriteId: info.spriteId, drawn, faults };
}

describe('every species a player can meet or own draws a complete sprite', () => {
    const species = roster();

    it('reads a fixture measured against the same core animations', () => {
        expect(sets.animations).toEqual(Object.keys(CORE_SPRITE_ANIMATIONS));
        expect(Object.keys(sets.sprites).length).toBeGreaterThan(900);
        // The gift catalog alone is ~1,160 species: a short roster is a broken import.
        expect(species.size).toBeGreaterThan(1000);
    });

    it('matches the known gaps on the CDN, and nothing new', () => {
        const found: Record<string, string[]> = {};
        for (const name of [...species.keys()].sort()) {
            const { faults } = audit(name);
            if (faults.length > 0) found[name] = faults;
        }
        const message = Object.entries(found)
            .filter(([name, faults]) => JSON.stringify(KNOWN[name] ?? []) !== JSON.stringify(faults))
            .map(([name, faults]) => {
                const { spriteId } = audit(name);
                return `${name} (sprites/${spriteId}, ${[...species.get(name)!].slice(0, 3).join('; ')}): ${faults.join(', ')}`;
            })
            .join('\n');
        expect(found, `new or changed sprite gaps:\n${message}`).toEqual(KNOWN);
    });

    it('draws all fifteen quiz newcomers and both later stages of each, plain and shiny, with no gap', () => {
        const newcomers = [...species].filter(([, sources]) => sources.has('quiz newcomer')).map(([name]) => name);
        expect(newcomers).toHaveLength(15);
        const into = (from: string) => Object.keys(EVOLUTION_EDGES).filter(name => EVOLUTION_EDGES[name].from.includes(from));
        for (const name of newcomers) {
            const second = into(name);
            const third = second.flatMap(into);
            expect(second.length, name).toBeGreaterThan(0);
            expect(third.length, name).toBeGreaterThan(0);
            for (const stage of [name, ...second, ...third]) {
                expect(species.has(stage), stage).toBe(true);
                expect(audit(stage).faults, stage).toEqual([]);
            }
        }
    });

    it('never lists a species the roster does not have', () => {
        expect(Object.keys(KNOWN).filter(name => !species.has(name))).toEqual([]);
    });
});

describe('the Substitute doll stands in for art SpriteCollab lacks (doc 109 §3.1)', () => {
    it('plays exactly the core animations its rows lack, and has each one itself', () => {
        // `Sirfetch’d` is the one row; a sheet that lands takes it out.
        expect(dollAnimationsOf('0865')).toEqual(sets.sprites['0865'].gaps?.['0000']);
        expect(dollAnimationsOf('0865')).toEqual(sets.sprites['0865'].gaps?.['0000/0001']);
        expect(getPMDSpriteInfo('Sirfetch’d').spriteId).toBe('0865');
        expect(dollAnimationsOf('0083')).toEqual([]);
    });

    it('stands in for a whole form only where the CDN has none of it', () => {
        for (const [name, { sprite, form }] of Object.entries(SPRITELESS_FORMS)) {
            expect(speciesFormVariant(name), name).toBe(form);
            expect(sets.sprites[sprite].variants[form], name).toBeUndefined();
            expect(getPMDSpriteInfo(name).spriteId, name).toBe('0000');
            expect(spriteDirectoryOf(sprite, form), name).toBe('0000');
            expect(spriteDirectoryOf(sprite, undefined), name).toBe(sprite);
        }
        expect(getPMDSpriteInfo('Stunfisk').spriteId).toBe('0618');
    });

    it('stands in for a wild species only where the CDN has no sprite of it', () => {
        for (const name of SPRITELESS_WILD) {
            expect(audit(name), name).toEqual({ spriteId: '0000', faults: ['substitute'] });
            expect(sets.missing, name).toContain(String(getPMDSpecies(name)!.num).padStart(4, '0'));
        }
    });
});

describe('a shiny with no shiny sprite walks in its usual colors (player report 2026-12-22, Koraidon)', () => {
    /**
     * Every species a player can own whose shiny the CDN cannot draw: the
     * Register says so on each (`speciesArt.shinyUndrawn`). Pyroar's only
     * art is the female's, whose shiny is never picked for the male. The
     * game reads the manifest, never this list; a row goes when its art
     * lands and the fixture is emitted again.
     */
    const UNDRAWN: readonly string[] = [
        'Bombirdier',
        'Darumaka-Galar',
        'Eternatus-Eternamax',
        'Glastrier',
        'Greedent',
        'Karrablast',
        'Koraidon',
        'Meowth-Galar',
        'Milcery',
        'Oinkologne',
        'Oinkologne-F',
        'Pyroar',
        'Rolycoly',
    ];

    it('drawsShinyArt says no for exactly these', () => {
        const found = [...roster().keys()].filter(name => {
            const info = getPMDSpriteInfo(name);
            const entry = info.isSubstitute ? undefined : sets.sprites[info.spriteId];
            const form = speciesFormVariant(name);
            return entry !== undefined && !drawsShinyArt(asManifest(entry), form ? { form } : {});
        });
        expect(found.sort()).toEqual(UNDRAWN);
    });
});

describe('a sprite-less species a player can own (#5083)', () => {
    const species = roster();

    it('includes what an evolution hands over, with where it evolves from', () => {
        expect([...species.get('Trumbeak')!]).toEqual(['evolves from Pikipek']);
        expect(species.get('Toucannon')).toContain('evolves from Trumbeak');
        expect(audit('Trumbeak')).toEqual({ spriteId: '0000', faults: ['substitute'] });
    });

    it('leaves out only the evolutions whose whole line is sprite-less', () => {
        const unreached = Object.keys(EVOLUTION_EDGES)
            .filter(name => !species.has(name) && getPMDSpriteInfo(name).isSubstitute)
            .sort();
        expect(unreached).toEqual(OUT_OF_REACH);
        for (const name of unreached) {
            expect(EVOLUTION_EDGES[name].from.filter(from => species.has(from)), name).toEqual([]);
        }
    });
});

describe('the sprite-coverage list and the CDN agree', () => {
    const listed = [...MISSING_SPRITE_DEX_NOS].map(dexNo => String(dexNo).padStart(4, '0'));

    it('lists every dex the CDN has no manifest for, so the game never asks for a 404', () => {
        expect(sets.missing.filter(id => !listed.includes(id))).toEqual([]);
    });

    it('names each listed dex the CDN now has art for as stale, until the coverage refresh', () => {
        const stale = listed.filter(id => !sets.missing.includes(id)).sort();
        expect(stale).toEqual(STALE_COVERAGE);
        for (const id of stale) expect(sets.sprites[id], id).toBeDefined();
    });
});

describe('Gimmighoul (player report 2026-12-03)', () => {
    it('its manifest names a default it does not carry: the CDN has the Roaming Form only', () => {
        const entry = sets.sprites['0999'];
        expect(entry.default).toBe('0000');
        expect(entry.variants).toEqual({ '0001': 'Roaming', '0001/0001': 'Roaming_Shiny' });
        expect(entry.gaps).toBeUndefined();
    });

    it('both forms draw the Roaming sheet, complete, never the missing default', () => {
        expect(audit('Gimmighoul')).toEqual({ spriteId: '0999', drawn: '0001', faults: ['stand-in 0001 for 0000'] });
        expect(audit('Gimmighoul-Roaming')).toEqual({ spriteId: '0999', drawn: '0001', faults: [] });
    });

    it('a shiny of either form wears the Roaming shiny coat', () => {
        const manifest = asManifest(sets.sprites['0999']);
        expect(drawnVariantId(manifest, { shiny: true })).toBe('0001/0001');
        expect(drawnVariantId(manifest, { shiny: true, form: '0001' })).toBe('0001/0001');
    });
});

describe('the core animation rule', () => {
    it('takes any sleep pose the driver would', () => {
        expect(coreGaps(['Idle', 'Walk', 'Attack', 'Hurt', 'Laying'])).toEqual([]);
        expect(coreGaps(['Idle', 'Walk'])).toEqual(['Attack', 'Hurt', 'Sleep']);
    });
});
