import { describe, expect, it } from 'vitest';

import SETS from '../testing/fixtures/sprite-sets.json';
import type { SpriteSetEntry, SpriteSets } from '../testing/sprite-sets';
import { HELD_FORMES, formeFormVariant, getPMDSpriteInfo, megaFormes } from './shared/lib/pokemon-data';
import { drawnVariantId, drawsMegaArt, manifestVariants, megaCoat, pickSpriteVariant, spriteVariantFor, variantTraits } from './shared/lib/sprites/sprite-variant';
import type { SpriteVariantManifest } from './shared/lib/sprites/sprite-variant';

/**
 * Every Mega a leader can turn into, and whether the CDN can draw it
 * (player report 2026-12-18, #6994: "Mega Scizor has no sprite").
 *
 * A Mega is never a roster species (`pmd-mega.ts`), so `sprite-sets.spec.ts`
 * never asks about one: its art is a variant of the BASE species' manifest
 * (`Mega`, `Mega_X`, `Mega_Y`, each with a `_Shiny`). This reads the same
 * fixture (`src/testing/fixtures/sprite-sets.json`, `pnpm run
 * emit:sprite-sets`) and asks each entry of `megaFormes()` what the game
 * asks: `pickSpriteVariant` with `{ mega: forme }`, plain and shiny.
 *
 * A Mega fails here when:
 *  - the base species has no manifest (`no manifest`);
 *  - no variant of its own letter exists (`no mega art`): it draws the base
 *    sprite, which is the intended fallback (owner, `pickSpriteVariant`), so
 *    the player sees a Scizor, not a broken body;
 *  - it has the Mega but no shiny Mega (`no shiny mega art`): a shiny
 *    leader wears the plain Mega;
 *  - the Mega sheet, or its shiny beyond the plain one, lacks a core
 *    animation (`lacks Hurt`, `shiny lacks Sleep`; the same `coreGaps` data
 *    as `sprite-sets.spec.ts`), where the driver falls back to Idle.
 */

const sets = SETS as SpriteSets;

/**
 * What the CDN cannot draw for a Mega as of 2026-12-18 (`emit:sprite-sets`
 * off assets.tahatime.com, whose manifests matched the bucket's byte for
 * byte for each `no mega art` row). Each row is an ASSET-PIPELINE gap, never
 * a game fix: the art has to be drawn on SpriteCollab, then re-ingested into
 * the CDN, and the row drops out on the next `emit:sprite-sets`. It only
 * shrinks: a Mega whose art lands fails this until its row goes, and a new
 * gap fails until somebody looks at it.
 */
const KNOWN_MEGA_GAPS: Readonly<Record<string, readonly string[]>> = {
    // ── No sprite of its own letter: it draws the base species. On
    // 2026-12-18 SpriteCollab's tracker (HEAD 8e2607c7) had a portrait and
    // no sprite for every one, so there is nothing to re-ingest yet
    // (docs/variant-scan-2026-12.md §10). Scizor-Mega is the player report
    // (#6994); Charizard has only Mega X art and Mewtwo only Mega Y.
    'Abomasnow-Mega': ['no mega art'],
    'Aggron-Mega': ['no mega art'],
    'Ampharos-Mega': ['no mega art'],
    'Audino-Mega': ['no mega art'],
    'Beedrill-Mega': ['no mega art'],
    'Blastoise-Mega': ['no mega art'],
    'Blaziken-Mega': ['no mega art'],
    'Charizard-Mega-Y': ['no mega art'],
    'Garchomp-Mega': ['no mega art'],
    'Gyarados-Mega': ['no mega art'],
    'Heracross-Mega': ['no mega art'],
    'Metagross-Mega': ['no mega art'],
    'Mewtwo-Mega-X': ['no mega art'],
    'Pidgeot-Mega': ['no mega art'],
    'Pinsir-Mega': ['no mega art'],
    'Salamence-Mega': ['no mega art'],
    'Scizor-Mega': ['no mega art'],
    'Swampert-Mega': ['no mega art'],
    'Venusaur-Mega': ['no mega art'],
    // ── The Mega, but no shiny Mega: a shiny leader wears the plain Mega.
    'Medicham-Mega': ['no shiny mega art'],
    'Tyranitar-Mega': ['no shiny mega art'],
    // ── A Mega sheet short of a core animation: the driver falls back to Idle.
    'Sceptile-Mega': ['lacks Attack', 'lacks Hurt', 'lacks Sleep'],
    'Sharpedo-Mega': ['lacks Hurt', 'lacks Sleep'],
    'Slowbro-Mega': ['lacks Hurt', 'lacks Sleep'],
};

/** A fixture row as the manifest the variant rules read: names only, no animations. */
function asManifest(entry: SpriteSetEntry): SpriteVariantManifest {
    const variants: SpriteVariantManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { default_variant: entry.default, variants };
}

/** The manifest key a Mega's art is drawn from, plain and shiny (undefined: none). */
function megaArt(entry: SpriteSetEntry, forme: string): { plain?: string; shiny?: string } {
    const variants = manifestVariants(asManifest(entry));
    const megaId = (shiny: boolean) => {
        const picked = pickSpriteVariant(variants, { mega: forme, ...(shiny ? { shiny: true } : {}) });
        if (!picked) return undefined;
        const traits = variantTraits(picked);
        return traits.mega && traits.shiny === shiny ? picked.id : undefined;
    };
    return { plain: megaId(false), shiny: megaId(true) };
}

/** Every way a Mega's art falls short. */
function audit(baseSpecies: string, forme: string): string[] {
    const info = getPMDSpriteInfo(baseSpecies);
    const entry = info.isSubstitute ? undefined : sets.sprites[info.spriteId];
    if (!entry) return ['no manifest'];

    const { plain, shiny } = megaArt(entry, forme);
    if (!plain) return ['no mega art'];
    const faults: string[] = [];
    if (!shiny) faults.push('no shiny mega art');
    const plainGaps = entry.gaps?.[plain] ?? [];
    for (const gap of plainGaps) faults.push(`lacks ${gap}`);
    for (const gap of shiny ? (entry.gaps?.[shiny] ?? []) : []) {
        if (!plainGaps.includes(gap)) faults.push(`shiny lacks ${gap}`);
    }
    return faults;
}

describe('every Mega a leader can turn into draws its own art', () => {
    const formes = megaFormes();

    it('reads the dex Megas and a fixture with every base manifest in it', () => {
        // The stone Megas plus Rayquaza's Dragon Ascent: a short list is a broken dex import.
        expect(formes.length).toBeGreaterThanOrEqual(40);
        expect(Object.keys(sets.sprites).length).toBeGreaterThan(900);
    });

    it('matches the known gaps on the CDN, and nothing new', () => {
        const found: Record<string, string[]> = {};
        const changed: string[] = [];
        for (const { megaSpecies, baseSpecies, forme } of [...formes].sort((a, b) => a.megaSpecies.localeCompare(b.megaSpecies))) {
            const faults = audit(baseSpecies, forme);
            if (faults.length > 0) found[megaSpecies] = faults;
            if (JSON.stringify(KNOWN_MEGA_GAPS[megaSpecies] ?? []) !== JSON.stringify(faults)) {
                const spriteId = getPMDSpriteInfo(baseSpecies).spriteId;
                changed.push(`${megaSpecies} (sprites/${spriteId}, ${forme}): ${faults.join(', ') || 'complete'}`);
            }
        }
        const message = changed.join('\n');
        expect(found, `new or changed Mega art gaps:\n${message}`).toEqual(KNOWN_MEGA_GAPS);
    });

    it('never lists a Mega that megaFormes() does not have', () => {
        const megas = new Set(formes.map(m => m.megaSpecies));
        expect(Object.keys(KNOWN_MEGA_GAPS).filter(name => !megas.has(name))).toEqual([]);
    });
});

describe('the dungeon log\'s "no sprite yet" line (#7348)', () => {
    it('drawsMegaArt says no for exactly the `no mega art` rows, plain or shiny', () => {
        const noArtRows = Object.entries(KNOWN_MEGA_GAPS)
            .filter(([, faults]) => faults.includes('no mega art'))
            .map(([megaSpecies]) => megaSpecies)
            .sort();
        for (const shiny of [false, true]) {
            const noArt = megaFormes()
                .filter(({ baseSpecies, forme }) => {
                    const info = getPMDSpriteInfo(baseSpecies);
                    const entry = info.isSubstitute ? undefined : sets.sprites[info.spriteId];
                    // No manifest at all is a load that found nothing, never this line.
                    return entry !== undefined && !drawsMegaArt(asManifest(entry), { mega: forme, shiny });
                })
                .map(({ megaSpecies }) => megaSpecies)
                .sort();
            expect(noArt, shiny ? 'shiny' : 'plain').toEqual(noArtRows);
        }
    });
});

describe('Mega Scizor (player report 2026-12-18, #6994)', () => {
    it('its base manifest carries no Mega variant, plain or shiny', () => {
        const entry = sets.sprites[getPMDSpriteInfo('Scizor').spriteId];
        expect(getPMDSpriteInfo('Scizor').spriteId).toBe('0212');
        expect(Object.values(entry.variants).filter(name => /mega/i.test(name))).toEqual([]);
    });

    it('draws plain Scizor, and a shiny leader shiny Scizor: the base fallback, never a blank body', () => {
        const manifest = asManifest(sets.sprites['0212']);
        expect(drawnVariantId(manifest, { mega: 'Mega' })).toBe('0000');
        expect(drawnVariantId(manifest, { mega: 'Mega', shiny: true })).toBe('0000/0001');
    });
});

describe('the formes a held item gives draw their own art, by form number (doc 109 §4, §5)', () => {
    /** Core poses SpriteCollab has not drawn: the driver plays Idle. None for any of them. */
    it.each(HELD_FORMES.filter(row => !row.from).map(row => [row.forme, row] as const))('%s, plain and shiny', (_forme, row) => {
        const entry = sets.sprites[getPMDSpriteInfo(row.species).spriteId];
        const variants = manifestVariants(asManifest(entry));
        const form = formeFormVariant(row.forme)!;
        // The only form of the species but for Ogerpon's masks, in the tracker's order.
        expect(form).toBe({ 'Ogerpon-Hearthflame': '0002', 'Ogerpon-Cornerstone': '0003' }[row.forme] ?? '0001');
        for (const [shiny, id] of [[false, form], [true, `${form}/0001`]] as const) {
            const coat = { form, ...(shiny ? { shiny: true } : {}) };
            expect(pickSpriteVariant(variants, coat)?.id).toBe(id);
            expect(pickSpriteVariant(variants, coat)?.name).toMatch(new RegExp(`^${row.forme.split('-')[1]}`));
            expect(entry.gaps?.[id] ?? []).toEqual([]);
        }
    });

    it('Mega Zygarde is found by name, as every Mega is, and is the complete one of its two drawings (doc 114 §7)', () => {
        const entry = sets.sprites['0718'];
        const variants = manifestVariants(asManifest(entry));
        expect(Object.entries(entry.variants).filter(([, name]) => /^Mega/.test(name)).map(([id]) => id)).toEqual(['0005', '0005/0001', '0007', '0007/0001']);
        for (const species of ['Zygarde', 'Zygarde-10%']) {
            for (const [shiny, id] of [[false, '0005'], [true, '0005/0001']] as const) {
                const coat = spriteVariantFor({ species, heldItem: 'zygardite', shiny }, 'evolved');
                expect(pickSpriteVariant(variants, coat)?.id, species).toBe(id);
                expect(entry.gaps?.[id] ?? []).toEqual([]);
            }
        }
        expect(formeFormVariant('Zygarde-Mega')).toBe('0005');
    });

    it('a leader holding its orb wears it in town and after Primal Reversion, over its shiny and its look', () => {
        const kyogre = { species: 'Kyogre', heldItem: 'blue_orb', moves: [], shiny: true, look: 1 };
        for (const rule of ['held-stone', 'evolved'] as const) {
            expect(spriteVariantFor(kyogre, rule)).toMatchObject({ shiny: true, form: '0001' });
            expect(spriteVariantFor(kyogre, rule).mega).toBeUndefined();
        }
        expect(spriteVariantFor(kyogre).form).toBeUndefined();
        expect(spriteVariantFor({ ...kyogre, heldItem: 'red_orb' }, 'held-stone').form).toBeUndefined();
    });

    it("never reads Dialga's sheet named Primal, which is Explorers of Sky's boss", () => {
        expect(sets.sprites['0483'].variants['0002']).toBe('Primal');
        expect(megaCoat('Dialga', 'Primal')).toEqual({});
        expect(megaCoat('Charizard', 'Mega-X')).toEqual({ mega: 'Mega-X' });
        expect(megaCoat('Groudon', 'Primal')).toEqual({ form: '0001' });
    });
});
