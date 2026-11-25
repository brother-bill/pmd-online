import { describe, expect, it } from 'vitest';
import { WARES_CATALOG } from '@singularity/pmd-contracts';
import { CRAFT_RECIPES } from '../../../shared/config/craft-recipes.config';
import { FURNITURE_SETS, getFurnitureSet } from './furniture-sets.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { AMBIENCE_PARTICLE, LIGHT_TINT, MOOD_BEHAVIOUR, ROOM_EFFECT_FIELDS } from '../../../shared/config/room-effects.config';
import { isCraftGated } from '../../../shared/config/shops/shop.config';

/**
 * The furniture sets table (design doc 58 §4.2.1, H58-L1).
 *
 * Membership lives here and nowhere else, so this spec is what holds it to
 * the registry: a renamed or deleted furniture row turns a set member into a
 * piece nobody can place, and the set into one nobody can finish.
 */

/** The six art-group sets of 2026-10, then the approved whole-room sets in the order they shipped. */
const FIRST_SETS: readonly string[] = ['cottage', 'cafe', 'crystal', 'music', 'spooky', 'winter'];
const WHOLE_ROOM_SETS: readonly string[] = ['hearth', 'brook', 'chart', 'burrow', 'ember'];

describe('FURNITURE_SETS (doc 58 §4.2.1)', () => {
    it('ships the six first sets, then the whole-room sets in the order they shipped, with unique ids', () => {
        expect(FURNITURE_SETS.map(set => set.id)).toEqual([...FIRST_SETS, ...WHOLE_ROOM_SETS]);
        expect(new Set(FURNITURE_SETS.map(set => set.id)).size).toBe(FURNITURE_SETS.length);
        for (const set of FURNITURE_SETS) expect(getFurnitureSet(set.id)).toBe(set);
        expect(getFurnitureSet('not-a-set')).toBeUndefined();
    });

    it('keys every name under story.home.sets', () => {
        for (const set of FURNITURE_SETS) expect(set.nameKey).toBe(`story.home.sets.${set.id}`);
    });

    it('keys every effect line under story.home.set-effects', () => {
        for (const set of FURNITURE_SETS) expect(set.effectKey).toBe(`story.home.set-effects.${set.id}`);
    });

    it('resolves every member in the furniture registry', () => {
        for (const set of FURNITURE_SETS) {
            for (const id of set.members) expect(getFurnitureDef(id), `${set.id}: ${id}`).toBeDefined();
        }
    });

    it('puts no piece in two sets, and no piece in one set twice', () => {
        const owner = new Map<string, string>();
        for (const set of FURNITURE_SETS) {
            for (const id of set.members) {
                expect(owner.get(id), `${id} is in ${owner.get(id)} and ${set.id}`).toBeUndefined();
                owner.set(id, set.id);
            }
        }
    });

    it('holds each first set to 4–6 members and a threshold it can reach', () => {
        for (const set of FURNITURE_SETS.filter(each => FIRST_SETS.includes(each.id))) {
            expect(set.members.length, set.id).toBeGreaterThanOrEqual(4);
            expect(set.members.length, set.id).toBeLessThanOrEqual(6);
            expect(Number.isInteger(set.minPieces), set.id).toBe(true);
            // One piece is not a set, and a threshold above the member count
            // is a set nobody can complete.
            expect(set.minPieces, set.id).toBeGreaterThanOrEqual(2);
            expect(set.minPieces, set.id).toBeLessThanOrEqual(set.members.length);
        }
    });

    it('holds each whole-room set to its approved suite, complete at about two thirds', () => {
        // docs/art/furniture-sets-2026-11/README.md, "Approved": 15 of 22, 14 of 20.
        const approved: Readonly<Record<string, { members: number; minPieces: number; prefix: string }>> = {
            hearth: { members: 22, minPieces: 15, prefix: 'hearth_' },
            brook: { members: 20, minPieces: 14, prefix: 'brook_' },
            chart: { members: 20, minPieces: 14, prefix: 'chart_' },
            burrow: { members: 22, minPieces: 15, prefix: 'burrow_' },
            ember: { members: 22, minPieces: 15, prefix: 'ember_' },
        };
        for (const set of FURNITURE_SETS.filter(each => WHOLE_ROOM_SETS.includes(each.id))) {
            const row = approved[set.id];
            expect(row, set.id).toBeDefined();
            expect(set.members.length, set.id).toBe(row.members);
            expect(set.minPieces, set.id).toBe(row.minPieces);
            // Its existing rows alone cannot complete it: it ships with its NEW rows.
            expect(set.members.filter(id => !id.startsWith(row.prefix)).length, set.id).toBeLessThan(set.minPieces);
        }
        expect(getFurnitureSet('hearth')!.effects).toEqual({ light: 'dawn', mood: 'cosy' });
        expect(getFurnitureSet('brook')!.effects).toEqual({ ambience: 'sparkles', mood: 'restful' });
        expect(getFurnitureSet('chart')!.effects).toEqual({ mood: 'solemn', light: 'candle' });
        expect(getFurnitureSet('burrow')!.effects).toEqual({ mood: 'restful', light: 'moonlit' });
        expect(getFurnitureSet('ember')!.effects).toEqual({ light: 'candle', mood: 'cosy' });
    });

    it('can be finished today: every member is on the Wares roll or crafted', () => {
        const crafted = new Set(
            CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'furniture').map(recipe => recipe.output.id),
        );
        for (const set of FURNITURE_SETS) {
            for (const id of set.members) {
                const def = getFurnitureDef(id)!;
                const onWares = def.source === 'wares' && def.shopWeight > 0 && !isCraftGated('furniture', id);
                expect(onWares || crafted.has(id), `${set.id}: ${id}`).toBe(true);
            }
        }
    });

    it('can be finished indoors: no member is yard-only', () => {
        for (const set of FURNITURE_SETS) {
            for (const id of set.members) expect(getFurnitureDef(id)!.yardOnly, `${set.id}: ${id}`).toBeUndefined();
        }
    });

    it('is what flags the Wares set slots\' pool: WARES_CATALOG marks exactly the members it sells', () => {
        // api-time's two daily set slots draw from the flagged rows, and it has
        // no sets table, so the generated flag must be this table's membership.
        // A set added here needs `pnpm run generate:market-items` and an
        // api-time deploy before the server stocks its pieces.
        const members = new Set(FURNITURE_SETS.flatMap(set => set.members));
        const flagged = WARES_CATALOG.filter(row => row.set === true).map(row => row.id);
        const sold = WARES_CATALOG.filter(row => row.kind === 'furniture' && members.has(row.id)).map(row => row.id);
        expect(flagged).toEqual(sold);
        expect(flagged.length).toBeGreaterThan(0);
    });

    it('gives every set an effect from the closed vocabulary', () => {
        for (const set of FURNITURE_SETS) {
            const fields = Object.keys(set.effects);
            expect(fields.length, set.id).toBeGreaterThan(0);
            for (const field of fields) expect(ROOM_EFFECT_FIELDS as readonly string[], set.id).toContain(field);
            const { ambience, mood, light } = set.effects;
            if (ambience) expect(AMBIENCE_PARTICLE[ambience], set.id).toBeTruthy();
            if (mood) expect(MOOD_BEHAVIOUR[mood], set.id).toBeDefined();
            if (light) expect(LIGHT_TINT[light], set.id).toBeDefined();
        }
    });
});
