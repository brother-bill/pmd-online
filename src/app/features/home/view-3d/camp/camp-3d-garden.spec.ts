import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import { plotFrame } from '../../scenes/plot-frame';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { FlowerState } from '../../../../shared/lib/garden/garden';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { Camp3dGarden, camp3dBedSoil, camp3dDampMarks, camp3dRadiantMarks } from './camp-3d-garden';

/**
 * The camp's live garden (F3 Garden panel, 2026-11-04): the watch that tells
 * the scene to restage its props when the plot's yard or garden day moves,
 * and the 2D bed's damp mark laid on the 3D ground.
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

describe('camp3dDampMarks', () => {
    it('marks the flowers that drank today, full size on a bloom and the damp scale below it', () => {
        const marks = camp3dDampMarks(
            yard(flower('bloom', 0, watered('bloom')), flower('seed', 2, watered('seed')), flower('dry', 4, dry('bud'))),
            FLAT_YARD_ORIGIN, field, DAY,
        );
        expect(marks.map(mark => [mark.instanceId, mark.glint])).toEqual([['bloom', true], ['seed', false]]);
        const cell = CELL_PX * field.worldPerPx;
        expect(marks[0].size).toBeCloseTo(cell);
        expect(marks[1].size).toBeCloseTo(cell * BALANCE.flowerDampMarkScale);
        // On the bed's footprint centre, just over the ground and its contact shadow.
        const centre = field.toWorld(FLAT_YARD_ORIGIN.x + CELL_PX / 2, FLAT_YARD_ORIGIN.y + 1.5 * CELL_PX);
        expect(marks[0].x).toBeCloseTo(centre.x);
        expect(marks[0].z).toBeCloseTo(centre.z);
        expect(marks[0].y).toBeGreaterThan(centre.y + CAMP_3D.view.shadowLift);
    });

    it('draws no marks without a day or a yard', () => {
        expect(camp3dDampMarks(yard(flower('a', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field, null)).toEqual([]);
        expect(camp3dDampMarks(null, FLAT_YARD_ORIGIN, field, DAY)).toEqual([]);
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

    it('restages when the day turns over, which clears yesterday’s damp marks', () => {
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
    it('rings every radiant flower, watered or not, wider than a damp mark', () => {
        const radiant = (stage: FlowerState['stage']): FlowerState => ({ ...dry(stage), genes: '222+' });
        const room = yard(flower('r', 0, radiant('bloom')), flower('plain', 2, watered('bloom')), flower('r2', 4, radiant('seed')));
        const rings = camp3dRadiantMarks(room, FLAT_YARD_ORIGIN, field);
        expect(rings.map(ring => ring.instanceId)).toEqual(['r', 'r2']);
        expect(rings[0].size).toBeGreaterThan(CELL_PX * field.worldPerPx);
        expect(camp3dRadiantMarks(null, FLAT_YARD_ORIGIN, field)).toEqual([]);
    });

    it('draws the rings beside the damp marks and redraws both on a restage', () => {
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
        const soil = camp3dBedSoil(yard(flower('f', 0, dry('bud')), crop('c', 2), bare, table('t', 0)), FLAT_YARD_ORIGIN, field);
        expect(soil.map(bed => [bed.instanceId, bed.crop])).toEqual([['f', false], ['c', true], ['unstamped', false]]);
        expect(camp3dBedSoil(null, FLAT_YARD_ORIGIN, field)).toEqual([]);
    });

    it('covers the bed\'s footprint on its centre, over the ground and under the contact shadows and the damp mark', () => {
        const [bed] = camp3dBedSoil(yard(flower('f', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field);
        const cell = CELL_PX * field.worldPerPx;
        expect([bed.w, bed.d]).toEqual([cell, cell]);
        const centre = field.toWorld(FLAT_YARD_ORIGIN.x + CELL_PX / 2, FLAT_YARD_ORIGIN.y + 1.5 * CELL_PX);
        expect(bed.x).toBeCloseTo(centre.x);
        expect(bed.z).toBeCloseTo(centre.z);
        const [mark] = camp3dDampMarks(yard(flower('f', 0, watered('bloom'))), FLAT_YARD_ORIGIN, field, DAY);
        expect(bed.y).toBeGreaterThan(centre.y);
        expect(bed.y).toBeLessThan(centre.y + CAMP_3D.view.shadowLift);
        expect(bed.y).toBeLessThan(mark.y);
    });

    it('is one instanced, lit draw, drawn before the marks and the rings, redrawn on a restage and freed', () => {
        const radiant: FlowerState = { ...watered('bloom'), genes: '222+' };
        const garden = new Camp3dGarden(facts(yard(flower('r', 0, radiant), crop('c', 2))), field, DAY);
        expect(garden.soilCount()).toBe(2);
        const byName = (name: string) => garden.group.children.find(child => child.name === name) as THREE.InstancedMesh;
        const soil = byName('camp-3d-soil');
        expect(soil.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(soil.receiveShadow).toBe(true);
        expect(soil.castShadow).toBe(false);
        expect(soil.renderOrder).toBeLessThan(byName('camp-3d-damp').renderOrder);
        expect(soil.renderOrder).toBeLessThan(byName('camp-3d-radiant').renderOrder);
        // A crop's soil is the darker field soil.
        const [flowerSoil, cropSoil] = [new THREE.Color(), new THREE.Color()];
        soil.getColorAt(0, flowerSoil);
        soil.getColorAt(1, cropSoil);
        expect(flowerSoil.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.flower).getHex());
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
