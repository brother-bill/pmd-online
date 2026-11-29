import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import { plotFrame } from '../../scenes/plot-frame';
import { CAMP_3D } from '../../config/camp-3d.config';
import { WATERED_SPARKLE_PERIOD_MS, WATERING, wateredSparkleAt, wateredSparklePhaseMs } from '../../lib/watering';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { FlowerState } from '../../../../shared/lib/garden/garden';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { ParticleSheetPlayer } from '../../../../shared/lib/three/particle-sheet-player';
import {
    Camp3dGarden,
    Camp3dGardenMarks,
    camp3dBedSoil,
    camp3dRadiantMarks,
    camp3dSoilColour,
    camp3dSparkleSpots,
    type Camp3dSparkleSource,
} from './camp-3d-garden';

/**
 * The camp's live garden (F3 Garden panel, 2026-11-04): the watch that tells
 * the scene to restage its props when the plot's yard or garden day moves,
 * and the watered look (owner #4607): wet soil and a sparkle over each bed
 * that drank today, with no sparkle under Reduce Motion.
 */

const DAY = '2026-11-04';
const field = campTestField();

function flower(id: string, x: number, state: FlowerState): PlacedItem {
    return { instanceId: id, furnitureId: 'flowers_town_3', x, y: 1, rot: 0, layer: 'floor', state };
}

function yard(...placed: PlacedItem[]): RoomLayout {
    return { id: EXTERIOR_ID, w: 6, h: 6, placed };
}

function facts(room: RoomLayout | null): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest', image: null, w: 320, h: 320 },
        yardOrigin: { ...FLAT_YARD_ORIGIN },
        yard: room,
        house: null,
        sign: null,
    };
}

const watered = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: DAY, birthDay: DAY });
const dry = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: '2026-11-03', birthDay: DAY });

/** The CDN's row for the sparkle sheet, as `ParticleLoaderService.sheet` hands it. */
const SPARKLE_SHEET: ParticleFlipbookSheet = {
    key: 'Screen_Sparkle_RSE.None', image: 'Screen_Sparkle_RSE.None.png',
    rows: 1, frames_per_row: 4, frame_width: 16, frame_height: 16, row_directions: ['down'],
};

/** A sparkle source that has the sheet, answering with a 1×1 picture; `asked` lists the keys it was asked for. */
function sparkleSource(): Camp3dSparkleSource & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        sheet: key => {
            asked.push(key);
            return key === WATERING.sparkleParticle ? SPARKLE_SHEET : null;
        },
        texture: () => Promise.resolve(new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1)),
        player: () => Promise.resolve(ParticleSheetPlayer),
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('the watered look (owner #4607)', () => {
    it('gives a watered bed the wet soil colour and one sparkle spot, and a dry one neither', () => {
        const soil = camp3dBedSoil(
            yard(flower('bloom', 0, watered('bloom')), flower('seed', 2, watered('seed')), flower('dry', 4, dry('bud'))),
            FLAT_YARD_ORIGIN, field, DAY,
        );
        expect(soil.map(bed => [bed.instanceId, bed.wet])).toEqual([['bloom', true], ['seed', true], ['dry', false]]);
        expect(camp3dSoilColour(soil[0])).toBe(CAMP_3D.bedSoil.wetFlower);
        expect(camp3dSoilColour(soil[2])).toBe(CAMP_3D.bedSoil.flower);
        expect(camp3dSoilColour({ crop: true, wet: true })).toBe(CAMP_3D.bedSoil.wetCrop);
        // Darker than the dry soil of its kind, channel by channel.
        for (const [wet, dryHex] of [[CAMP_3D.bedSoil.wetFlower, CAMP_3D.bedSoil.flower], [CAMP_3D.bedSoil.wetCrop, CAMP_3D.bedSoil.crop]]) {
            for (const shift of [16, 8, 0]) expect((wet >> shift) & 255).toBeLessThan((dryHex >> shift) & 255);
        }
        const spots = camp3dSparkleSpots(soil, field.worldPerPx);
        expect(spots.map(spot => spot.instanceId)).toEqual(['bloom', 'seed']);
        // Over the bed's footprint centre, risen off the ground, out of step by id.
        const centre = field.toWorld(FLAT_YARD_ORIGIN.x + CELL_PX / 2, FLAT_YARD_ORIGIN.y + 1.5 * CELL_PX);
        expect(spots[0].x).toBeCloseTo(centre.x);
        expect(spots[0].z).toBeCloseTo(centre.z);
        expect(spots[0].y).toBeCloseTo(centre.y + WATERING.sparkleRisePx * field.worldPerPx);
        for (const spot of spots) {
            expect(spot.startedMs).toBeLessThanOrEqual(0);
            expect(spot.startedMs).toBeGreaterThan(-WATERED_SPARKLE_PERIOD_MS);
        }
    });

    it('wets nothing without a day, and lays nothing without a yard', () => {
        expect(camp3dBedSoil(yard(flower('a', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field, null).map(bed => bed.wet)).toEqual([false]);
        expect(camp3dBedSoil(null, FLAT_YARD_ORIGIN, field, DAY)).toEqual([]);
    });

    it('draws the wet colour and one sparkle a watered bed, as ONE flipbook stepped on the frame clock', async () => {
        const source = sparkleSource();
        const marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, source);
        const room = yard(flower('wet', 0, watered('sprout')), flower('wet2', 2, watered('bloom')), flower('dry', 4, dry('bud')));
        marks.draw(room, FLAT_YARD_ORIGIN, field, DAY);
        expect(marks.markCount()).toBe(2);
        expect(marks.sparkleCount()).toBe(2);
        // The player is the marks' own chunk, fetched on this first wet bed; the sheet is asked for once it is here.
        await marks.sparkleReady;
        expect(source.asked).toEqual([WATERING.sparkleParticle]);
        const soil = marks.group.getObjectByName('camp-3d-soil') as THREE.InstancedMesh;
        const colour = new THREE.Color();
        soil.getColorAt(0, colour);
        expect(colour.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        soil.getColorAt(2, colour);
        expect(colour.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.flower).getHex());
        // No damp disc any more: the soil IS the mark.
        expect(marks.group.getObjectByName('camp-3d-damp')).toBeUndefined();

        await settle();
        const flipbooks = marks.group.getObjectsByProperty('name', 'camp-3d-sparkle');
        expect(flipbooks).toHaveLength(1);
        marks.step(1000);
        expect(marks.sparklesDrawn()).toBe(2);
        expect(flipbooks[0].visible).toBe(true);
        // Each at the opacity of the one envelope 2D draws too, at its own phase.
        expect(marks.sparkleAlphas()).toEqual(
            ['wet', 'wet2'].map(id => Math.fround(wateredSparkleAt(1000 + wateredSparklePhaseMs(id)).alpha)),
        );

        // The day rolls: nothing is wet, and the flipbook hides.
        marks.draw(room, FLAT_YARD_ORIGIN, field, '2026-11-05');
        marks.step(1100);
        expect(marks.markCount()).toBe(0);
        expect(marks.sparkleCount()).toBe(0);
        expect(marks.sparklesDrawn()).toBe(0);
        expect(flipbooks[0].visible).toBe(false);
        // A redraw keeps the one flipbook.
        expect(marks.group.getObjectsByProperty('name', 'camp-3d-sparkle')).toHaveLength(1);
        marks.dispose();
    });

    it('plays no sparkle under Reduce Motion, live, and keeps the wet soil', async () => {
        const marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, sparkleSource());
        marks.setReducedMotion(true);
        marks.draw(yard(flower('wet', 0, watered('seed'))), FLAT_YARD_ORIGIN, field, DAY);
        await marks.sparkleReady;
        await settle();
        marks.step(500);
        expect(marks.sparkleCount()).toBe(0);
        expect(marks.sparklesDrawn()).toBe(0);
        expect(marks.markCount()).toBe(1);
        const colour = new THREE.Color();
        (marks.group.getObjectByName('camp-3d-soil') as THREE.InstancedMesh).getColorAt(0, colour);
        expect(colour.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        // Turned off again: the sparkle comes back without a redraw.
        marks.setReducedMotion(false);
        marks.step(600);
        expect(marks.sparkleCount()).toBe(1);
        expect(marks.sparklesDrawn()).toBe(1);
        marks.dispose();
    });

    it('twinkles: over a whole period at 30 fps no sparkle passes the peak, cuts in, or skips its rest', async () => {
        const marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, sparkleSource());
        marks.draw(yard(flower('wet', 0, watered('bloom')), flower('wet2', 2, watered('seed'))), FLAT_YARD_ORIGIN, field, DAY);
        await marks.sparkleReady;
        await settle();
        const flipbook = marks.group.getObjectByName('camp-3d-sparkle') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
        // The layer's own opacity is whole: the envelope alone says how much shows.
        expect(flipbook.material.uniforms['uOpacity'].value).toBe(1);
        expect(flipbook.material.uniforms['uBrightness'].value).toBe(WATERING.sparkleBrightness3d);
        let last: number[] | null = null;
        let peak = 0;
        let rests = 0;
        let apart = 0;
        for (let ms = 5000; ms < 5000 + WATERED_SPARKLE_PERIOD_MS; ms += 1000 / 30) {
            marks.step(ms);
            const alphas = marks.sparkleAlphas();
            expect(alphas).toHaveLength(2);
            if (last) alphas.forEach((alpha, i) => expect(Math.abs(alpha - last![i])).toBeLessThan(0.12));
            last = alphas;
            peak = Math.max(peak, ...alphas);
            rests += alphas.filter(alpha => alpha === 0).length;
            if (Math.abs(alphas[0] - alphas[1]) > 0.05) apart++;
        }
        expect(peak).toBeLessThanOrEqual(WATERING.sparklePeakAlpha);
        expect(peak).toBeGreaterThan(WATERING.sparklePeakAlpha * 0.9);
        // Each rests for more than half its period, and the two are out of step.
        expect(rests).toBeGreaterThan(2 * 30 * (WATERING.sparklePauseMs / 1000) * 0.9);
        expect(apart).toBeGreaterThan(0);
        marks.dispose();
    });

    it('fetches no sparkle player for a dry garden, and asks for no sheet', async () => {
        const source = sparkleSource();
        const marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, source);
        marks.draw(yard(flower('dry', 0, dry('bud'))), FLAT_YARD_ORIGIN, field, DAY);
        await marks.sparkleReady;
        await settle();
        expect(source.asked).toEqual([]);
        expect(marks.group.getObjectByName('camp-3d-sparkle')).toBeUndefined();
        marks.dispose();
    });

    it('wears only the wet soil where the manifest has no sparkle sheet', () => {
        const marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, { sheet: () => null, texture: () => Promise.reject(new Error('never')), player: () => Promise.resolve(ParticleSheetPlayer) });
        marks.draw(yard(flower('wet', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field, DAY);
        marks.step(100);
        expect(marks.markCount()).toBe(1);
        expect(marks.sparklesDrawn()).toBe(0);
        marks.dispose();
    });
});

describe('Camp3dGarden', () => {
    it('asks for nothing while the frame shows the yard and day it was staged with', () => {
        const room = yard(flower('a', 0, dry('bud')));
        const garden = new Camp3dGarden(facts(room), field, DAY);
        expect(garden.sync(undefined)).toBeNull();
        expect(garden.sync({ yard: room, day: DAY })).toBeNull();
        // No day reported yet: keep the staging's.
        expect(garden.sync({ yard: room, day: null })).toBeNull();
        garden.dispose();
    });

    it('restages on a new yard object, with the staging kept and the marks redrawn', () => {
        const room = yard(flower('a', 0, dry('bud')));
        const garden = new Camp3dGarden(facts(room), field, DAY);
        expect(garden.markCount()).toBe(0);
        const wateredYard = yard(flower('a', 0, watered('bud')));
        const restage = garden.sync({ yard: wateredYard, day: DAY });
        expect(restage?.facts.yard).toBe(wateredYard);
        expect(restage?.facts.yardOrigin).toEqual(FLAT_YARD_ORIGIN);
        expect(restage?.gardenDay).toBe(DAY);
        expect(garden.markCount()).toBe(1);
        // Once seen, the same yard asks for nothing.
        expect(garden.sync({ yard: wateredYard, day: DAY })).toBeNull();
        garden.dispose();
    });

    it('restages when the day turns over, which dries yesterday’s beds', () => {
        const room = yard(flower('a', 0, watered('bloom')));
        const garden = new Camp3dGarden(facts(room), field, DAY);
        expect(garden.markCount()).toBe(1);
        const restage = garden.sync({ yard: room, day: '2026-11-05' });
        expect(restage?.gardenDay).toBe('2026-11-05');
        expect(garden.markCount()).toBe(0);
        garden.dispose();
    });

    it('reads a frame with no yard room as the staging’s empty yard, not as a change', () => {
        const empty = yard();
        const garden = new Camp3dGarden(facts(empty), field, DAY);
        expect(garden.sync({ yard: null, day: DAY })).toBeNull();
        // The first bed planted makes the yard room: that is a change.
        const planted = yard(flower('a', 0, watered('bloom')));
        expect(garden.sync({ yard: planted, day: DAY })?.facts.yard).toBe(planted);
        garden.dispose();
    });
});

describe('plotFrame garden', () => {
    it('passes the yard through by reference, the change signal the 3D view compares', () => {
        const room = yard();
        const frame = plotFrame({
            terrainId: 'forest',
            plotKey: 'owner',
            selfId: 'me',
            roomKey: '',
            leader: { species: 'Pikachu', variant: {}, x: 0, y: 0, dir: 'down', moving: false, running: false, sitting: false },
            peers: [],
            residents: [],
            prompt: null,
            camera: { x: 0, y: 0, following: true },
            garden: { yard: room, day: DAY },
        });
        expect(frame.garden?.yard).toBe(room);
        expect(frame.garden?.day).toBe(DAY);
    });
});

describe('camp3dRadiantMarks (garden v2)', () => {
    it('rings every radiant flower, watered or not, wider than its cell', () => {
        const radiant = (stage: FlowerState['stage']): FlowerState => ({ ...dry(stage), genes: '222+' });
        const room = yard(flower('r', 0, radiant('bloom')), flower('plain', 2, watered('bloom')), flower('r2', 4, radiant('seed')));
        const rings = camp3dRadiantMarks(room, FLAT_YARD_ORIGIN, field);
        expect(rings.map(ring => ring.instanceId)).toEqual(['r', 'r2']);
        expect(rings[0].size).toBeGreaterThan(CELL_PX * field.worldPerPx);
        expect(camp3dRadiantMarks(null, FLAT_YARD_ORIGIN, field)).toEqual([]);
    });

    it('draws the rings beside the wet beds and redraws both on a restage', () => {
        const radiant: FlowerState = { ...watered('bloom'), genes: '222+' };
        const garden = new Camp3dGarden(facts(yard(flower('r', 0, radiant))), field, DAY);
        expect(garden.markCount()).toBe(1);
        expect(garden.ringCount()).toBe(1);
        garden.sync({ yard: yard(flower('p', 0, watered('bloom'))), day: DAY });
        expect(garden.ringCount()).toBe(0);
        expect(garden.markCount()).toBe(1);
        garden.dispose();
    });
});

describe('camp3dBedSoil', () => {
    const crop = (id: string, x: number): PlacedItem => ({ instanceId: id, furnitureId: 'crop_bed_reviver', x, y: 1, rot: 0, layer: 'floor' });
    const table = (id: string, x: number): PlacedItem => ({ instanceId: id, furnitureId: 'table', x, y: 3, rot: 0, layer: 'floor' });

    it('lays soil under every flower and crop bed, stateless or not, and under nothing else', () => {
        const bare: PlacedItem = { instanceId: 'unstamped', furnitureId: 'flowers_town_3', x: 4, y: 1, rot: 0, layer: 'floor' };
        const soil = camp3dBedSoil(yard(flower('f', 0, dry('bud')), crop('c', 2), bare, table('t', 0)), FLAT_YARD_ORIGIN, field, DAY);
        expect(soil.map(bed => [bed.instanceId, bed.crop])).toEqual([['f', false], ['c', true], ['unstamped', false]]);
        expect(camp3dBedSoil(null, FLAT_YARD_ORIGIN, field, DAY)).toEqual([]);
    });

    it('covers the bed\'s footprint on its centre, over the ground and under the contact shadows and the sparkle', () => {
        const [bed] = camp3dBedSoil(yard(flower('f', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field, DAY);
        const cell = CELL_PX * field.worldPerPx;
        expect([bed.w, bed.d]).toEqual([cell, cell]);
        const centre = field.toWorld(FLAT_YARD_ORIGIN.x + CELL_PX / 2, FLAT_YARD_ORIGIN.y + 1.5 * CELL_PX);
        expect(bed.x).toBeCloseTo(centre.x);
        expect(bed.z).toBeCloseTo(centre.z);
        const [sparkle] = camp3dSparkleSpots([bed], field.worldPerPx);
        expect(bed.y).toBeGreaterThan(centre.y);
        expect(bed.y).toBeLessThan(centre.y + CAMP_3D.view.shadowLift);
        expect(bed.y).toBeLessThan(sparkle.y);
    });

    it('is one instanced, lit draw, drawn before the rings, redrawn on a restage and freed', () => {
        const radiant: FlowerState = { ...watered('bloom'), genes: '222+' };
        const garden = new Camp3dGarden(facts(yard(flower('r', 0, radiant), crop('c', 2))), field, DAY);
        expect(garden.soilCount()).toBe(2);
        const byName = (name: string) => garden.group.children.find(child => child.name === name) as THREE.InstancedMesh;
        const soil = byName('camp-3d-soil');
        expect(soil.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(soil.receiveShadow).toBe(true);
        expect(soil.castShadow).toBe(false);
        expect(soil.renderOrder).toBeLessThan(byName('camp-3d-radiant').renderOrder);
        // A crop's soil is the darker field soil (the radiant bloom drank today, so its soil is wet).
        const [flowerSoil, cropSoil] = [new THREE.Color(), new THREE.Color()];
        soil.getColorAt(0, flowerSoil);
        soil.getColorAt(1, cropSoil);
        expect(flowerSoil.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        expect(cropSoil.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.crop).getHex());
        garden.sync({ yard: yard(crop('c', 2)), day: DAY });
        expect(garden.soilCount()).toBe(1);
        garden.sync({ yard: yard(table('t', 0)), day: DAY });
        expect(garden.soilCount()).toBe(0);
        expect(garden.group.children.some(child => child.name === 'camp-3d-soil')).toBe(false);
        garden.dispose();
    });

    it('patches three\'s Lambert at anchors it has, furrowing and softening the soil', () => {
        const garden = new Camp3dGarden(facts(yard(flower('f', 0, dry('bud')))), field, DAY);
        const soil = garden.group.children.find(child => child.name === 'camp-3d-soil') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
        const lambert = THREE.ShaderLib.lambert;
        const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
        soil.material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(shader.vertexShader).toContain('vSoilLocal = uv * vSoilSize;');
        expect(shader.fragmentShader).toContain('diffuseColor.a *= soilEdge;');
        expect(shader.uniforms['uSoilFurrows'].value).toBeCloseTo(CAMP_3D.bedSoil.furrows / (CELL_PX * field.worldPerPx));
        garden.dispose();
    });
});
