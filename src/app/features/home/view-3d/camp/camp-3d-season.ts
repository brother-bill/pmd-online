import * as THREE from 'three';

import type { CampSeason } from '../../../../shared/config/pack-seasons.config';
import type { ModelRow } from '../../../../shared/config/model-registry';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CANYON_OPEN_BANK } from '../../config/camp-season-decor.config';
import { campBiome, type CampBiome } from '../../config/camp-biome.config';
import { seasonBiome } from '../../config/camp-season.config';
import { campRegistry, seasonRegistry, SEASON_FOLIAGE_MODEL } from '../../config/season-models.config';
import { shapeOf, treeShapes, type CampFoliage, type FoliageDraws, type FoliagePart } from './camp-3d-foliage';
import { stylize, type FoliageUniforms } from './camp-3d-materials';
import type { CampHeightfield } from './camp-heightfield';
import type { CampWorld } from './camp-world';
import { standDecor, type SeasonModels } from './camp-3d-season-decor';

/**
 * A camp's season, in a chunk of its own that a camp without one never
 * fetches: its biome, its model rows, and the season's plants put into the
 * forest's own instanced draws (`CampFoliage.dress`). The draws, the count
 * and every place stay the camp's; only the shapes and materials change.
 */
export interface CampSeasonSet {
    readonly biome: CampBiome;
    readonly registry: Readonly<Record<string, ModelRow>>;
    /** The ground the walkers' feet meet, where a layout reshaped it: its hills and its bridges' planks. */
    readonly stepField?: (world: CampWorld) => CampHeightfield;
    /**
     * Dress the forest, hidden until it wears the season or its file turns
     * out missing, which leaves it its own look; `worn` before it shows.
     */
    dress(foliage: CampFoliage, models: SeasonModels, uniforms: FoliageUniforms, worn?: () => void): Promise<void>;
}

export function campSeasonSet(terrain: string, season: CampSeason | null, base?: Readonly<Record<string, ModelRow>>): CampSeasonSet {
    // The Canyon's desert never changes: its own ground and plants, with the pack's landmarks and scenes of its own.
    if (!season) return {
        biome: campBiome(terrain),
        registry: campRegistry(base),
        dress: async (foliage, models, _uniforms, worn) => {
            openBank(foliage);
            foliage.dress(() => standDecor(foliage, models, terrain, null, worn));
            worn?.();
        },
    };
    return {
        biome: seasonBiome(terrain, season),
        registry: seasonRegistry(season, base),
        dress: async (foliage, models, uniforms, worn) => {
            foliage.group.visible = false;
            const none = new THREE.Object3D();
            const model = await models.load(SEASON_FOLIAGE_MODEL, none).catch(() => none);
            // The camp was closed meanwhile.
            if (!foliage.group.parent) return;
            if (model !== none) foliage.dress(draws => {
                const plants = new SeasonDress(model, uniforms).wear(draws);
                const decor = standDecor(foliage, models, terrain, season, worn);
                return { dispose: () => [plants, decor].forEach(part => part.dispose()) };
            });
            foliage.group.visible = true;
            worn?.();
        },
    };
}

/** Leave out the trees of `CANYON_OPEN_BANK`; every other one stands where it was rolled. */
function openBank(foliage: CampFoliage): void {
    const { worldPerPx } = foliage['world'].field;
    const { x, y, w, h } = CANYON_OPEN_BANK;
    const placed = foliage['placed'];
    placed.forEach((trees, v) => {
        placed[v] = trees.filter(({ matrix: { elements: e } }) => {
            const px = e[12] / worldPerPx;
            const py = e[14] / worldPerPx;
            return px < x || px > x + w || py < y || py > y + h;
        });
    });
}

/** How each kind of plant moves: how far its top leans, and by which wind. */
const MOVES = {
    leaves: { top: 0.9, amp: CAMP_3D.wind.leaves, rim: CAMP_3D.wind.rim.leaves, wind: 'sway' },
    bark: { top: 0.08, amp: CAMP_3D.wind.bark, rim: 0, wind: 'sway' },
    bush: { top: 0.25, amp: CAMP_3D.wind.field.bushes, rim: CAMP_3D.wind.rim.leaves, wind: 'field' },
    plants: { top: 0.3, amp: CAMP_3D.wind.field.plants, rim: CAMP_3D.wind.rim.plants, wind: 'field' },
    rock: null,
} as const;
type Move = keyof typeof MOVES;

/** The season file's slots as the forest's own geometry and materials. */
export class SeasonDress {
    private readonly slots = new Map<string, THREE.Mesh[]>();
    private readonly materials = new Map<string, THREE.MeshLambertMaterial>();

    constructor(model: THREE.Object3D, private readonly uniforms: FoliageUniforms) {
        model.updateMatrixWorld(true);
        model.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            let slot: THREE.Object3D | null = mesh;
            while (slot && !SLOT.test(slot.name)) slot = slot.parent;
            if (!slot) return;
            const name = SLOT.exec(slot.name)![0];
            this.slots.set(name, [...(this.slots.get(name) ?? []), mesh]);
        });
    }

    /** Put the season on the forest's draws; a slot the file has nothing for keeps its own shape. */
    wear(draws: FoliageDraws): this {
        const { oaks } = draws.biome.forest.variants;
        draws.trees.forEach((tree, v) => {
            const parts = this.tree(v < oaks ? `oak_${v}` : `conifer_${v - oaks}`, tree.bark.geometry, tree.leaves.geometry);
            if (!parts) return;
            put(tree.bark, parts.bark);
            put(tree.leaves, parts.leaves);
            draws.treeShapes[v] = treeShapes({ bark: parts.bark.geometry, leaves: parts.leaves.geometry });
        });
        draws.bushes.forEach((mesh, v) => {
            const part = this.cover(v < draws.bushKinds ? `bush_${v}` : mesh.name.replace('camp-3d-shrub:', ''), mesh.geometry, 'bush');
            put(mesh, part);
            if (part) draws.bushShapes[v] = shapeOf(part.geometry);
        });
        put(draws.ferns, this.cover('fern', draws.ferns.geometry, 'plants'));
        draws.rocks.forEach((mesh, v) => put(mesh, this.cover(`rock_${v}`, mesh.geometry, 'rock')));
        return this;
    }

    tree(slot: string, bark: THREE.BufferGeometry, leaves: THREE.BufferGeometry) {
        const meshes = this.slots.get(slot);
        if (!meshes) return null;
        const fit = fitOf(meshes, [bark, leaves]);
        const height = fit.height;
        return {
            bark: this.part(meshes.filter(mesh => !isLeaf(mesh)), fit.matrix, height, 'bark'),
            leaves: this.part(meshes.filter(isLeaf), fit.matrix, height, 'leaves'),
        };
    }

    cover(slot: string, old: THREE.BufferGeometry, move: 'bush' | 'plants' | 'rock') {
        const meshes = this.slots.get(slot);
        if (!meshes) return null;
        const fit = fitOf(meshes, [old]);
        return this.part(meshes, fit.matrix, fit.height, move);
    }

    dispose(): void {
        // The pictures are the model library's, freed with it.
        for (const material of this.materials.values()) material.dispose();
        this.materials.clear();
    }

    /** `meshes` as one geometry, a group a material: an instanced draw stands them together. */
    private part(meshes: readonly THREE.Mesh[], fit: THREE.Matrix4, height: number, move: Move): FoliagePart {
        const position: number[] = [];
        const normal: number[] = [];
        const uv: number[] = [];
        const index: number[] = [];
        const geometry = new THREE.BufferGeometry();
        const materials: THREE.MeshLambertMaterial[] = [];
        const p = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        const turn = new THREE.Matrix3();
        for (const mesh of meshes) {
            const from = mesh.geometry as THREE.BufferGeometry;
            const at = from.getAttribute('position');
            const facing = from.getAttribute('normal');
            const map = from.getAttribute('uv');
            const first = position.length / 3;
            matrix.multiplyMatrices(fit, mesh.matrixWorld);
            turn.getNormalMatrix(matrix);
            for (let i = 0; i < at.count; i++) {
                p.fromBufferAttribute(at, i).applyMatrix4(matrix);
                position.push(p.x, p.y, p.z);
                if (facing) p.fromBufferAttribute(facing, i).applyMatrix3(turn).normalize();
                else p.set(0, 1, 0);
                normal.push(p.x, p.y, p.z);
                uv.push(map ? map.getX(i) : 0, map ? map.getY(i) : 0);
            }
            const order = from.getIndex();
            const count = order ? order.count : at.count;
            geometry.addGroup(index.length, count, materials.length);
            for (let i = 0; i < count; i++) index.push(first + (order ? order.getX(i) : i));
            materials.push(this.material(mesh, move));
        }
        const top = MOVES[move]?.top ?? 0;
        const sway = new Float32Array(position.length / 3).map((_, i) => top * Math.min(1, Math.max(0, position[i * 3 + 1] / height)) ** 2);
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geometry.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
        geometry.setIndex(index);
        // One material needs no groups, and a draw with none is one call.
        if (materials.length === 1) geometry.clearGroups();
        return { geometry, material: materials.length === 1 ? materials[0] : materials };
    }

    private material(mesh: THREE.Mesh, move: Move): THREE.MeshLambertMaterial {
        const from = mesh.material as THREE.MeshStandardMaterial;
        const key = `${from.uuid}:${move}`;
        const made = this.materials.get(key);
        if (made) return made;
        const leaf = isLeaf(mesh);
        const material = new THREE.MeshLambertMaterial({
            map: from.map, color: from.color, side: leaf ? THREE.DoubleSide : THREE.FrontSide,
            ...(leaf ? { alphaTest: CAMP_3D.forest.alphaTest, alphaToCoverage: true } : {}),
        });
        const how = MOVES[move];
        if (how) stylize(material, this.uniforms, { amp: how.amp, rim: leaf ? how.rim : 0, wind: how.wind, key: `season-${move}${leaf ? '-leaf' : ''}` });
        this.materials.set(key, material);
        return material;
    }
}

function put(mesh: THREE.InstancedMesh, part: FoliagePart | null): void {
    if (!part) return;
    mesh.geometry.dispose();
    mesh.geometry = part.geometry;
    mesh.material = part.material;
}

const SLOT = /^(oak_\d|conifer_\d|bush_\d|rock_\d|upright|spreading|flowering|fern)/;

/** A cut-out card, by the material the tool named (`leaf …`). */
function isLeaf(mesh: THREE.Mesh): boolean {
    return (mesh.material as THREE.MeshStandardMaterial).alphaTest > 0;
}

/**
 * Stand `meshes` in the place of `old`: its height, or less where that would
 * reach past its own spread by over a fifth, over its foot, base on the ground.
 */
function fitOf(meshes: readonly THREE.Mesh[], old: readonly THREE.BufferGeometry[]): { matrix: THREE.Matrix4; height: number } {
    const box = new THREE.Box3();
    for (const mesh of meshes) {
        mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
    }
    const was = new THREE.Box3();
    for (const geometry of old) {
        geometry.computeBoundingBox();
        was.union(geometry.boundingBox!);
    }
    const size = box.getSize(new THREE.Vector3());
    const room = was.getSize(new THREE.Vector3());
    const top = Math.max(was.max.y, 0.05);
    const scale = Math.min(top / Math.max(size.y, 1e-3), (Math.max(room.x, room.z) * 1.2) / Math.max(size.x, size.z, 1e-3));
    // A tree stands on its trunk, which is the pack's own origin; anything else on its middle.
    const middle = old.length > 1 ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    const matrix = new THREE.Matrix4().makeScale(scale, scale, scale)
        .multiply(new THREE.Matrix4().makeTranslation(-middle.x, -box.min.y, -middle.z));
    return { matrix, height: size.y * scale };
}
