import { describe, expect, it } from 'vitest';

import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import { flatModelAsk } from '../../../../shared/config/flat-furniture-3d.config';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { flowerModelId, roomModelId } from '../../../../shared/config/model-registry';
import { flowerLook, type FlowerState } from '../../../../shared/lib/garden/garden';
import { footprintSize, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { home3dModelSpots } from './home-3d-models';
import { homeGrid } from './home-3d-layout';

/**
 * A flower bed stands as its stage's model (the 2D/3D parity audit's gap 2,
 * 2026-11-18), on the garden's day. How the camp stands, tints and waters it
 * is `camp-3d-flower.spec.ts` and `camp-3d-garden.spec.ts`.
 */

const DAY = '2026-11-18';
/** A bed row of the registry over more than one cell, so it stands more than one plant. */
const BED = Object.values(FURNITURE_REGISTRY).find(def => flowerSpeciesOf(def.id) && def.footprint.w * def.footprint.h > 1)!;
const BED_ID = BED.id;
const SPECIES = flowerSpeciesOf(BED_ID)!;

const watered = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: DAY, birthDay: DAY });
const dry = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: '2026-11-17', birthDay: DAY });

function bed(id: string, x: number, y: number, state: FlowerState): PlacedItem {
    return { instanceId: id, furnitureId: BED_ID, x, y, rot: 0, layer: 'floor', state };
}

function room(...placed: PlacedItem[]): RoomLayout {
    return { id: 'main', w: 8, h: 6, placed };
}

describe('home3dModelSpots — flower beds', () => {
    it("stands a bed as its stage's model, the camp's slot, on the middle of its footprint", () => {
        const layout = room(bed('seed', 1, 1, dry('seed')), bed('bloom', 4, 2, dry('bloom')));
        const spots = home3dModelSpots(layout, getFurnitureDef, DAY);
        expect(spots.map(spot => spot.modelId)).toEqual([flowerModelId(SPECIES, 'seed'), flowerModelId(SPECIES, 'bloom')]);
        for (const [spot, item] of spots.map((spot, i) => [spot, layout.placed[i]] as const)) {
            expect(spot.modelId).toBe(camp3dPieceModelId(item, flowerLook(item, DAY), getFurnitureDef));
            const footprint = footprintSize(getFurnitureDef(BED_ID)!, item);
            const centre = gridToWorld(homeGrid(layout), item.x + footprint.w / 2, item.y + footprint.h / 2);
            expect(spot.x).toBeCloseTo(centre.x);
            expect(spot.z).toBeCloseTo(centre.z);
            expect(spot.flower?.species).toBe(SPECIES);
            expect(spot.flower?.cells).toEqual(getFurnitureDef(BED_ID)!.footprint);
        }
    });

    it('wears the look of the day it is given, one file for the bud, the bloom and the wilt', () => {
        const before = home3dModelSpots(room(bed('f', 1, 1, dry('bud'))), getFurnitureDef, DAY)[0];
        const bloomed = home3dModelSpots(room(bed('f', 1, 1, dry('bloom'))), getFurnitureDef, DAY)[0];
        const wilted = home3dModelSpots(room(bed('f', 1, 1, dry('wilted'))), getFurnitureDef, DAY)[0];
        // Bud, bloom and wilt are the one bloom file, posed by its look.
        expect(new Set([before.modelId, bloomed.modelId, wilted.modelId]).size).toBe(1);
        expect([before, bloomed, wilted].map(spot => spot.flower!.look.stage)).toEqual(['bud', 'bloom', 'wilted']);
        // The water does not change the model, only the floor's mark.
        const damp = home3dModelSpots(room(bed('f', 1, 1, watered('bloom'))), getFurnitureDef, DAY)[0];
        expect(damp.modelId).toBe(bloomed.modelId);
        expect([damp.flower!.look.stage, damp.flower!.look.tint]).toEqual([bloomed.flower!.look.stage, bloomed.flower!.look.tint]);
    });

    it('leaves every truly flat floor and rug piece without a model', () => {
        const flat = Object.values(FURNITURE_REGISTRY).find(def =>
            (def.layer === 'floor' || def.layer === 'rug') && !flowerSpeciesOf(def.id) && roomModelId(def.id) === null && flatModelAsk(def) === null);
        expect(flat).toBeDefined();
        const layout = room({ instanceId: 'rug', furnitureId: flat!.id, x: 1, y: 1, rot: 0, layer: flat!.layer });
        expect(home3dModelSpots(layout, getFurnitureDef, DAY)).toEqual([]);
    });
});
