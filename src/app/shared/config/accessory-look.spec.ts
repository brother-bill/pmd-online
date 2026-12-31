import { describe, expect, it } from 'vitest';
import {
    ACCESSORY_FIT_FACINGS,
    ACCESSORY_FIT_MAX_TOKENS,
    ACCESSORY_FIT_REACH,
    ACCESSORY_FIT_RULES,
    ACCESSORY_FIT_SLOTS,
    WORLD_PRESENCE_LIMITS,
    type AccessoryFit,
    type AccessoryNudge,
} from '@singularity/pmd-contracts';
import {
    ACCESSORIES,
    formatAccessoryLook,
    normalizeAccessoryLook,
    parseAccessoryIds,
    parseAccessoryLook,
    selectAccessories,
    wornAccessoryFit,
} from './accessories.config';
import { ACCESSORY_SLOTS } from '../lib/sprites/accessory-pose';
import type { AccessoryDefinition, AccessorySlot } from '../lib/sprites/accessory-pose';

/**
 * The look string with a cosmetic nudge in it (parent #7316): catalog ids,
 * then the nudges' fit tokens (pmd-contracts `accessory-fit.ts`). The
 * rules and token grammar are that file's and its spec's; this pins the
 * client's half and what an older client makes of the new string.
 */

/** A build from before the nudge, as `parseAccessoryIds` was then. */
function olderClientIds(value: unknown): string[] {
    const oldMax = ACCESSORIES.map(def => def.id).join(',').length;
    if (typeof value !== 'string' || value.length > oldMax) return [];
    return selectAccessories(value.split(',')).map(def => def.id);
}

/** The longest catalog id in each slot, in catalog order (as a look keeps them). */
function longestPerSlot(): AccessoryDefinition[] {
    return selectAccessories(
        ACCESSORY_SLOTS.map(
            slot => ACCESSORIES.filter(def => def.slot === slot).sort((a, b) => b.id.length - a.id.length)[0].id,
        ),
    );
}

const CORNER: AccessoryNudge = {
    x: ACCESSORY_FIT_REACH.x.max,
    y: ACCESSORY_FIT_REACH.y.max,
    rotation: ACCESSORY_FIT_RULES.rotation.max,
    layer: 'behind',
};

/** Every slot, and every facing of it, at the far corner of every range: the longest tokens. */
const MAXIMAL_FIT: AccessoryFit = Object.fromEntries(
    ACCESSORY_FIT_SLOTS.map(slot => [
        slot,
        { ...CORNER, facings: Object.fromEntries(ACCESSORY_FIT_FACINGS.map(facing => [facing, CORNER])) },
    ]),
);

describe('the accessory look with a nudge (parent #7316)', () => {
    it('has the same slots as the contract, in the same order', () => {
        expect([...ACCESSORY_SLOTS]).toEqual([...ACCESSORY_FIT_SLOTS]);
        const slot: AccessorySlot = ACCESSORY_FIT_SLOTS[0];
        expect(slot).toBe('hat');
    });

    it('spells no catalog id with an underscore, so no id can read as a fit token', () => {
        const id = new RegExp(`^[a-z0-9][a-z0-9-]{0,${WORLD_PRESENCE_LIMITS.accessoryIdMaxChars - 1}}$`);
        for (const def of ACCESSORIES) expect(def.id).toMatch(id);
    });

    it('reads a legacy string as the same ids and no nudge', () => {
        for (const legacy of ['', 'straw-hat', 'sunglasses,golden-toque,bow-tie', 'not-a-piece']) {
            expect(parseAccessoryLook(legacy)).toEqual({ ids: parseAccessoryIds(legacy), fit: {} });
        }
        expect(parseAccessoryLook(undefined)).toEqual({ ids: [], fit: {} });
        expect(parseAccessoryLook(42)).toEqual({ ids: [], fit: {} });
    });

    it('round-trips ids and their nudges', () => {
        const fit: AccessoryFit = {
            hat: { x: 2, y: -1, rotation: 15, layer: 'behind' },
            neck: { x: -6, y: 8, rotation: 0, layer: 'front' },
        };
        const look = formatAccessoryLook(['straw-hat', 'gold-pendant'], fit);
        expect(look).toBe('straw-hat,gold-pendant,hat_2_-1_b_r15,neck_-6_8_f');
        expect(parseAccessoryLook(look)).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit });
    });

    it('round-trips a single facing\'s own nudge, beside a slot with none', () => {
        const fit: AccessoryFit = {
            hat: { x: 0, y: 1, rotation: 0, layer: 'auto', facings: { 'up-right': { x: 1, y: -3, rotation: 5, layer: 'auto' } } },
            neck: { x: -6, y: 8, rotation: 0, layer: 'front' },
        };
        const look = formatAccessoryLook(['straw-hat', 'gold-pendant'], fit);
        expect(look).toMatch(/^straw-hat,gold-pendant,hat_[0-9a-z]{27},neck_-6_8_f$/);
        expect(parseAccessoryLook(look)).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit });
        // Presence sends and receives through this.
        expect(normalizeAccessoryLook(look)).toBe(look);
        // Swapped, the hat keeps its facings; taken off, they go with it.
        expect(parseAccessoryLook(formatAccessoryLook(['top-hat'], fit)).fit).toEqual({ hat: fit.hat });
        expect(formatAccessoryLook(['gold-pendant'], fit)).toBe('gold-pendant,neck_-6_8_f');
    });

    it('writes a string from before the facings back byte for byte', () => {
        for (const legacy of [
            '',
            'straw-hat',
            'straw-hat,gold-pendant',
            'straw-hat,hat_1_1',
            'straw-hat,gold-pendant,hat_2_-1_b_r15,neck_-6_8_f',
            'straw-hat,gold-pendant,hat_-6_-8_b_r-30,neck_-6_-8_b_r-30',
        ]) {
            expect(normalizeAccessoryLook(legacy)).toBe(legacy);
        }
    });

    it('takes the whole catalog with every nudge at its furthest, the longest string there is', () => {
        const ids = ACCESSORIES.map(def => def.id);
        const tokens = formatAccessoryLook(ids, MAXIMAL_FIT).split(',').slice(-ACCESSORY_FIT_MAX_TOKENS);
        expect(parseAccessoryLook([...ids, ...tokens].join(',')).fit).toEqual(MAXIMAL_FIT);
        expect(parseAccessoryLook([...ids, ...tokens, 'x'].join(','))).toEqual({ ids: [], fit: {} });
    });

    it('writes a look with no nudge exactly as the ids alone', () => {
        expect(formatAccessoryLook(['straw-hat', 'gold-pendant'], {})).toBe('straw-hat,gold-pendant');
        expect(
            formatAccessoryLook(['straw-hat'], { hat: { x: 0, y: 0, rotation: 0, layer: 'auto' } }),
        ).toBe('straw-hat');
    });

    it('drops the nudge of a slot with nothing worn, on write and on read', () => {
        const fit: AccessoryFit = {
            hat: { x: 1, y: 1, rotation: 0, layer: 'auto' },
            face: { x: 3, y: 0, rotation: 0, layer: 'auto' },
        };
        expect(formatAccessoryLook(['straw-hat'], fit)).toBe('straw-hat,hat_1_1');
        // "No hat": the hat's nudge goes with it.
        expect(formatAccessoryLook([], fit)).toBe('');
        expect(parseAccessoryLook('straw-hat,face_3_0,hat_1_1')).toEqual({
            ids: ['straw-hat'],
            fit: { hat: { x: 1, y: 1, rotation: 0, layer: 'auto' } },
        });
        expect(parseAccessoryLook('face_3_0')).toEqual({ ids: [], fit: {} });
    });

    it('keeps a slot’s nudge when the piece in it is swapped', () => {
        const { fit } = parseAccessoryLook(formatAccessoryLook(['straw-hat'], { hat: { x: 2, y: 0, rotation: 5, layer: 'auto' } }));
        expect(formatAccessoryLook(['top-hat'], fit)).toBe('top-hat,hat_2_0_r5');
    });

    it('reads a new string on an older client as the same ids', () => {
        const ids = longestPerSlot().map(def => def.id);
        const look = formatAccessoryLook(ids, MAXIMAL_FIT);
        expect(look.split(',')).toHaveLength(ids.length + ACCESSORY_FIT_MAX_TOKENS);
        expect(olderClientIds(look)).toEqual(ids);
        expect(parseAccessoryIds(look)).toEqual(ids);
        expect(parseAccessoryLook(look).ids).toEqual(ids);
    });

    it('keeps a nudge past ±6 and ±8, and writes one inside them as it always was', () => {
        const fit: AccessoryFit = {
            hat: { x: 2, y: -1, rotation: 0, layer: 'auto' },
            neck: { x: -20, y: 31, rotation: 5, layer: 'front', facings: { left: { x: 14, y: -9, rotation: 0, layer: 'auto' } } },
        };
        const look = formatAccessoryLook(['straw-hat', 'gold-pendant'], fit);
        expect(look).toMatch(/^straw-hat,gold-pendant,hat_2_-1,[0-9a-z]_[0-9a-z]*$/);
        expect(parseAccessoryLook(look)).toEqual({ ids: ['straw-hat', 'gold-pendant'], fit });
        expect(normalizeAccessoryLook(look)).toBe(look);
    });

    it('stays at most an id a slot and the contract\'s most tokens, whatever it is given', () => {
        const everything = ACCESSORIES.map(def => def.id);
        const look = formatAccessoryLook([...everything, ...everything], MAXIMAL_FIT);
        const entries = look.split(',');
        expect(entries.length).toBeLessThanOrEqual(ACCESSORY_SLOTS.length + ACCESSORY_FIT_MAX_TOKENS);
        expect(entries.length).toBeLessThanOrEqual(WORLD_PRESENCE_LIMITS.accessoriesMax);
        for (const entry of entries) expect(entry.length).toBeLessThanOrEqual(WORLD_PRESENCE_LIMITS.accessoryIdMaxChars);
        expect(parseAccessoryLook(look)).toEqual({ ids: selectAccessories(everything).map(def => def.id), fit: MAXIMAL_FIT });
    });

    it('still refuses a string longer than any honest look', () => {
        const ids = longestPerSlot().map(def => def.id);
        const padded = `${formatAccessoryLook(ids, MAXIMAL_FIT)},${'x'.repeat(10_000)}`;
        expect(parseAccessoryLook(padded)).toEqual({ ids: [], fit: {} });
    });
});

describe('wornAccessoryFit: the nudges a changed look keeps (parent #7316)', () => {
    const hat = { x: 2, y: -1, rotation: 15, layer: 'behind' as const };
    const face = { x: 1, y: 1, rotation: 0, layer: 'auto' as const };

    it('keeps each worn slot\'s nudge, a swapped piece included, and drops an empty slot\'s', () => {
        expect(wornAccessoryFit(['top-hat'], { hat, face })).toEqual({ hat });
        expect(wornAccessoryFit(['straw-hat', 'monocle'], { hat, face })).toEqual({ hat, face });
        expect(wornAccessoryFit([], { hat, face })).toEqual({});
    });

    it('reads the ids as a look does: an unknown id or a second hat wears nothing more', () => {
        expect(wornAccessoryFit(['not-a-hat'], { hat })).toEqual({});
        expect(wornAccessoryFit(['straw-hat', 'top-hat'], { hat, face })).toEqual({ hat });
    });

    it('is what formatAccessoryLook keeps', () => {
        const fit: AccessoryFit = { hat, face };
        expect(parseAccessoryLook(formatAccessoryLook(['straw-hat'], fit)).fit).toEqual(wornAccessoryFit(['straw-hat'], fit));
    });
});
