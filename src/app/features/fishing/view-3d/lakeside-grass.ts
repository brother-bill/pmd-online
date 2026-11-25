import * as THREE from 'three';

import { CAMP_3D } from '../../home/config/camp-3d.config';
import { grassTuft } from '../../home/view-3d/camp/camp-3d-foliage-geometry';
import { foliageUniforms, grassMaterial, type FoliageUniforms } from '../../home/view-3d/camp/camp-3d-materials';
import type { GraphicsSettings } from '../../../shared/lib/graphics/graphics-settings';
import type { LakeTuft } from './lake-layout';
import { shoreZ } from './lakeside-shaders';

const Y_UP = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const size = new THREE.Vector3();
const matrix = new THREE.Matrix4();

/**
 * A camp tuft in the lake's pipeline (doc 44 §5.3, #4819): its vertex
 * colors, the blade's darkening from root to tip, are authored linear (0.72
 * at the root, 1.1 at the tip), and the lake reads every color as the
 * display value it is. Read raw, the roots stood darker than the ground they
 * grow from and the tips brighter, so the bank read darker and busier than
 * its own land under the models on it. Each is turned into the display value
 * it stands for, as `lakeModelLook` turns a model's color factors.
 */
export function lakeTuft(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    const colors = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colors) return geometry;
    const c = new THREE.Color();
    for (let i = 0; i < colors.count; i++) {
        c.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i)).convertLinearToSRGB();
        colors.setXYZ(i, c.r, c.g, c.b);
    }
    colors.needsUpdate = true;
    return geometry;
}

/**
 * The near bank's grass (`FISHING_3D.grass`, `lakeGrass`): the camp's
 * three tuft variants, one instanced draw each, on the camp's grass
 * material (its wind, each variant's sway weight, and its own uniforms:
 * the lake's clock, and Reduce Motion's still air). The lake draws no rim
 * on its ground, so neither does the grass, and nothing fades it.
 *
 * A setting draws each variant's `foliageDensity` share from
 * `CAMP_3D.grass.fromDensity` up and none below (Low, the software row),
 * the first so many of a seeded scatter in no order: a thinner bank of
 * the same tufts.
 */
export class LakesideGrass {
    readonly group = new THREE.Group();
    readonly meshes: THREE.InstancedMesh[];
    readonly uniforms: FoliageUniforms = foliageUniforms();
    private readonly material: THREE.MeshLambertMaterial;
    private readonly max: number[];

    /** `colour`: the land texture's grass mean, display values (the lake is pixels in, pixels out). */
    constructor(tufts: readonly LakeTuft[], colour: THREE.Color, reducedMotion: boolean) {
        this.group.name = 'lake-grass';
        this.uniforms.uRim.value.setRGB(0, 0, 0);
        this.setReducedMotion(reducedMotion);
        this.material = grassMaterial(this.uniforms);
        const { variants } = CAMP_3D.grass;
        this.max = variants.map(() => 0);
        this.meshes = variants.map((shape, v) => {
            const capacity = Math.max(1, tufts.filter(t => t.variant === v).length);
            const mesh = new THREE.InstancedMesh(lakeTuft(grassTuft(9 + v, shape)), this.material, capacity);
            mesh.name = `lake-grass:${shape.name}`;
            mesh.count = 0;
            mesh.visible = false;
            // The tufts span the bank: one bounding sphere would cull them all or none.
            mesh.frustumCulled = false;
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
            this.group.add(mesh);
            return mesh;
        });
        const tint = new THREE.Color();
        for (const tuft of tufts) {
            const mesh = this.meshes[tuft.variant];
            const i = this.max[tuft.variant]++;
            turn.setFromAxisAngle(Y_UP, tuft.turn);
            mesh.setMatrixAt(i, matrix.compose(at.set(tuft.x, tuft.y - 0.02, tuft.z), turn, size.set(tuft.scale, tuft.scale * tuft.stretch, tuft.scale)));
            // Darker inland, as the land under it is (`buildLand`).
            const shade = 1 - 0.28 * THREE.MathUtils.smoothstep(tuft.z - shoreZ(tuft.x), 8, 40);
            mesh.setColorAt(i, tint.copy(colour).multiplyScalar(shade * tuft.light));
        }
    }

    /** Draw at a setting: each variant's density share, or none below the camp's grass line. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const density = settings.foliageDensity >= CAMP_3D.grass.fromDensity ? Math.min(1, settings.foliageDensity) : 0;
        this.meshes.forEach((mesh, v) => {
            mesh.count = Math.floor(this.max[v] * density);
            mesh.visible = mesh.count > 0;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        });
    }

    /** The wind's clock, seconds. */
    step(seconds: number): void {
        this.uniforms.uTime.value = seconds;
    }

    /** Reduce Motion stills every tuft. */
    setReducedMotion(on: boolean): void {
        this.uniforms.uWind.value = on ? 0 : 1;
    }

    /** Tufts drawn now, every variant. */
    get count(): number {
        return this.meshes.reduce((sum, mesh) => sum + mesh.count, 0);
    }

    /** Tufts scattered: what the densest setting draws. */
    get scattered(): number {
        return this.max.reduce((sum, n) => sum + n, 0);
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.meshes.reduce((sum, mesh) => sum + mesh.count * (mesh.geometry.index!.count / 3), 0);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of this.meshes) {
            mesh.geometry.dispose();
            mesh.dispose();
        }
        this.material.dispose();
    }
}
