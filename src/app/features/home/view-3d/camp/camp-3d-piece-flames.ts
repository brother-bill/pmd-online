import { hashString } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D_PIECE_FLAMES, CAMP_3D_VFX, type CampPieceFlameRow } from '../../config/camp-3d-vfx.config';
import { furnitureLightFlicker } from '../../lib/furniture-light-3d';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';
import { campFireAlive, type CampPieceFlameStand, type CampPieceFlamesLayer } from './camp-3d-fire-host';
import { flameFragment, flameTongues } from './camp-3d-flame';

/**
 * Every placed fire burns (the every-placed-fire-burns ticket, 2026-11-25):
 * the effects chunk's half, beside `camp-3d-vfx.ts`, so none of it is in the
 * camp chunk.
 *
 * - **Where a flame sits** (`campFlameAnchor`, and the owner's finding of
 *   2026-11-24): on the wood or the wick that is DRAWN. A campfire used to
 *   stand on its model slot's middle at ground level, but while the piece's
 *   picture stands for its model (a miss, or the model still on its way)
 *   that picture is an upright card on the footprint's FRONT line, turned
 *   to the camera about its feet, with the logs drawn a third of the way up
 *   it. The flame stood half a cell behind the card and below its logs, so
 *   from the pitched camera it rose off the pit's back rim, and to one side
 *   of it at any azimuth but square-on. Now: on a model, its middle at the
 *   row's `lift` of its height; on a picture, the card's own pivot (which
 *   no turn of the camera moves) at the row's `picture` share of its
 *   height, and `pictureNear` towards the lens, so the flame stands in
 *   front of the card's back logs from every camera stop.
 * - **A `campfire` row** (`CampFire`) is moved there whole: its light, glow,
 *   flame, embers and smoke.
 * - **Every other row** is a small flame (`CAMP_3D_PIECE_FLAMES.rows`: a
 *   torch's two tongues, a lantern's or a candle's one), the same shader as
 *   the campfire's, ALL of them one instanced draw. No light of its own:
 *   its light is the lamp pool's, and it breathes in step with it, height
 *   and brightness, on the same seed (`furnitureLightFlicker`, read here and
 *   never written).
 * - Time is the camp's step seconds (0 under reduced motion, which also
 *   holds the flicker at 1: one still shape). Low and the software row draw
 *   none (`campFireAlive`), and never fetch this chunk.
 */

/** A placed row's flame, or none (`CAMP_3D_PIECE_FLAMES.rows`). */
export function pieceFlameRow(furnitureId: string): CampPieceFlameRow | null {
    const rows: Readonly<Record<string, CampPieceFlameRow>> = CAMP_3D_PIECE_FLAMES.rows;
    return Object.prototype.hasOwnProperty.call(rows, furnitureId) ? rows[furnitureId] : null;
}

const box = new THREE.Box3();
const size = new THREE.Vector3();
const across = new THREE.Vector3();

/**
 * Where a piece's flame stands (its base, in the props' space, which is the
 * world's), written to `out`; returns how far towards the lens it stands
 * (view space): the row's `near` (0 when not set) on a model, and its `near`
 * (or `pictureNear`) on a picture.
 */
export function campFlameAnchor(row: CampPieceFlameRow, stand: CampPieceFlameStand, out: THREE.Vector3): number {
    const model = stand.model?.parent ? stand.model : null;
    if (model) {
        box.setFromObject(model);
        box.getCenter(out);
        box.getSize(size);
        out.set(out.x + row.at[0] * size.x, box.min.y + row.lift * size.y, out.z + row.at[1] * size.z);
        return row.near ?? 0;
    }
    const feet = stand.mesh.position;
    const side = (row.pictureAt ?? 0) * stand.entry.piece.w;
    // Along the card, which turns to the view about its feet: its own +x.
    across.set(side, 0, 0).applyQuaternion(stand.mesh.quaternion);
    out.set(feet.x + across.x, feet.y + row.picture * stand.entry.piece.h, feet.z + across.z);
    return row.near ?? CAMP_3D_PIECE_FLAMES.pictureNear;
}

const VERTEX = /* glsl */ `
attribute vec3 iAt;
attribute vec4 iCardA, iCardB, iShape, iSeed;
attribute float iLevel;
uniform float uFlick;
varying vec2 vUv;
varying float vSeed, vHeat, vSpeed, vLick, vErosion, vGain;
void main() {
    // position: the card's corner (x, y) and which tongue (z): A the flanking one, B the middle one, drawn last.
    bool middle = position.z > 0.5;
    vec4 card = middle ? iCardB : iCardA;
    float flick = 1.0 + (iLevel - 1.0) * uFlick;
    vec4 mv = modelViewMatrix * vec4(iAt, 1.0);
    mv.xyz += vec3(card.x + position.x * card.z, position.y * card.w * flick, card.y + iShape.w);
    gl_Position = projectionMatrix * mv;
    vUv = position.xy;
    vSeed = middle ? iSeed.y : iSeed.x;
    vHeat = middle ? iSeed.w : iSeed.z;
    vLick = iShape.x;
    vSpeed = iShape.y;
    vErosion = iShape.z;
    vGain = iLevel;
}
`;

const FRAGMENT = flameFragment(`uniform float uTime;
varying vec2 vUv;
varying float vSeed, vHeat, vSpeed, vLick, vErosion, vGain;
#define uSpeed vSpeed
#define uLick vLick
#define uErosion vErosion
#define uGain vGain`);

/** One instance's attributes, by name, and how many floats each takes. */
const ATTRIBUTES = { iAt: 3, iCardA: 4, iCardB: 4, iShape: 4, iSeed: 4, iLevel: 1 } as const;
type AttributeName = keyof typeof ATTRIBUTES;

/** How much of the pool light's flicker a small flame's height takes (its brightness takes all of it). */
const HEIGHT_FLICK = 1.5;

/** A small flame's fixed half: its tongues and shape, from its row and its piece's id. */
interface FlameLayout {
    readonly row: CampPieceFlameRow;
    readonly values: Readonly<Record<Exclude<AttributeName, 'iAt' | 'iLevel'>, readonly number[]>>;
}

function flameLayout(row: CampPieceFlameRow, id: string): FlameLayout {
    const tongues = flameTongues(row.kind, row.size, hashString(`flame:${id}`));
    const middle = tongues[tongues.length - 1];
    // A lantern's one tongue leaves A empty: no width, no area, nothing drawn.
    const side = tongues.length > 1 ? tongues[0] : { x: 0, z: 0, halfWidth: 0, height: 0, seed: 0, heat: 0 };
    const kind = CAMP_3D_VFX.flame.kinds[row.kind];
    return {
        row,
        values: {
            iCardA: [side.x, side.z, side.halfWidth, side.height],
            iCardB: [middle.x, middle.z, middle.halfWidth, middle.height],
            iShape: [kind.lick, kind.speed, kind.erosion, 0],
            iSeed: [side.seed, middle.seed, side.heat, middle.heat],
        },
    };
}

/** The two cards every instance draws: corners (x, y) and the tongue (z). */
function cardsGeometry(): THREE.InstancedBufferGeometry {
    const geometry = new THREE.InstancedBufferGeometry();
    const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
    const positions = [0, 1].flatMap(tongue => corners.flatMap(([x, y]) => [x, y, tongue]));
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    return geometry;
}

/**
 * The yard's small flames, one instanced draw (`CampPieceFlamesLayer`): it
 * reads the props' stands each draw, places every row's flame on what
 * stands, and moves each burning piece's `CampFire` onto its wood.
 */
export class CampPieceFlames implements CampPieceFlamesLayer {
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
    private readonly time = { value: 0 };
    private readonly layouts = new Map<string, FlameLayout>();
    private readonly at = new THREE.Vector3();
    private capacity = 0;
    private alive = true;
    private count = 0;

    constructor() {
        const material = new THREE.ShaderMaterial({
            uniforms: { uTime: this.time, uFlick: { value: HEIGHT_FLICK }, ...stageGradeUniforms() },
            defines: stageGradeDefines({ noCurve: true }),
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.NormalBlending,
        });
        this.mesh = new THREE.Mesh(cardsGeometry(), material);
        this.mesh.name = 'camp-3d-piece-flames';
        // The cards open out in the vertex shader, round anchors spread over the yard.
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        this.mesh.userData['castsNoShadow'] = true;
        this.mesh.renderOrder = CAMP_3D_VFX.flame.renderOrder;
        this.grow(8);
        this.show();
    }

    /** The small flames drawn now. */
    get flames(): number {
        return this.mesh.visible ? this.count : 0;
    }

    /** One draw for all of them while any shows, none otherwise. */
    get drawCalls(): number {
        return this.mesh.visible ? 1 : 0;
    }

    /** Medium and up draw them; Low and the software row none, their glow standing in. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.alive = campFireAlive(settings);
        this.show();
    }

    /**
     * This draw: every stand's flame on what stands for it, a burning one's
     * fire moved there, each small flame breathing with its lamp's light.
     * `seconds` is the camp's clock (0 under reduced motion), and the pool
     * light's flicker clock too (`Camp3dLights.step`'s `nowMs`).
     */
    step(stands: Iterable<CampPieceFlameStand>, seconds: number, reducedMotion: boolean): void {
        this.time.value = reducedMotion ? 0 : seconds;
        let n = 0;
        for (const stand of stands) {
            const row = pieceFlameRow(stand.entry.piece.furnitureId);
            if (!row) continue;
            const near = campFlameAnchor(row, stand, this.at);
            if (stand.fire) {
                stand.fire.group.position.copy(this.at);
                const flame = stand.fire.group.getObjectByName('camp-3d-fire-flames') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
                const uniform = flame?.material.uniforms['uNear'];
                if (uniform) uniform.value = near;
                continue;
            }
            // A campfire row with no fire on it (its plan did not burn): no small flame stands in.
            if (row.kind === 'campfire') continue;
            if (n === this.capacity) this.grow(this.capacity * 2);
            this.write(n++, stand.id, row, near, furnitureLightFlicker({ flicker: true }, stand.id, seconds * 1000, reducedMotion));
        }
        this.count = n;
        this.mesh.geometry.instanceCount = n;
        for (const name of Object.keys(ATTRIBUTES)) this.attribute(name as AttributeName).needsUpdate = true;
        this.show();
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.removeFromParent();
        this.layouts.clear();
    }

    private show(): void {
        this.mesh.visible = this.alive && this.count > 0;
    }

    private write(index: number, id: string, row: CampPieceFlameRow, near: number, level: number): void {
        let layout = this.layouts.get(id);
        if (!layout || layout.row !== row) {
            layout = flameLayout(row, id);
            this.layouts.set(id, layout);
        }
        for (const [name, values] of Object.entries(layout.values)) this.attribute(name as AttributeName).array.set(values, index * ATTRIBUTES[name as AttributeName]);
        this.attribute('iShape').array[index * 4 + 3] = near;
        this.attribute('iAt').array.set([this.at.x, this.at.y, this.at.z], index * 3);
        this.attribute('iLevel').array[index] = level;
    }

    private attribute(name: AttributeName): THREE.InstancedBufferAttribute {
        return this.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
    }

    /** Room for `capacity` flames: each attribute again, its flames so far kept. */
    private grow(capacity: number): void {
        const geometry = this.mesh.geometry;
        for (const [name, width] of Object.entries(ATTRIBUTES)) {
            const array = new Float32Array(capacity * width);
            const old = geometry.getAttribute(name) as THREE.InstancedBufferAttribute | undefined;
            if (old) array.set(old.array as Float32Array);
            geometry.setAttribute(name, new THREE.InstancedBufferAttribute(array, width).setUsage(THREE.DynamicDrawUsage));
        }
        this.capacity = capacity;
    }
}

/** The yard's small flames, and every placed fire's anchor (`CampFireVfxChunk.campPieceFlames`). */
export function campPieceFlames(): CampPieceFlamesLayer {
    return new CampPieceFlames();
}
