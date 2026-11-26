import { readFileSync } from 'node:fs';

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { bush, shrub, sprigPixels } from './camp-3d-crowns';
import {
    BUSH_PALETTES, CONIFER_PALETTES, fern, leafClusterPixels, OAK_PALETTES, oak, conifer, SHRUB_PALETTES, type ShrubKind,
} from './camp-3d-foliage-geometry';

/**
 * #4819's fidelity pass (doc 67 §14.11): the Forest's procedural plants
 * stand in the scenery models' albedo, by the material audit's own numbers
 * (`docs/implementation/3d-look/model-materials.json`, read here, never copied).
 * Both are measured the audit's way: mean sRGB luminance (Rec. 709 on the
 * encoded values) and mean HSV saturation, a model over the texels its UVs
 * cover, a plant over its vertices, its leaf cutout's mean grey in.
 */

/** The Forest's leafy scenery models (`CAMP_SCENERY.forest`'s plant kinds). */
const FOREST_LEAFY = [
    'scenery_conifer_a', 'scenery_conifer_c', 'scenery_pine_small', 'scenery_bush_round',
    'scenery_bush_leafy', 'scenery_fern', 'scenery_grass_clump', 'scenery_flower_bush',
] as const;

interface AuditTexture { readonly coverage: number; readonly meanLuma: number; readonly meanSaturation: number }
interface AuditRow { readonly id: string; readonly tiers: { readonly desktop: { readonly materials: readonly { readonly texture?: AuditTexture }[] } } }

function auditRows(): Map<string, AuditRow> {
    const audit = JSON.parse(readFileSync('docs/implementation/3d-look/model-materials.json', 'utf8')) as { models: AuditRow[] };
    return new Map(audit.models.map(row => [row.id, row]));
}

/** A model's coverage-weighted mean over its materials' textures, desktop tier. */
function modelAlbedo(row: AuditRow): { luma: number; sat: number } {
    const textures = row.tiers.desktop.materials.flatMap(m => (m.texture ? [m.texture] : []));
    const weight = textures.reduce((sum, t) => sum + t.coverage, 0);
    return {
        luma: textures.reduce((sum, t) => sum + t.meanLuma * t.coverage, 0) / weight,
        sat: textures.reduce((sum, t) => sum + t.meanSaturation * t.coverage, 0) / weight,
    };
}

/** An opaque cutout's mean grey, linear. */
function cutoutMean(pixels: Uint8Array): number {
    let sum = 0;
    let n = 0;
    const c = new THREE.Color();
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        sum += c.setRGB(pixels[i] / 255, 0, 0, THREE.SRGBColorSpace).r;
        n++;
    }
    return sum / n;
}

function lumaSat(r: number, g: number, b: number): [number, number] {
    const max = Math.max(r, g, b);
    return [0.2126 * r + 0.7152 * g + 0.0722 * b, max > 0 ? (max - Math.min(r, g, b)) / max : 0];
}

/** A plant's mean over its vertices: its vertex colour times its cutout's grey, encoded. */
function plantAlbedo(geometry: THREE.BufferGeometry, cutout = 1): { luma: number; sat: number } {
    const colour = geometry.getAttribute('color');
    const c = new THREE.Color();
    const out = { r: 0, g: 0, b: 0 };
    let luma = 0;
    let sat = 0;
    for (let i = 0; i < colour.count; i++) {
        c.setRGB(colour.getX(i) * cutout, colour.getY(i) * cutout, colour.getZ(i) * cutout).getRGB(out, THREE.SRGBColorSpace);
        const [l, s] = lumaSat(Math.min(1, out.r), Math.min(1, out.g), Math.min(1, out.b));
        luma += l;
        sat += s;
    }
    return { luma: luma / colour.count, sat: sat / colour.count };
}

function hexLumaSat(hex: number): [number, number] {
    return lumaSat(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

describe('the Forest\'s foliage against its scenery models (material audit)', () => {
    const rows = auditRows();
    const models = FOREST_LEAFY.map(id => {
        const row = rows.get(id);
        if (!row) throw new Error(`${id} is not in the audit`);
        return modelAlbedo(row);
    });
    const band = {
        luma: [Math.min(...models.map(m => m.luma)), Math.max(...models.map(m => m.luma))],
        sat: [Math.min(...models.map(m => m.sat)), Math.max(...models.map(m => m.sat))],
    };
    const leaf = cutoutMean(leafClusterPixels(CAMP_3D.forest.leafTexels));
    const sprig = cutoutMean(sprigPixels(CAMP_3D.forest.leafTexels, 5));
    const plants: [string, THREE.BufferGeometry, number][] = [
        ...OAK_PALETTES.map((p, i): [string, THREE.BufferGeometry, number] => [`oak ${i}`, oak(101 + i, p).leaves, leaf]),
        ...CONIFER_PALETTES.map((p, i): [string, THREE.BufferGeometry, number] => [`conifer ${i}`, conifer(301 + i, p).leaves, 1]),
        ...BUSH_PALETTES.map((p, i): [string, THREE.BufferGeometry, number] => [`bush ${i}`, bush(11 + i, p), sprig]),
        ...(Object.keys(SHRUB_PALETTES) as ShrubKind[]).map((k): [string, THREE.BufferGeometry, number] => [`shrub ${k}`, shrub(k, 5), sprig]),
        ['fern', fern(4), 1],
    ];

    it('reads a band the audit actually measured: dark, saturated greens', () => {
        expect(band.luma[0]).toBeGreaterThan(0.15);
        expect(band.luma[1]).toBeLessThan(0.45);
        expect(band.sat[0]).toBeGreaterThan(0.4);
    });

    it('holds every canopy, bush, shrub and fern inside the models\' luminance and saturation', () => {
        for (const [name, geometry, cutout] of plants) {
            const { luma, sat } = plantAlbedo(geometry, cutout);
            expect(luma, `${name} luminance`).toBeGreaterThanOrEqual(band.luma[0]);
            expect(luma, `${name} luminance`).toBeLessThanOrEqual(band.luma[1]);
            expect(sat, `${name} saturation`).toBeGreaterThanOrEqual(band.sat[0]);
            expect(sat, `${name} saturation`).toBeLessThanOrEqual(band.sat[1]);
        }
    });

    it('holds the trees\' mean near the models\' own, not just on the band\'s edge', () => {
        const trees = plants.filter(([name]) => /^(oak|conifer)/.test(name)).map(([, g, c]) => plantAlbedo(g, c));
        const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
        expect(Math.abs(mean(trees.map(t => t.luma)) - mean(models.map(m => m.luma)))).toBeLessThan(0.05);
        expect(Math.abs(mean(trees.map(t => t.sat)) - mean(models.map(m => m.sat)))).toBeLessThan(0.1);
    });

    it('keeps the lawn\'s ground grasses, which the blades and the ground cover are coloured from, in the models\' saturation', () => {
        const { grassA, grassB } = CAMP_3D.world.colours;
        for (const hex of [grassA, grassB]) {
            const [, sat] = hexLumaSat(hex);
            expect(sat).toBeGreaterThanOrEqual(band.sat[0]);
            expect(sat).toBeLessThanOrEqual(band.sat[1]);
        }
    });
});
