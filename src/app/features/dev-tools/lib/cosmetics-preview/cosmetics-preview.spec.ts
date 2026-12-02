import { describe, expect, it } from 'vitest';
import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS, resolveAccessoryPose } from '../../../../shared/lib/sprites/accessory-pose';
import type { AccessoryDefinition, OffsetData } from '../../../../shared/lib/sprites/accessory-pose';
import {
    COSMETIC_CELL,
    COSMETIC_FACINGS,
    COSMETIC_SWEEP_PAGE,
    cosmeticLayout,
    cosmeticsBySlot,
    exportCosmeticNudges,
    facingPlacement,
    fitZoom,
    nudgeCount,
    nudgeSpeciesKey,
    nudgedDefinition,
    parseCosmeticNudges,
    pickedDefinitions,
    stepPick,
    sweepPage,
    sweepPages,
    withNudge,
    withoutNudge,
} from './cosmetics-preview';
import type { CosmeticColumn } from './cosmetics-preview';

const piece = (id: string): AccessoryDefinition => ACCESSORIES.find(def => def.id === id)!;

/** One head dot at (10, 20) in every facing's first frame. */
const OFFSETS: OffsetData = COSMETIC_FACINGS.map((_, direction) => ({
    direction,
    frames: [{ black: [{ x: 10, y: 20 }], green: [{ x: 10, y: 30 }] }],
}));
const frameOf = (facing: (typeof COSMETIC_FACINGS)[number]) => ({
    animation: 'Idle', direction: facing, directionIndex: COSMETIC_FACINGS.indexOf(facing), index: 0,
});

describe('the cosmetics catalogue by slot', () => {
    it('lists every slot the game has, and every piece once, in its own slot', () => {
        const bySlot = cosmeticsBySlot();
        expect(Object.keys(bySlot)).toEqual([...ACCESSORY_SLOTS]);
        const listed = ACCESSORY_SLOTS.flatMap(slot => bySlot[slot]);
        expect(listed).toHaveLength(ACCESSORIES.length);
        for (const slot of ACCESSORY_SLOTS) for (const def of bySlot[slot]) expect(def.slot).toBe(slot);
    });

    it('wears one piece a slot through the game\'s selector, and steps through "none" at the ends', () => {
        expect(pickedDefinitions({ hat: 'top-hat', face: 'sunglasses' }).map(d => d.id)).toEqual(['top-hat', 'sunglasses']);
        expect(pickedDefinitions({ hat: 'no-such-hat' })).toEqual([]);
        const hats = cosmeticsBySlot().hat.map(d => d.id);
        expect(stepPick('hat', undefined, 1)).toBe(hats[0]);
        expect(stepPick('hat', hats[0], -1)).toBeUndefined();
        expect(stepPick('hat', undefined, -1)).toBe(hats.at(-1));
    });
});

describe('a nudge goes through the game\'s own placement', () => {
    it('moves the piece by the nudge in that facing only, as resolveAccessoryPose places it', () => {
        const glasses = piece('sunglasses');
        const nudged = nudgedDefinition(glasses, { right: { dx: 1, dy: 3 } });
        const before = resolveAccessoryPose(glasses, frameOf('right'), OFFSETS)!;
        const after = resolveAccessoryPose(nudged, frameOf('right'), OFFSETS)!;
        expect(after.x - before.x).toBe(1);
        expect(after.y - before.y).toBe(3);
        // Every other facing is where it was, hidden ones still hidden.
        for (const facing of COSMETIC_FACINGS.filter(f => f !== 'right')) {
            expect(resolveAccessoryPose(nudged, frameOf(facing), OFFSETS)).toEqual(resolveAccessoryPose(glasses, frameOf(facing), OFFSETS));
        }
        expect(facingPlacement(nudged, 'right').rotation).toBe(facingPlacement(glasses, 'right').rotation);
    });

    it('adds to a facing that only inherits the base offset, and leaves the definition alone without nudges', () => {
        const hat = piece('top-hat');
        expect(nudgedDefinition(hat, undefined)).toBe(hat);
        expect(nudgedDefinition(hat, { down: { dx: 0, dy: 0 } })).toBe(hat);
        const down = facingPlacement(nudgedDefinition(hat, { down: { dx: -2, dy: 1 } }), 'down');
        expect(down.offset).toEqual({ x: hat.placement.offset.x - 2, y: hat.placement.offset.y + 1 });
    });

    it('carries a nudge through a frame rule that sets an offset of its own', () => {
        const ruled: AccessoryDefinition = {
            ...piece('top-hat'),
            frameRules: [{ animation: 'Idle', frames: [0], placement: { offset: { x: 5, y: 5 } } }],
        };
        const pose = resolveAccessoryPose(nudgedDefinition(ruled, { left: { dx: 2, dy: 0 } }), frameOf('left'), OFFSETS)!;
        expect(pose.x).toBe(10 + 5 + 2);
        const other = resolveAccessoryPose(nudgedDefinition(ruled, { left: { dx: 2, dy: 0 } }), frameOf('right'), OFFSETS)!;
        expect(other.x).toBe(10 + 5);
    });
});

describe('the nudge store', () => {
    it('adds up per species, slot and facing, and drops a nudge brought back to zero', () => {
        let store = withNudge({}, '0393', 'face', 'right', { dx: 0, dy: 1 }, 'sunglasses');
        store = withNudge(store, '0393', 'face', 'right', { dx: 0, dy: 1 }, 'sunglasses');
        store = withNudge(store, '0393', 'hat', 'left', { dx: 1, dy: 0 });
        expect(store['0393']?.face?.right).toEqual({ dx: 0, dy: 2, seenWith: 'sunglasses' });
        expect(nudgeCount(store)).toBe(2);
        store = withNudge(store, '0393', 'hat', 'left', { dx: -1, dy: 0 });
        expect(store['0393']?.hat).toBeUndefined();
        store = withoutNudge(store, '0393', 'face', 'right');
        expect(store).toEqual({});
    });

    it('reads back what it wrote, and drops what does not read cleanly', () => {
        const store = withNudge({}, '0025:0000/0001', 'neck', 'down', { dx: -3, dy: 2 }, 'bow-tie');
        expect(parseCosmeticNudges(JSON.parse(JSON.stringify(store)))).toEqual(store);
        expect(parseCosmeticNudges(null)).toEqual({});
        expect(parseCosmeticNudges({
            '0393': { face: { right: { dx: 1.5, dy: 0 }, left: { dx: 1, dy: 0, seenWith: 'not-a-piece' } }, cape: { down: { dx: 1, dy: 1 } } },
            'not a species': { hat: { down: { dx: 1, dy: 1 } } },
        })).toEqual({ '0393': { face: { left: { dx: 1, dy: 0 } } } });
    });

    it('keys a form by its variant, and a shiny coat by its species', () => {
        const traits = { shiny: false, mega: false, female: false, otherForm: false };
        expect(nudgeSpeciesKey('0393', null)).toBe('0393');
        expect(nudgeSpeciesKey('0393', { id: '0000', isDefault: true, traits })).toBe('0393');
        expect(nudgeSpeciesKey('0393', { id: '0000/0001', isDefault: false, traits: { ...traits, shiny: true } })).toBe('0393');
        expect(nudgeSpeciesKey('0006', { id: '0001', isDefault: false, traits: { ...traits, mega: true } })).toBe('0006:0001');
    });

    it('exports flat rows with the piece\'s offset before and after', () => {
        const store = withNudge({}, '0393', 'face', 'right', { dx: 0, dy: 3 }, 'sunglasses');
        const data = exportCosmeticNudges(store, id => (id === '0393' ? 'Piplup' : null), new Date('2026-12-02T00:00:00Z'));
        const was = facingPlacement(piece('sunglasses'), 'right').offset;
        expect(data).toEqual({
            kind: 'pmd-cosmetic-nudges',
            version: 1,
            exportedAt: '2026-12-02T00:00:00.000Z',
            unit: 'art-px',
            rows: [{
                species: '0393', name: 'Piplup', slot: 'face', facing: 'right', dx: 0, dy: 3,
                piece: 'sunglasses', offsetWas: was, offsetNow: { x: was.x, y: was.y + 3 },
            }],
        });
    });
});

describe('the canvas grid', () => {
    const columns: CosmeticColumn[] = COSMETIC_FACINGS.map(direction => ({
        key: direction, species: '0393', variantId: null, direction, cosmetics: [], label: direction, selected: direction === 'right',
    }));

    it('draws eight facings per animation: a zoomed band per ground, then a 1x band split light | dark', () => {
        const layout = cosmeticLayout(columns, { animations: ['Idle', 'Walk'], grounds: ['light', 'dark'], perRow: 8 });
        expect(layout.width).toBe(8 * COSMETIC_CELL.width);
        expect(layout.height).toBe(2 * (2 * COSMETIC_CELL.zoomHeight + COSMETIC_CELL.oneHeight));
        const idleZoom = layout.cells.filter(c => c.animation === 'Idle' && c.zoom === 'fit');
        expect(idleZoom).toHaveLength(16);
        expect(new Set(idleZoom.map(c => c.direction)).size).toBe(8);
        const oneX = layout.cells.filter(c => c.animation === 'Walk' && c.zoom === 'one');
        expect(oneX.map(c => c.ground)).toEqual(Array.from({ length: 8 }, () => ['light', 'dark']).flat());
        expect(new Set(layout.cells.map(c => c.key)).size).toBe(layout.cells.length);
        // Column labels on the first band only, the band's label on its first column.
        expect(layout.cells.filter(c => c.columnLabel).map(c => c.columnLabel)).toEqual([...COSMETIC_FACINGS]);
        expect(layout.cells.filter(c => c.rowLabel).map(c => c.rowLabel)).toEqual([
            'Idle · light', 'Idle · dark', 'Idle · 1x', 'Walk · light', 'Walk · dark', 'Walk · 1x',
        ]);
    });

    it('wraps a sweep into blocks, and one ground shows one zoomed band', () => {
        const many = Array.from({ length: 12 }, (_, i) => ({ ...columns[0], key: `c${i}` }));
        const layout = cosmeticLayout(many, { animations: ['Idle'], grounds: ['dark'], perRow: 6 });
        expect(layout.width).toBe(6 * COSMETIC_CELL.width);
        expect(layout.cells.filter(c => c.zoom === 'fit').every(c => c.ground === 'dark')).toBe(true);
        expect(layout.height).toBe(2 * (COSMETIC_CELL.zoomHeight + COSMETIC_CELL.oneHeight) + COSMETIC_CELL.gap);
    });

    it('zooms by whole steps to fit the box, never under 1 or over 6', () => {
        expect(fitZoom([24, 32], { width: 96, height: 136 })).toBe(3);
        expect(fitZoom([200, 200], { width: 96, height: 136 })).toBe(1);
        expect(fitZoom([4, 4], { width: 96, height: 136 })).toBe(6);
        expect(fitZoom(null, { width: 96, height: 136 })).toBe(1);
    });

    it('pages a sweep, wrapping at both ends', () => {
        const entries = Array.from({ length: COSMETIC_SWEEP_PAGE * 2 + 1 }, (_, i) => i);
        expect(sweepPages(entries.length)).toBe(3);
        expect(sweepPages(0)).toBe(1);
        expect(sweepPage(entries, 2).rows).toEqual([COSMETIC_SWEEP_PAGE * 2]);
        expect(sweepPage(entries, 3).page).toBe(0);
        expect(sweepPage(entries, -1).page).toBe(2);
    });
});
