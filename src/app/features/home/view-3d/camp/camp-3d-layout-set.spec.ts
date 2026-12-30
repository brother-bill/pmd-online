import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { LAID_CAMPS, laidStage } from '../../../../../testing/camp-walk-ground';
import { layoutKind } from '../../config/camp-layout';
import { campLayoutRow } from '../../config/season-models.config';
import { CampLayoutLayer } from './camp-3d-layout';
import { laidOut } from './camp-3d-layout-set';
import { foliageUniforms } from './camp-3d-materials';
import { campSeasonSet } from './camp-3d-season';

describe.each(LAID_CAMPS)('%s laid out by hand', camp => {
    const { layout, world, facts } = laidStage(camp);

    it('has whole outlines, and its decks on bridges', () => {
        expect(layout.pieces.length).toBeGreaterThan(100);
        expect(layout.solids!.length).toBeGreaterThan(50);
        for (const outline of layout.solids!) {
            expect(outline.length % 2).toBe(0);
            expect(outline.length).toBeGreaterThanOrEqual(6);
            expect(outline.every(Number.isFinite)).toBe(true);
        }
        for (const deck of layout.decks!) {
            expect(layout.pieces[deck.piece].m).toContain('bridge');
            expect(deck.w > 0 && deck.h > 0).toBe(true);
            expect(deck.tops.length).toBeGreaterThan(2);
        }
    });

    it('asks for one file, and stands the walkers on the ground it reshaped', async () => {
        const set = await laidOut(campSeasonSet(camp, 'summer')!, camp, 'summer');
        expect(set.registry['camp_layout']).toEqual(campLayoutRow(camp));
        expect(Object.keys(set.registry).filter(id => id.startsWith('camp_layout'))).toEqual(['camp_layout']);
        const field = set.stepField!(world);
        const at = field.toWorld(facts.yardOrigin.x, facts.yardOrigin.y);
        expect(at.y).toBeCloseTo(world.heightAt(at.x, at.z), 6);
        for (const { x, y, w, h } of layout.decks!) {
            const mid = field.toWorld(x + w / 2, y + h / 2);
            expect(mid.y).toBeGreaterThan(world.heightAt(mid.x, mid.z) + 0.2);
        }
    });
});

it('leaves out part of the ground\'s cover where the setting says so, evenly over the camp, and nothing solid', async () => {
    const { layout, world } = laidStage('forest');
    const layer = new CampLayoutLayer(layout, world, { load: async () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()) }, foliageUniforms(), 'summer');
    await layer.stand();
    const shown = () => Object.fromEntries(layer.meshes.map(mesh => [mesh.name.replace('camp-layout:', ''), mesh.count]));
    const all = shown();
    layer.applyGraphics({ coverShare: 0.25 });
    const thin = shown();
    const cover = Object.keys(all).filter(model => ['bush', 'plant', 'bloom', 'grass'].includes(layoutKind(model)));
    expect(cover.length).toBeGreaterThan(3);
    for (const model of Object.keys(all)) expect(thin[model], model).toBe(cover.includes(model) ? Math.ceil(all[model] / 4) : all[model]);
    // A quarter of the most common one is still on both halves of the camp.
    const [most] = cover.sort((a, b) => all[b] - all[a]);
    const pieces = layer.meshes.find(mesh => mesh.name.endsWith(most))!.userData['pieces'] as { x: number }[];
    const middle = pieces.map(({ x }) => x).sort((a, b) => a - b)[Math.floor(pieces.length / 2)];
    const left = pieces.slice(0, thin[most]).filter(({ x }) => x < middle).length;
    expect(left / thin[most]).toBeGreaterThan(0.25);
    expect(left / thin[most]).toBeLessThan(0.75);
    layer.applyGraphics({ coverShare: 1 });
    expect(shown()).toEqual(all);
    layer.dispose();
});

it('a camp with no layout keeps its season as it is', async () => {
    const base = campSeasonSet('spring', 'summer')!;
    expect(await laidOut(base, 'spring', 'summer')).toBe(base);
});
