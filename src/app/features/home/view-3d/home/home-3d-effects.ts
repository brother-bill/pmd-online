import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { ParticleFlipbookSpot } from '../../../../shared/lib/three/particle-flipbook';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { bellSwayAngle } from '../../lib/bell-sway';
import { DIG_MARKER_COLOUR } from '../../lib/garden-verbs';
import { ambienceEmitterCells } from '../../lib/room-effects';
import type { WalkDigFrame, WalkEffectFrame } from '../../services/walk-frame';
import { HOME_3D_WORLD_PER_PX, homeGrid } from './home-3d-layout';

/**
 * What the 2D room plays on top of what it is, drawn in the 3D room (the
 * 3D parity tickets, after the frame contract #1532): a rung bell's rock,
 * the dig-up carry's target outline, and the room's ambience. The room
 * frame carries the first two (`Home3dRoomFrame.effects` / `.dig`); the
 * ambience is a fact about the room's rows (`resolveRoomEffects`), as in 2D.
 */

/**
 * Every rung piece's rock this draw, radians CLOCKWISE on screen (2D's
 * sprite angle: `bellSwayAngle`, about the piece's feet), by instance id,
 * filled into `out`. A ring is listed for its whole `bellSwayMs()` and a
 * second ring on the same bell replaces the first in the frame, so the
 * rock restarts with no bookkeeping here. Reduced Motion rocks nothing:
 * 2D keeps the sound and drops the rock, and so does this view.
 */
export function home3dRingRocks(
    effects: readonly WalkEffectFrame[] | undefined,
    nowMs: number,
    reducedMotion: boolean,
    out: Map<string, number>,
): Map<string, number> {
    out.clear();
    if (reducedMotion || !effects) return out;
    for (const effect of effects) {
        if (effect.kind !== 'ring' || effect.instanceId === undefined) continue;
        out.set(effect.instanceId, THREE.MathUtils.degToRad(bellSwayAngle(nowMs - effect.startedMs)));
    }
    return out;
}

/**
 * Where the room's ambience emitters hang, world units: over the very cells
 * the 2D room stands its emitters on (`ambienceEmitterCells`), each at its
 * cell's centre, `HOME_3D.effects.ambienceRise` over the floor. All start at
 * 0, in step, as the 2D room's (one atlas, started together) do.
 */
export function home3dAmbienceSpots(room: Pick<RoomLayout, 'w' | 'h'>): ParticleFlipbookSpot[] {
    const grid = homeGrid(room);
    return ambienceEmitterCells(room).map(cell => {
        const at = gridToWorld(grid, cell.x + 0.5, cell.y + 0.5);
        return { x: at.x, y: HOME_3D.effects.ambienceRise, z: at.z, startedMs: 0 };
    });
}

/**
 * The dig-up carry's target as four bars on the floor, world units: the
 * outline of the frame's rectangle (cell-space px), `HOME_3D.effects.digLinePx`
 * sheet px wide and inside its edge, the bars meeting without overlap so the
 * see-through gold is even all round. Three-free numbers, for a spec.
 */
export function home3dDigBars(
    room: Pick<RoomLayout, 'w' | 'h'>,
    dig: WalkDigFrame,
): { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number }[] {
    const grid = homeGrid(room);
    const a = gridToWorld(grid, dig.x / CELL_PX, dig.y / CELL_PX);
    const b = gridToWorld(grid, (dig.x + dig.w) / CELL_PX, (dig.y + dig.h) / CELL_PX);
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const z0 = Math.min(a.z, b.z);
    const z1 = Math.max(a.z, b.z);
    const t = Math.min(HOME_3D.effects.digLinePx * HOME_3D_WORLD_PER_PX, (x1 - x0) / 2, (z1 - z0) / 2);
    if (!(t > 0)) return [];
    return [
        { x0, z0, x1, z1: z0 + t },
        { x0, z0: z1 - t, x1, z1 },
        { x0, z0: z0 + t, x1: x0 + t, z1: z1 - t },
        { x0: x1 - t, z0: z0 + t, x1, z1: z1 - t },
    ];
}

/**
 * The dig-up target's outline in the 3D room: ONE mesh of four flat bars
 * on the floor (`home3dDigBars`), in 2D's gold (`DIG_MARKER_COLOUR`) at the
 * 2D stroke's 0.95, unlit (2D draws it over the room's tint), depth-tested
 * over the rugs and under the contact shadows (`HOME_3D.floorLift.dig`), so
 * whoever stands on it stands over it. Its geometry is rebuilt only when
 * the rectangle moves; with no target it is hidden, and draws nothing.
 */
export class Home3dDigOutline {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    private key = '';

    constructor() {
        this.mesh = new THREE.Mesh(
            new THREE.BufferGeometry(),
            new THREE.MeshBasicMaterial({
                color: DIG_MARKER_COLOUR,
                transparent: true,
                opacity: HOME_3D.effects.digOpacity,
                depthWrite: false,
                side: THREE.DoubleSide,
                toneMapped: false,
            }),
        );
        this.mesh.name = 'home-3d-dig-target';
        this.mesh.visible = false;
    }

    /** The target this frame, in the room `room` (cell-space px), or none. */
    set(room: Pick<RoomLayout, 'w' | 'h'>, dig: WalkDigFrame | undefined): void {
        if (!dig) {
            this.mesh.visible = false;
            return;
        }
        const key = `${room.w}x${room.h}:${dig.x},${dig.y},${dig.w},${dig.h}`;
        if (key !== this.key) {
            this.key = key;
            const positions: number[] = [];
            const indices: number[] = [];
            const y = HOME_3D.floorLift.dig;
            for (const bar of home3dDigBars(room, dig)) {
                const at = positions.length / 3;
                positions.push(bar.x0, y, bar.z0, bar.x1, y, bar.z0, bar.x1, y, bar.z1, bar.x0, y, bar.z1);
                indices.push(at, at + 2, at + 1, at, at + 3, at + 2);
            }
            this.mesh.geometry.dispose();
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setIndex(indices);
            this.mesh.geometry = geometry;
        }
        this.mesh.visible = this.mesh.geometry.index !== null && this.mesh.geometry.index.count > 0;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
