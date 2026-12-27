import * as THREE from 'three';

import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { Home3dLights } from '../home/home-3d-scene';
import type { SunNow } from './pack-room-sun';

/**
 * How the pack is meant to look, against its maker's own pictures (owner
 * 2026-12-21: ours was less bold). The room's own look is tuned for darker
 * art: a film curve that dulls clean whites and strong colors, a warm fill
 * near as bright as the key, and a key from the window side, which the pack's
 * whole walls stop. So a pack room keeps its colors through the curve, and is
 * lit from its open front corner, where the furniture casts onto the floor
 * and the walls that are there.
 */
export const PACK_LOOK = {
    exposure: 1.12,
    /** Toward the key: over the open front corner. */
    keyFrom: new THREE.Vector3(0.62, 1, 0.5).normalize(),
    /** Against the room's own rows, whose hour they keep. */
    key: 0.95,
    fill: 0.6,
    /** What the night takes of both, so that the lamps and the moon are seen. */
    nightDim: 0.4,
    /** How far each leans from the room's warm light to white. */
    whiter: { key: 0.9, fill: 1 },
    shadow: { intensity: 0.9, radius: 2.5 },
    /** With windows the key is theirs, higher than the sun so that its shadows stay short, and the front corner only fills in. */
    sunny: { steep: 2.6, front: 0.34, frontFrom: new THREE.Vector3(0.62, 0.5, 0.5).normalize(), shadow: 0.8 },
    /** Round a room it is dark, as round the first home's (owner 2026-12-24); round a yard it is the hour's. */
    backdrop: { room: 0x0a0c14, day: 0x66adb8, dusk: 0x8a6a78, night: 0x141d33 },
} as const;

const WHITE = new THREE.Color(0xffffff);

/** The room's lights for this instant, as a pack room takes them; `dark` is how far it is night. */
export function lightPack({ fill, key }: Home3dLights, dark = 0): void {
    const left = 1 - dark * PACK_LOOK.nightDim;
    fill.intensity *= PACK_LOOK.fill * left;
    key.intensity *= PACK_LOOK.key * left;
    fill.color.lerp(WHITE, PACK_LOOK.whiter.fill);
    key.color.lerp(WHITE, PACK_LOOK.whiter.key);
    // The same way off as the room had it: its shadow box is a ball's, so any side will do.
    const off = key.position.distanceTo(key.target.position);
    key.position.copy(key.target.position).addScaledVector(PACK_LOOK.keyFrom, off);
    key.shadow.intensity = PACK_LOOK.shadow.intensity;
    key.shadow.radius = PACK_LOOK.shadow.radius;
}

/**
 * The same for a room with windows, as the first home's was lit: the key
 * comes from the windows' side in the hour's color, so what stands in the
 * room throws its shadow away from them, and the light from all round falls
 * with the hour. `front` lights what faces the lens, which that key misses.
 */
export function lightSunny({ fill, key }: Home3dLights, front: THREE.DirectionalLight, sun: SunNow, toward: THREE.Vector3): void {
    const { steep, front: share, frontFrom, shadow } = PACK_LOOK.sunny;
    fill.intensity *= sun.fill;
    fill.color.copy(sun.fillColor);
    fill.groundColor.copy(sun.fillColor).multiplyScalar(0.62);
    front.intensity = key.intensity * sun.key * share;
    front.color.copy(sun.keyColor).lerp(sun.fillColor, 0.6);
    front.target.position.set(0, 0, 0);
    front.position.copy(frontFrom).multiplyScalar(10);
    key.intensity *= sun.key;
    key.color.copy(sun.keyColor);
    const off = key.position.distanceTo(key.target.position);
    const from = toward.clone();
    from.y *= steep;
    key.position.copy(key.target.position).addScaledVector(from.normalize(), off);
    key.shadow.intensity = shadow;
    key.shadow.radius = PACK_LOOK.shadow.radius;
}

/** The curve and the exposure, before each draw. */
export function tonePack(renderer: Pick<THREE.WebGLRenderer, 'toneMapping' | 'toneMappingExposure'>): void {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = PACK_LOOK.exposure;
}

/** What stands behind the set: the dark round a room, the hour round a yard. */
export function packBackdrop({ nightStrength, duskMix }: LightingFrame, outdoors: boolean, out: THREE.Color): THREE.Color {
    const { room, day, dusk, night } = PACK_LOOK.backdrop;
    if (!outdoors) return out.set(room);
    return out.set(day).lerp(new THREE.Color(dusk), duskMix).lerp(new THREE.Color(night), nightStrength);
}
