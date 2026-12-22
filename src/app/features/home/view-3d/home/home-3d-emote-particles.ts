import type * as THREE from 'three';

import type { WalkEffectFrame } from '../../services/walk-frame';
import {
    particleFlipbookMs,
    type ParticleFlipbookSheet,
    type ParticleFlipbookSpot,
} from '../../../../shared/lib/three/particle-flipbook';
import { ParticleSheetPlayer } from '../../../../shared/lib/three/particle-sheet-player';
import { HOME_3D_WORLD_PER_PX } from './home-3d-layout';

/**
 * An emote's `Emote_*` particle over the walker or a ghost, in a 3D walk
 * view (gap 5 of the 2026-11-18 parity audit): the sheet 2D plays
 * (`SceneEmoteStage`'s `playParticle`), from an `emote` entry in the frame's
 * effects, through `ParticleFlipbook`. The glyph's bubble is already a chat
 * chip over the body; this is the PMD flourish beside it, so 2D's rule
 * holds in 3D too: the particle is never the only channel.
 *
 * One flipbook a sheet (nine sheets exist, a party rarely plays two at
 * once), so a burst of emotes is one draw a sheet, and none at rest.
 * Played under Reduce Motion, as 2D plays it. The room and the camp share
 * this; each says where a body's feet are in its world (`place`).
 */

/** One sheet's play: its quad's centre in the view's world, and when it starts and is over. */
export interface EmoteParticleSpot extends ParticleFlipbookSpot {
    readonly sheet: string;
    readonly endMs: number;
}

/**
 * The particle sheets' player, from this file so the room's lazy chunk
 * (`Home3dScene.loadEmotes`) hands the same one to its beds' sparkle
 * (`Camp3dSparkleSource.player`).
 */
export { ParticleSheetPlayer } from '../../../../shared/lib/three/particle-sheet-player';
/**
 * The flipbook itself, for the room's ambience (`Home3dScene.syncAmbience`):
 * a room whose rows name one waits on its sheet's picture anyway, so it
 * waits on this chunk too, and the room's first draw carries neither
 * (2026-12-21, paying for the diary lying on its table, doc 30 A6).
 */
export { ParticleFlipbook } from '../../../../shared/lib/three/particle-flipbook';

/** How long a one-shot sheet plays, ms: its row at the 2D loader's rate. */
export { particleFlipbookMs as emoteParticleMs } from '../../../../shared/lib/three/particle-flipbook';

/**
 * Where an emote's particle plays (THREE-free, for a spec): over the
 * speaker's feet as the view stands them (`feet`, world units), as high as
 * 2D plays it over them (`lift`, sprite px at the views' px-to-world scale,
 * the scale `chatHeadWorld` is in), from its own start for one play.
 * `liftScale` is how many times its true size the body is drawn there
 * (`ActorSteadyScale.worldScaleAt`), so the particle stays at the drawn head.
 */
export function emoteParticleSpot(
    effect: Pick<WalkEffectFrame, 'startedMs' | 'lift'>,
    feet: { readonly x: number; readonly y: number; readonly z: number },
    sheet: ParticleFlipbookSheet,
    liftScale = 1,
): EmoteParticleSpot {
    return {
        sheet: sheet.key,
        x: feet.x,
        y: feet.y + (effect.lift ?? 0) * HOME_3D_WORLD_PER_PX * liftScale,
        z: feet.z,
        startedMs: effect.startedMs,
        endMs: effect.startedMs + particleFlipbookMs(sheet),
    };
}

export interface EmoteParticlesOptions {
    /** The flipbooks' mesh names start with it (`home-3d-emote`, `camp-3d-emote`), for a probe. */
    readonly name: string;
    /** The 2D particle manifest's row for a key (`ParticleLoaderService.sheet`), or null. */
    readonly sheet: (key: string) => ParticleFlipbookSheet | null;
    /** The sheet's picture (`particleSheetPath`, through the view's textures). */
    readonly texture: (sheet: ParticleFlipbookSheet) => Promise<THREE.Texture>;
    /** The speaker's feet in the view's world for an effect's frame px; null to play nothing. */
    readonly place: (effect: WalkEffectFrame) => { readonly x: number; readonly y: number; readonly z: number } | null;
    /** How many times its true size a body standing on `feet` is drawn (the view's steady size); absent, 1. */
    readonly liftScale?: (feet: { readonly x: number; readonly y: number; readonly z: number }) => number;
}

/**
 * The emote particles one view plays. An emote starts on the first frame
 * that lists its id (ids rise across the page) and plays its sheet once
 * from its own `startedMs`, to its last frame even if the frame stops
 * listing it, as 2D's fire-and-forget sprite does. A sheet's picture is
 * fetched the first time an emote needs it; a missing sheet plays nothing.
 */
export class EmoteParticles {
    private readonly player: ParticleSheetPlayer;
    readonly group: THREE.Group;
    private lastId = 0;

    constructor(private readonly options: EmoteParticlesOptions) {
        this.player = new ParticleSheetPlayer({
            name: `${options.name}-particles`,
            sheet: options.sheet,
            texture: options.texture,
            meshName: (_id, sheet) => `${options.name}-${sheet.key}`,
            worldPerPx: HOME_3D_WORLD_PER_PX,
        });
        this.group = this.player.group;
    }

    /** Start every emote particle this frame lists for the first time. */
    sync(effects: readonly WalkEffectFrame[] | undefined): void {
        if (!effects) return;
        const started: EmoteParticleSpot[] = [];
        for (const effect of effects) {
            if (effect.id <= this.lastId) continue;
            this.lastId = Math.max(this.lastId, effect.id);
            if (effect.kind !== 'emote' || !effect.sheet) continue;
            const sheet = this.player.sheet(effect.sheet);
            const feet = sheet ? this.options.place(effect) : null;
            if (!sheet || !feet) continue;
            // Handed out under the key it was asked by.
            started.push({ ...emoteParticleSpot(effect, feet, sheet, this.options.liftScale?.(feet) ?? 1), sheet: effect.sheet });
        }
        this.player.add(started);
    }

    /** Lay this draw's frames at `nowMs`, tinted by the view's light (white without), a played-out sheet dropped. */
    step(nowMs: number, tint?: THREE.Color): void {
        this.player.step(nowMs, tint);
    }

    /** How many particles drew on the last `step`, every sheet: for a spec and the probe. */
    playing(): number {
        return this.player.playing();
    }

    /** The flipbooks' meshes: not surfaces, so an AO pass must not see them. */
    meshes(): THREE.Object3D[] {
        return this.player.meshes();
    }

    dispose(): void {
        this.player.dispose();
    }
}
