/**
 * Reads the Colosseum's Phaser display list as the 3D view draws it, once
 * per frame. Three-free and Phaser-free (duck typed), so a spec can feed it
 * plain objects.
 *
 * The 2D scene keeps running every frame while 3D is up (Phaser steps
 * headless, `PhaserLoopPark.simulate`), so the presenter still plays the
 * sealed event log on its own clock: steps, waves, each strike on its hit
 * frame, the hit flash, the damage numbers, the faints. The 3D view does
 * not re-play any of it; it reads what the scene shows NOW and stands it in
 * the bowl. That is what keeps the two views one bout: the same sim, the
 * same events, the same timing, and a switch mid-bout is a change of
 * picture only.
 *
 * What is read, by the presenter's and the scene's own conventions
 * (`colosseum-presenter.ts`, `colosseum.scene.ts`, pinned by
 * `colosseum-3d-mirror.spec.ts`):
 *
 *  - fighters: the sprites named `colosseum-<id>` (frame, pose, alpha:
 *    the hit blink and the faint's fade come with it);
 *  - the shadows under the fighters and the hosts (`SHADOW_TEXTURE`);
 *  - the side rings and their pooled light: images of `colosseum-ring` /
 *    `colosseum-underglow` (tint, alpha, scale; the pilot's gold ring too);
 *  - the hop-in reticles and the pilot's chevron;
 *  - move VFX: the particle sprites the scene's `playParticleEvent` adds
 *    (depth 9–11, `EFFECT_DEPTH_UNDER/OVER`);
 *  - damage numbers: the presenter's pooled Text labels;
 *  - props (depth 30) and the hosts (depth 40), with their flutter and bounce;
 *  - the start lines' tint.
 *
 * Everything else (the painted ground, the crowd, the bars' Graphics, the
 * pilot's aim tile, the placement drawing) the 3D view draws itself, from
 * what the scene reports (`Colosseum3dSource`: each fighter's shown HP and
 * whether its bar is up, the aim tile, each stand's cheer).
 */

import { SHADOW_TEXTURE } from '../../../shared/lib/pokemon-sprite/shadow-art';

/** The slice of a Phaser `TextureSource`. */
export interface MirrorSource {
    image?: unknown;
    width: number;
    height: number;
}

/** The slice of a Phaser `Frame`. */
export interface MirrorFrameLike {
    name?: string | number;
    cutX: number;
    cutY: number;
    cutWidth: number;
    cutHeight: number;
    x: number;
    y: number;
    realWidth: number;
    realHeight: number;
    rotated?: boolean;
    source: MirrorSource;
}

/** The slice of a Phaser game object the mirror reads. */
export interface MirrorObject {
    type: string;
    name?: string;
    visible: boolean;
    alpha: number;
    depth: number;
    x: number;
    y: number;
    displayOriginX?: number;
    displayOriginY?: number;
    scaleX?: number;
    scaleY?: number;
    flipX?: boolean;
    flipY?: boolean;
    rotation?: number;
    tintTopLeft?: number;
    displayWidth?: number;
    displayHeight?: number;
    width?: number;
    height?: number;
    frame?: MirrorFrameLike;
    texture?: { key: string; frames?: object; getSourceImage?(name?: string): unknown };
    /** Text only. */
    canvas?: unknown;
    text?: string;
    /** Sprite only: the animation playing (its frames' names). */
    anims?: { currentAnim?: { frames?: readonly { textureFrame?: string | number }[] } | null } | null;
}

/** Depth bands of `colosseum.scene.ts` / `colosseum-presenter.ts`. */
export const BANDS = {
    lines: [2.5, 4],
    particle: [9, 11.5],
    prop: [30, 31],
    host: [40, 41],
    fighter: [100, 101],
    /** The hop-in marks' list numbers (`FIGHTER_DEPTH + 56`). */
    mark: [155.5, 156.5],
    number: [159.5, 161],
} as const;

export const TEXTURE_KEYS = {
    ring: 'colosseum-ring',
    glow: 'colosseum-underglow',
    chevron: 'colosseum-pilot-chevron',
    reticle: 'colosseum-reticle',
    startLine: 'colosseum-start-line',
} as const;

export const FIGHTER_NAME_PREFIX = 'colosseum-';

export type MirrorRole = 'fighter' | 'prop' | 'host' | 'particle';

export interface MirrorSprite {
    readonly obj: MirrorObject;
    readonly role: MirrorRole;
    /** Fighters only: the presenter's id. */
    readonly id?: string;
}

export interface MirrorDecal {
    readonly obj: MirrorObject;
    readonly kind: 'ring' | 'glow' | 'line';
}

export interface MirrorFrame {
    readonly sprites: MirrorSprite[];
    readonly decals: MirrorDecal[];
    /** The shadows under the fighters and the hosts (`SHADOW_TEXTURE`). */
    readonly shadows: MirrorObject[];
    readonly reticles: MirrorObject[];
    readonly chevron: MirrorObject | null;
    readonly numbers: MirrorObject[];
    /** The marks' list numbers, over their reticles. */
    readonly markNumbers: MirrorObject[];
}

const within = (d: number, band: readonly [number, number]) => d >= band[0] && d < band[1];

/** One pass over the display list: what the 3D view draws from it this frame. */
export function readMirror(children: readonly MirrorObject[]): MirrorFrame {
    const out: MirrorFrame = { sprites: [], decals: [], shadows: [], reticles: [], chevron: null, numbers: [], markNumbers: [] };
    let chevron: MirrorObject | null = null;
    for (const obj of children) {
        if (!obj.visible || obj.alpha <= 0.01) continue;
        const key = obj.texture?.key ?? '';
        if (obj.type === 'Text') {
            if (within(obj.depth, BANDS.number)) out.numbers.push(obj);
            else if (within(obj.depth, BANDS.mark)) out.markNumbers.push(obj);
            continue;
        }
        if (obj.type !== 'Sprite' && obj.type !== 'Image') continue;
        if (key === SHADOW_TEXTURE) {
            if (within(obj.depth, BANDS.fighter) || within(obj.depth, BANDS.host)) out.shadows.push(obj);
        } else if (key === TEXTURE_KEYS.ring) out.decals.push({ obj, kind: 'ring' });
        else if (key === TEXTURE_KEYS.glow) out.decals.push({ obj, kind: 'glow' });
        else if (key === TEXTURE_KEYS.startLine) out.decals.push({ obj, kind: 'line' });
        else if (key === TEXTURE_KEYS.reticle) out.reticles.push(obj);
        else if (key === TEXTURE_KEYS.chevron) chevron = obj;
        else if (obj.type === 'Sprite' && obj.name?.startsWith(FIGHTER_NAME_PREFIX)) {
            out.sprites.push({ obj, role: 'fighter', id: obj.name.slice(FIGHTER_NAME_PREFIX.length) });
        } else if (within(obj.depth, BANDS.particle)) out.sprites.push({ obj, role: 'particle' });
        else if (within(obj.depth, BANDS.prop)) out.sprites.push({ obj, role: 'prop' });
        else if (obj.type === 'Sprite' && within(obj.depth, BANDS.host)) out.sprites.push({ obj, role: 'host' });
    }
    return { ...out, chevron };
}

/** The middle of a shadow as the 2D scene draws it: its origin is its body's, not its own middle (`drawShadowFrame`). */
export function shadowCenter(obj: MirrorObject): { x: number; y: number } {
    const { width = 0, height = 0, scaleX = 1, scaleY = 1 } = obj;
    return {
        x: obj.x + (width / 2 - (obj.displayOriginX ?? width / 2)) * scaleX,
        y: obj.y + (height / 2 - (obj.displayOriginY ?? height / 2)) * scaleY,
    };
}

/** The sprite a label, a reticle or a chevron belongs to: the nearest fighter under it on screen. */
export function ownerOf<T extends { x: number; y: number }>(label: { x: number; y: number }, fighters: readonly T[]): T | null {
    let best: T | null = null;
    let bestScore = Infinity;
    for (const f of fighters) {
        const dx = Math.abs(f.x - label.x);
        const dy = f.y - label.y;
        // Above its owner (or a few px below, a reticle sits on the body).
        if (dy < -8 || dx > 20) continue;
        const score = dx * 4 + Math.abs(dy);
        if (score < bestScore) {
            bestScore = score;
            best = f;
        }
    }
    return best;
}
