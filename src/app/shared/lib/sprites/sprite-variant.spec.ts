import { describe, expect, it } from 'vitest';
import type { PokemonVariant } from '../../types/sprite-manifest';
import {
    baseVariantId,
    drawnVariantId,
    drawsMegaArt,
    inBodyForme,
    peerSpriteIdentity,
    peerSpriteVariant,
    pickSpriteVariant,
    speciesFormVariant,
    spriteVariantFor,
    spriteVariantKey,
    variantTraits,
} from './sprite-variant';

/**
 * The coat model (owner report 2026-09-30: a shiny transfer rendered in the
 * normal coat everywhere). The manifests below are the LIVE CDN's variant
 * tables, flags and all, copied 2026-09-30 — including the flags that are
 * wrong, because a reader that trusted them is half of how shiny never
 * rendered.
 */
const v = (id: string, name: string, flags: Partial<PokemonVariant> = {}): PokemonVariant => ({
    id,
    name,
    path: id.replace(/\//g, '_'),
    ...flags,
});

/** Charizard (0006): its plain Mega_X is flagged shiny on the CDN. */
const CHARIZARD = [
    v('0000', '0000'),
    v('0000/0001', 'Shiny', { is_shiny: true }),
    v('0001', 'Mega_X', { is_shiny: true, is_mega: true }),
    v('0001/0001', 'Mega_X_Shiny', { is_shiny: true, is_mega: true }),
    v('0003', 'Gigantamax', { is_gigantamax: true }),
    v('0003/0001', 'Gigantamax_Shiny', { is_shiny: true, is_gigantamax: true }),
    v('0005/0001', 'Alternate_Shiny', { is_shiny: true }),
];

/** Mewtwo (0150): Mega_Y only, flagged female. */
const MEWTWO = [
    v('0000', '0000'),
    v('0000/0001', 'Shiny', { is_shiny: true }),
    v('0002', 'Mega_Y', { is_mega: true, is_female: true }),
    v('0002/0001', 'Mega_Y_Shiny', { is_shiny: true, is_mega: true }),
];

/** Lucario (0448) as the live CDN serves it (2026-12-07): its plain Mega flagged shiny. */
const LUCARIO = [
    v('0000', '0000'),
    v('0000/0001', 'Shiny', { is_shiny: true }),
    v('0001', 'Mega', { is_shiny: true, is_mega: true }),
    v('0001/0001', 'Mega_Shiny', { is_shiny: true, is_mega: true }),
    v('0003', 'Alternate'),
];

/** Gyarados (0130) as the live CDN serves it (2026-12-07, unchanged 2026-12-18): no Mega art (SpriteCollab has none). */
const GYARADOS = [
    v('0000', '0000'),
    v('0000/0000/0002', 'Female', { is_female: true }),
    v('0000/0001', 'Shiny', { is_shiny: true }),
    v('0002', 'Altcolor', { is_altcolor: true }),
    v('0004', 'Cutscene'),
];

/** Pikachu (0025): gendered and costume variants that are never a coat. */
const PIKACHU = [
    v('0000', '0000'),
    v('0000/0000/0002', 'Female', { is_female: true }),
    v('0000/0001/0002', 'Shiny_Female', { is_shiny: true, is_female: true }),
    v('0006/0001', 'Libre_Shiny', { is_shiny: true }),
    v('0000/0001', 'Shiny', { is_shiny: true }),
];

/** Venusaur (0003) has no mega art at all. */
const VENUSAUR = [v('0000', '0000'), v('0000/0001', 'Shiny', { is_shiny: true })];

describe('variantTraits reads the name, never the CDN flags', () => {
    it('a plain mega flagged shiny is not shiny', () => {
        expect(variantTraits(CHARIZARD[2])).toMatchObject({ shiny: false, mega: true, megaLetter: 'x' });
    });

    it('a mega flagged female is not female', () => {
        expect(variantTraits(MEWTWO[2])).toMatchObject({ female: false, mega: true, megaLetter: 'y' });
    });

    it('a costume is another form, whatever its coat', () => {
        expect(variantTraits(PIKACHU[3])).toMatchObject({ shiny: true, otherForm: true });
        expect(variantTraits(v('0000', '0000')).otherForm).toBe(false);
    });
});

describe('pickSpriteVariant', () => {
    const pick = (variants: PokemonVariant[], want: Parameters<typeof pickSpriteVariant>[1]) =>
        pickSpriteVariant(variants, want)?.id;

    it('the base coat is no switch at all', () => {
        expect(pick(CHARIZARD, {})).toBeUndefined();
        expect(pick(CHARIZARD, undefined)).toBeUndefined();
    });

    it('shiny picks the plain shiny — not a costume, a gender or a mega', () => {
        expect(pick(CHARIZARD, { shiny: true })).toBe('0000/0001');
        expect(pick(PIKACHU, { shiny: true })).toBe('0000/0001');
    });

    it('mega picks the non-shiny mega of its own letter', () => {
        expect(pick(CHARIZARD, { mega: 'Mega-X' })).toBe('0001');
        expect(pick(MEWTWO, { mega: 'Mega-Y' })).toBe('0002');
    });

    it('shiny + mega prefers the shiny mega', () => {
        expect(pick(CHARIZARD, { shiny: true, mega: 'Mega-X' })).toBe('0001/0001');
        expect(pick(MEWTWO, { shiny: true, mega: 'Mega-Y' })).toBe('0002/0001');
    });

    it('an explicit manifest variant id wins (the purple TM Kecleon is 0001)', () => {
        expect(pick(CHARIZARD, { variantId: '0001' })).toBe('0001');
        expect(pick(CHARIZARD, { variantId: '0000/0001' })).toBe('0000/0001');
    });

    it('an explicit id the manifest lacks falls back to the coat rules', () => {
        expect(pick(CHARIZARD, { variantId: '0099' })).toBeUndefined();
        expect(pick(CHARIZARD, { variantId: '0099', shiny: true })).toBe('0000/0001');
    });

    // Owner 2026-12-06 (dec7): Charizardite Y drew Mega X. The CDN has no
    // Mega Y art for Charizard (nor Mega X for Mewtwo), and the other
    // letter is another Pokémon, so it is never borrowed.
    it('a mega letter the CDN lacks never draws the other letter', () => {
        expect(pick(CHARIZARD, { mega: 'Mega-Y' })).toBeUndefined();
        expect(pick(CHARIZARD, { shiny: true, mega: 'Mega-Y' })).toBe('0000/0001');
        expect(pick(MEWTWO, { mega: 'Mega-X' })).toBeUndefined();
    });

    // The dec7 reports (owner 2026-12-06): Lucarionite and Gyaradosite.
    it('Mega Lucario draws its Mega art; Mega Gyarados, with none, its base', () => {
        expect(pick(LUCARIO, { mega: 'Mega' })).toBe('0001');
        expect(pick(LUCARIO, { shiny: true, mega: 'Mega' })).toBe('0001/0001');
        expect(pick(GYARADOS, { mega: 'Mega' })).toBeUndefined();
        expect(pick(GYARADOS, { shiny: true, mega: 'Mega' })).toBe('0000/0001');
    });

    it('a plain mega is never a lettered one', () => {
        expect(pick(CHARIZARD, { mega: 'Mega' })).toBeUndefined();
    });

    it('no mega art: shiny + mega is the shiny, a plain mega the base', () => {
        expect(pick(VENUSAUR, { shiny: true, mega: 'Mega' })).toBe('0000/0001');
        expect(pick(VENUSAUR, { mega: 'Mega' })).toBeUndefined();
    });

    it('no shiny art falls back to the base coat', () => {
        expect(pick([v('0000', '0000')], { shiny: true })).toBeUndefined();
    });
});

/** Unown (0201) as the live CDN serves it (2026-11-05): a letter per form, each with its shiny. */
const UNOWN = [
    v('0000', '0000'),
    v('0000/0001', 'Shiny'),
    v('0001', 'B'),
    v('0001/0001', 'B_Shiny'),
    v('0026', 'Exclamation'),
    v('0026/0001', 'Exclamation_Shiny'),
];

/** Flabébé (0669) with the Blue form's shiny missing. */
const FLABEBE = [v('0000', '0000'), v('0000/0001', 'Shiny'), v('0003', 'Blue')];

describe('pickSpriteVariant — the form it arrived as', () => {
    it("picks the arrived form by SpriteCollab's form number, and its shiny for a shiny", () => {
        expect(pickSpriteVariant(UNOWN, { form: '0001' })?.id).toBe('0001');
        expect(pickSpriteVariant(UNOWN, { form: '0026', shiny: true })?.id).toBe('0026/0001');
    });

    it('keeps the form when only the shiny recolour is missing', () => {
        expect(pickSpriteVariant(FLABEBE, { form: '0003', shiny: true })?.id).toBe('0003');
    });

    it("draws the species' own coat when the manifest lacks the form — never another dex's sprite", () => {
        expect(pickSpriteVariant(VENUSAUR, { form: '0002' })).toBeUndefined();
        expect(pickSpriteVariant(VENUSAUR, { form: '0002', shiny: true })?.id).toBe('0000/0001');
    });

    it('a mega the leader evolved into wins over the form', () => {
        expect(pickSpriteVariant(CHARIZARD, { form: '0003', mega: 'Mega-X' })?.id).toBe('0001');
    });
});

describe('spriteVariantFor — the roster entry is the one source', () => {
    const charizard = { species: 'Charizard', heldItem: 'charizardite_x', moves: ['Ember'] };

    it('carries the shiny flag, and nothing for a normal one', () => {
        expect(spriteVariantFor({ ...charizard, shiny: true })).toEqual({ shiny: true });
        expect(spriteVariantFor(charizard)).toEqual({});
        expect(spriteVariantFor(undefined)).toEqual({});
    });

    it('mega only under a rule that shows one: the default is the base forme', () => {
        expect(spriteVariantFor({ ...charizard, shiny: true }, 'never')).toEqual({ shiny: true });
        expect(spriteVariantFor({ ...charizard, shiny: true }, 'held-stone')).toEqual({
            shiny: true,
            mega: 'Mega-X',
        });
        expect(spriteVariantFor(charizard, 'evolved')).toEqual({ mega: 'Mega-X' });
    });

    it("town's rule (held-stone) shows only the Pokémon's OWN stone", () => {
        expect(spriteVariantFor({ species: 'Lucario', heldItem: 'lucarionite' }, 'held-stone')).toEqual({ mega: 'Mega' });
        // Another species' stone, or no stone, is the base forme.
        expect(spriteVariantFor({ species: 'Lucario', heldItem: 'charizardite_x' }, 'held-stone')).toEqual({});
        expect(spriteVariantFor({ species: 'Lucario', heldItem: null }, 'held-stone')).toEqual({});
    });

    it('carries the form a Minecraft arrival came as, beside its coat', () => {
        expect(spriteVariantFor({ species: 'Unown', arrivedAs: { name: 'Unown-B' } })).toEqual({ form: '0001' });
        expect(spriteVariantFor({ species: 'Flabébé', shiny: true, arrivedAs: { name: 'Flabébé-Blue' } })).toEqual({
            shiny: true,
            form: '0003',
        });
    });

    it('no form for a battle state, another species, or a form with no art', () => {
        const venusaur = { species: 'Venusaur', heldItem: 'venusaurite', moves: [] };
        expect(spriteVariantFor({ ...venusaur, arrivedAs: { name: 'Venusaur-Mega' } })).toEqual({});
        // Its stone still megas it in a fight, as any Venusaur's does.
        expect(spriteVariantFor({ ...venusaur, arrivedAs: { name: 'Venusaur-Mega' } }, 'held-stone')).toEqual({
            mega: 'Mega',
        });
        expect(spriteVariantFor({ species: 'Floette', arrivedAs: { name: 'Flabébé-Blue' } })).toEqual({});
        expect(spriteVariantFor({ species: 'Pikachu', arrivedAs: { name: 'Pikachu-Alola-Bias' } })).toEqual({});
    });

    it("carries a forme species' own form, under the one it arrived as", () => {
        expect(spriteVariantFor({ species: 'Wormadam-Sandy' })).toEqual({ form: '0001' });
        expect(spriteVariantFor({ species: 'Deoxys-Defense', shiny: true })).toEqual({ shiny: true, form: '0002' });
        expect(spriteVariantFor({ species: 'Gimmighoul-Roaming' })).toEqual({ form: '0001' });
        expect(spriteVariantFor({ species: 'Gimmighoul' })).toEqual({});
        expect(speciesFormVariant('Wormadam', { name: 'Wormadam-Trash' })).toBe('0002');
    });

    /**
     * The four female formes of the dex are the base form's female variant,
     * a whole path. The CDN draws three of them, plain and shiny
     * (2026-12-24); Oinkologne has the one male sheet.
     */
    describe('a female forme', () => {
        const FEMALE = [
            v('0000', '0000'),
            v('0000/0000/0002', 'Female', { is_female: true }),
            v('0000/0001', 'Shiny', { is_shiny: true }),
            v('0000/0001/0002', 'Shiny_Female', { is_shiny: true, is_female: true }),
        ];
        const drawn = (variants: PokemonVariant[], want: Parameters<typeof drawnVariantId>[1]) =>
            drawnVariantId(
                {
                    default_variant: '0000',
                    variants: Object.fromEntries(variants.map(variant => [variant.id, { animations: {}, metadata: variant }])),
                },
                want,
            );

        it.each(['Meowstic-F', 'Indeedee-F', 'Basculegion-F'])('%s draws the female sprite, plain and shiny', species => {
            expect(speciesFormVariant(species)).toBe('0000/0000/0002');
            expect(drawn(FEMALE, spriteVariantFor({ species }))).toBe('0000/0000/0002');
            expect(drawn(FEMALE, spriteVariantFor({ species, shiny: true }))).toBe('0000/0001/0002');
        });

        it('Oinkologne-F, with no female sprite, stays on the sprite there is', () => {
            expect(drawn([v('0000', '0000')], spriteVariantFor({ species: 'Oinkologne-F' }))).toBe('0000');
            expect(drawn([v('0000', '0000')], spriteVariantFor({ species: 'Oinkologne-F', shiny: true }))).toBe('0000');
        });

        it('the male, and a species with no female forme of its own, never draw it', () => {
            expect(drawn(FEMALE, spriteVariantFor({ species: 'Meowstic' }))).toBe('0000');
            expect(drawn(FEMALE, spriteVariantFor({ species: 'Meowstic', shiny: true }))).toBe('0000/0001');
            expect(speciesFormVariant('Pikachu')).toBeNull();
        });
    });

    // Rockruff evolves into the Lycanroc of the hour at the Luminous Spring
    // (owner 2026-12-14): each form draws its own SpriteCollab art, the
    // party's ghosts too, which name only the species (CDN 0745: Midnight
    // 0001, Dusk 0002, both with a shiny).
    it("draws each Lycanroc in its own form's art", () => {
        expect(spriteVariantFor({ species: 'Lycanroc' })).toEqual({});
        expect(spriteVariantFor({ species: 'Lycanroc-Midnight' })).toEqual({ form: '0001' });
        expect(spriteVariantFor({ species: 'Lycanroc-Dusk', shiny: true })).toEqual({ shiny: true, form: '0002' });
        const variants = ['0000', '0000/0001', '0001', '0001/0001', '0002', '0002/0001'].map(id => v(id, id));
        expect(pickSpriteVariant(variants, { form: '0001' })?.id).toBe('0001');
        expect(pickSpriteVariant(variants, { shiny: true, form: '0002' })?.id).toBe('0002/0001');
    });

    it("the leader's rule covers Rayquaza's move-gated mega; an ally's does not", () => {
        const rayquaza = { species: 'Rayquaza', heldItem: null, moves: ['Dragon Ascent'] };
        expect(spriteVariantFor(rayquaza, 'evolved')).toEqual({ mega: 'Mega' });
        expect(spriteVariantFor(rayquaza, 'held-stone')).toEqual({});
    });
});

/**
 * The forme a Pokémon is kept in (the Register's switch, roster `forme`) is
 * how it looks outside a dungeon (owner playtest 2026-12-10: a Meloetta
 * switched to Pirouette still walked the town as Aria). In a dungeon the
 * body's own forme wins (`inBodyForme`).
 */
describe('spriteVariantFor — the forme a Pokémon is kept in', () => {
    const meloetta = { species: 'Meloetta', moves: ['Relic Song', 'Psychic'] };
    const PIROUETTE = speciesFormVariant('Meloetta-Pirouette')!;

    it('draws a Meloetta kept in Pirouette as Pirouette, shiny included, under any town rule', () => {
        expect(PIROUETTE).toBe('0001');
        expect(spriteVariantFor({ ...meloetta, forme: 'Pirouette' })).toEqual({ form: PIROUETTE });
        expect(spriteVariantFor({ ...meloetta, forme: 'Pirouette', shiny: true }, 'held-stone')).toEqual({
            shiny: true,
            form: PIROUETTE,
        });
    });

    it('draws Aria with no forme kept, and when Relic Song is forgotten (it would enter as Aria)', () => {
        expect(spriteVariantFor(meloetta)).toEqual({});
        expect(spriteVariantFor({ species: 'Meloetta', moves: ['Psychic'], forme: 'Pirouette' })).toEqual({});
        expect(spriteVariantFor({ species: 'Meloetta', forme: 'Pirouette' })).toEqual({});
    });

    it('a different coat key for each forme, so the walker repaints on a switch', () => {
        expect(spriteVariantKey(spriteVariantFor({ ...meloetta, forme: 'Pirouette' }))).not.toBe(
            spriteVariantKey(spriteVariantFor(meloetta)),
        );
    });

    it('a dungeon body draws the forme it is IN, never the one it is kept in', () => {
        const kept = { ...meloetta, forme: 'Pirouette', shiny: true };
        // Sang Relic Song back to Aria: no forme on the body.
        expect(inBodyForme(kept, undefined)).not.toHaveProperty('forme');
        expect(spriteVariantFor(inBodyForme(kept, undefined))).toEqual({ shiny: true });
        expect(spriteVariantFor(inBodyForme(kept, 'Meloetta-Pirouette'))).toEqual({ shiny: true, form: PIROUETTE });
        // An Aria-kept Meloetta that sang into Pirouette.
        expect(spriteVariantFor(inBodyForme(meloetta, 'Meloetta-Pirouette'))).toEqual({ form: PIROUETTE });
    });
});

describe('a peer coat, from presence', () => {
    it('shiny everywhere; the fought forme in a dungeon, the held-stone forme in town', () => {
        const peer = { species: 'Charizard', shiny: 1, mega: 'Mega-X' };
        expect(peerSpriteVariant(peer, 'dungeon')).toEqual({ shiny: true, mega: 'Mega-X' });
        // The last forme fought in never leaks into town.
        expect(peerSpriteVariant(peer, 'town')).toEqual({ shiny: true });
        // A held item's Primal or Origin forme has a key of its own (doc 109).
        expect(peerSpriteVariant({ species: 'Kyogre', tf: 'Primal' }, 'town')).toEqual({ form: '0001' });
        expect(peerSpriteVariant({ species: 'Dialga', tf: 'Origin', shiny: 1 }, 'town')).toEqual({ shiny: true, form: '0001' });
        expect(peerSpriteVariant({ species: 'Dialga', tf: 'Origin' }, 'dungeon')).toEqual({});
        expect(peerSpriteVariant({ species: 'Dialga', tf: 'Primal' }, 'town')).toEqual({});
        // So has the form of a fusion (doc 113).
        expect(peerSpriteVariant({ species: 'Kyurem', tf: 'White' }, 'town')).toEqual({ form: '0002' });
        expect(peerSpriteVariant({ species: 'Zekrom', tf: 'Black' }, 'town')).toEqual({});
        expect(peerSpriteVariant({ ...peer, tm: 'Mega-Y' }, 'town')).toEqual({ shiny: true, mega: 'Mega-Y' });
        // And the town forme never stands in for a dungeon one.
        expect(peerSpriteVariant({ tm: 'Mega' }, 'dungeon')).toEqual({});
        expect(peerSpriteVariant({}, 'dungeon')).toEqual({});
    });

    it('the identity a ghost is keyed on changes with the coat', () => {
        const base = peerSpriteIdentity({ species: 'Eevee' }, 'town');
        expect(peerSpriteIdentity({ species: 'Eevee', shiny: 1 }, 'town')).not.toBe(base);
        expect(peerSpriteIdentity({ species: 'Eevee', mega: 'Mega' }, 'town')).toBe(base);
        // A held stone given or taken in town rebuilds the ghost.
        expect(peerSpriteIdentity({ species: 'Lucario', tm: 'Mega' }, 'town'))
            .not.toBe(peerSpriteIdentity({ species: 'Lucario' }, 'town'));
    });

    it("draws a move's dungeon forme (presence fm) as its form, and never in town", () => {
        const pirouette = { species: 'Meloetta', fm: 'Meloetta-Pirouette', shiny: 1 };
        expect(peerSpriteVariant(pirouette, 'dungeon')).toEqual({
            shiny: true,
            form: speciesFormVariant('Meloetta-Pirouette'),
        });
        expect(speciesFormVariant('Meloetta-Pirouette')).toBeTruthy();
        // A battle state: town draws the species as it is.
        expect(peerSpriteVariant(pirouette, 'town')).toEqual({ shiny: true });
        // The base forme, a forme the table does not name, and another
        // species' forme draw the base art.
        expect(peerSpriteVariant({ species: 'Meloetta', fm: '' }, 'dungeon')).toEqual({});
        expect(peerSpriteVariant({ species: 'Meloetta', fm: 'Meloetta' }, 'dungeon')).toEqual({});
        expect(peerSpriteVariant({ species: 'Pikachu', fm: 'Meloetta-Pirouette' }, 'dungeon')).toEqual({});
    });

    it("draws a teammate in its species' own form, in town and in a dungeon", () => {
        for (const where of ['town', 'dungeon'] as const) {
            expect(peerSpriteVariant({ species: 'Marowak-Alola' }, where)).toEqual({ form: '0001' });
            expect(peerSpriteVariant({ species: 'Marowak-Alola', shiny: 1 }, where)).toEqual({ shiny: true, form: '0001' });
            expect(peerSpriteVariant({ species: 'Marowak' }, where)).toEqual({});
            // As the roster entry it is announced from is drawn on its owner's screen.
            expect(peerSpriteVariant({ species: 'Meowstic-F' }, where)).toEqual(spriteVariantFor({ species: 'Meowstic-F' }));
        }
    });

    it("keeps its own form beside another species' forme", () => {
        expect(peerSpriteVariant({ species: 'Marowak-Alola', fm: 'Meloetta-Pirouette' }, 'dungeon')).toEqual({ form: '0001' });
    });

    it('rebuilds a dungeon ghost when a move changes its forme, and back', () => {
        const aria = peerSpriteIdentity({ species: 'Meloetta', fm: '' }, 'dungeon');
        const pirouette = peerSpriteIdentity({ species: 'Meloetta', fm: 'Meloetta-Pirouette' }, 'dungeon');
        expect(pirouette).not.toBe(aria);
        expect(peerSpriteIdentity({ species: 'Meloetta' }, 'dungeon')).toBe(aria);
        expect(peerSpriteIdentity({ species: 'Meloetta', fm: 'Meloetta-Pirouette' }, 'town'))
            .toBe(peerSpriteIdentity({ species: 'Meloetta' }, 'town'));
    });
});

describe('spriteVariantKey', () => {
    it('is distinct for every coat, and empty for the base', () => {
        const keys = [
            spriteVariantKey({}),
            spriteVariantKey({ shiny: true }),
            spriteVariantKey({ mega: 'Mega-X' }),
            spriteVariantKey({ shiny: true, mega: 'Mega-X' }),
            spriteVariantKey({ mega: 'Mega-Y' }),
            // a fixed NPC coat must never share a manager with the base coat
            spriteVariantKey({ variantId: '0001' }),
            // an arrived form is a coat of its own, shiny or not
            spriteVariantKey({ form: '0001' }),
            spriteVariantKey({ shiny: true, form: '0001' }),
            spriteVariantKey({ form: '0026' }),
        ];
        expect(keys[0]).toBe('');
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe('the variant a manifest draws (player report 2026-12-03: Gimmighoul)', () => {
    const coat = (id: string, name: string) => ({ animations: {}, metadata: { id, name, path: id.replace(/\//g, '_') } });
    /** Gimmighoul 0999 on the live CDN: a default (Chest) it does not carry. */
    const GIMMIGHOUL = {
        default_variant: '0000',
        variants: { '0001': coat('0001', 'Roaming'), '0001/0001': coat('0001/0001', 'Roaming_Shiny') },
    };
    const PIKACHU = {
        default_variant: '0000',
        variants: { '0000': coat('0000', '0000'), '0000/0001': coat('0000/0001', 'Shiny') },
    };

    it('draws the default when the manifest carries it, else its first variant', () => {
        expect(baseVariantId(PIKACHU)).toBe('0000');
        expect(baseVariantId(GIMMIGHOUL)).toBe('0001');
        expect(baseVariantId({ default_variant: '0000', variants: {} })).toBeUndefined();
    });

    it('a shiny of a stand-in form wears that form\'s shiny coat', () => {
        expect(drawnVariantId(GIMMIGHOUL)).toBe('0001');
        expect(drawnVariantId(GIMMIGHOUL, { shiny: true })).toBe('0001/0001');
        // pickSpriteVariant alone reads Roaming_Shiny as another form and skips it.
        expect(pickSpriteVariant(Object.values(GIMMIGHOUL.variants).map(v => v.metadata), { shiny: true })).toBeUndefined();
    });

    it('a coat or form asked for wins, and a missing one draws the base', () => {
        expect(drawnVariantId(PIKACHU, { shiny: true })).toBe('0000/0001');
        expect(drawnVariantId(PIKACHU, { form: '0013' })).toBe('0000');
        expect(drawnVariantId(GIMMIGHOUL, { form: '0001', shiny: true })).toBe('0001/0001');
    });
});

describe('Oricorio draws each style as its own form (player report 2026-12-08: Baile drew Pom-Pom)', () => {
    const coat = (id: string, name: string) => ({ animations: {}, metadata: { id, name, path: id.replace(/\//g, '_') } });
    /**
     * 0741 as SpriteCollab lays it out, and as the CDN serves it since the
     * 2026-12-09 re-ingest (#6011): Baile at the root, the other styles as
     * forms 0001-0003.
     */
    const UPSTREAM = {
        default_variant: '0000',
        variants: {
            '0000': coat('0000', '0000'),
            '0000/0001': coat('0000/0001', 'Shiny'),
            '0001': coat('0001', 'Pom_Pom'),
            '0001/0001': coat('0001/0001', 'Pom_Pom_Shiny'),
            '0002': coat('0002', 'Pa_U'),
            '0002/0001': coat('0002/0001', 'Pa_U_Shiny'),
            '0003': coat('0003', 'Sensu'),
            '0003/0001': coat('0003/0001', 'Sensu_Shiny'),
        },
    };
    /** 0741 on the CDN until 2026-12-09: ingested from a SpriteCollab pin older than three of the styles. */
    const POM_POM_ONLY = {
        default_variant: '0000',
        variants: { '0001': coat('0001', 'Pom_Pom'), '0001/0001': coat('0001/0001', 'Pom_Pom_Shiny') },
    };
    const STYLES = [
        ['Oricorio', null, '0000'],
        ['Oricorio-Pom-Pom', '0001', '0001'],
        ["Oricorio-Pa'u", '0002', '0002'],
        ['Oricorio-Sensu', '0003', '0003'],
    ] as const;

    it.each(STYLES)('%s asks for form %s', (species, form) => {
        expect(speciesFormVariant(species)).toBe(form);
    });

    it.each(STYLES)('%s draws its own style, plain and shiny, once the manifest carries it', (species, _form, drawn) => {
        const want = spriteVariantFor({ species });
        expect(drawnVariantId(UPSTREAM, want)).toBe(drawn);
        expect(drawnVariantId(UPSTREAM, spriteVariantFor({ species, shiny: true }))).toBe(`${drawn}/0001`);
    });

    it('with only Pom-Pom in the manifest every style stands in as Pom-Pom (the art gap, not the mapping)', () => {
        for (const [species] of STYLES) {
            expect(drawnVariantId(POM_POM_ONLY, spriteVariantFor({ species }))).toBe('0001');
        }
    });
});

describe('drawsMegaArt: whether a Mega has a sprite of its own (#7348)', () => {
    /** A variant table as the manifest the loader reads. */
    const manifestOf = (variants: readonly PokemonVariant[]) => ({
        default_variant: '0000',
        variants: Object.fromEntries(variants.map(variant => [variant.id, { animations: {}, metadata: variant }])),
    });
    /** Scizor (0212) on the live CDN (2026-12-18): no Mega art, plain or shiny. */
    const SCIZOR = [
        v('0000', '0000'),
        v('0000/0001', 'Shiny', { is_shiny: true }),
        v('0003', 'Cutscene'),
        v('0003/0001', 'Cutscene_Shiny', { is_shiny: true }),
    ];

    it('Charizard (0006) draws Mega X, plain and shiny, and has no Mega Y', () => {
        const charizard = manifestOf(CHARIZARD);
        expect(drawsMegaArt(charizard, { mega: 'Mega-X' })).toBe(true);
        expect(drawsMegaArt(charizard, { mega: 'Mega-X', shiny: true })).toBe(true);
        expect(drawsMegaArt(charizard, { mega: 'Mega-Y' })).toBe(false);
        expect(drawsMegaArt(charizard, { mega: 'Mega-Y', shiny: true })).toBe(false);
    });

    it('Scizor (0212) has no Mega art: it keeps the base sprite', () => {
        expect(drawsMegaArt(manifestOf(SCIZOR), { mega: 'Mega' })).toBe(false);
        expect(drawsMegaArt(manifestOf(SCIZOR), { mega: 'Mega', shiny: true })).toBe(false);
    });

    it('a shiny whose Mega has only plain art still counts as drawn: it wears the plain Mega', () => {
        const plainMegaOnly = manifestOf([v('0000', '0000'), v('0000/0001', 'Shiny'), v('0001', 'Mega')]);
        expect(drawsMegaArt(plainMegaOnly, { mega: 'Mega', shiny: true })).toBe(true);
    });

    it('reads the variant name, never the CDN flags', () => {
        // A base coat the CDN flagged as a Mega is still the base coat.
        const flaggedBase = manifestOf([v('0000', '0000', { is_mega: true })]);
        expect(drawsMegaArt(flaggedBase, { mega: 'Mega' })).toBe(false);
    });

    it('a manifest with no variants draws nothing of its own', () => {
        expect(drawsMegaArt({ default_variant: '0000', variants: {} }, { mega: 'Mega' })).toBe(false);
    });
});
