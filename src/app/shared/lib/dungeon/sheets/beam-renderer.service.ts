import { Injectable, inject } from '@angular/core';
import Phaser from 'phaser';
import { EFFECT_DEPTH_OVER } from '../particle/particle-loader.service';
import { beamLayout, type BeamLayout } from './beam-layout';
import { SheetLoaderService } from './sheet-loader.service';
import type { GridPosition } from '../turn-system/entity-types';

/** Beams carry no timing in the dump (doc 30 §3) — this is the game's pick. */
export const DEFAULT_BEAM_FPS = 12;

export interface BeamOptions {
    fps?: number;
    /**
     * Hold the beam on screen for this long, looping the layers. Omit (or
     * 0) to play exactly one cycle and remove.
     */
    holdMs?: number;
    /**
     * Reduced motion (A5): draw THIS frame of every layer, still, for
     * `holdMs`, instead of running the strip. A 14-frame column becomes the
     * single flash SC 2.3.3 asks for, and — unlike a slowed-down cycle —
     * nothing on screen moves. Out-of-range indices clamp to the strip.
     */
    flashFrame?: number;
}

export interface BeamInstance {
    sprites: Phaser.GameObjects.Sprite[];
    /** The geometry that was drawn — null when the beam was unavailable. */
    layout: BeamLayout | null;
    /** Tear down early; the beam removes itself otherwise. */
    stop(): void;
    /** Resolves when the beam has been removed. */
    whenComplete: Promise<void>;
}

/**
 * Draw a beam from one tile to another (design doc 30 §3.3, ticket A1).
 *
 * Tail on the source tile, Body tiled or stretched along the line, Head on
 * the impact tile — all rotated onto the line, all on ONE animation clock
 * (same fps, started together, the first layer's completion ends the beam),
 * all at `EFFECT_DEPTH_OVER` so they draw over the entities they connect.
 * Layers the manifest marks absent (the 1×1 placeholder: `Column_*` has no
 * tail, `Lightning_RSE` no head) are simply not drawn.
 *
 * Nothing here throws. A missing beam, or a sheet that 404s, yields an
 * inert instance — `AppEvents.PLAY_BEAM` is fire-and-forget and is replayed
 * from peer events, so a client whose CDN fetch failed must degrade to "no
 * beam", never to a rejected promise on the turn loop.
 */
@Injectable({ providedIn: 'root' })
export class BeamRenderer {
    private readonly sheets = inject(SheetLoaderService);

    async play(
        scene: Phaser.Scene,
        from: GridPosition,
        to: GridPosition,
        key: string,
        opts: BeamOptions = {},
    ): Promise<BeamInstance> {
        const fps = opts.fps ?? DEFAULT_BEAM_FPS;
        const declared = this.sheets.beamLayers(key);
        if (declared.length === 0) return inert();

        // Load every declared layer before drawing any of them: a beam half
        // on screen reads worse than no beam at all.
        const available = (
            await Promise.all(
                declared.map(async layer => ({
                    layer,
                    ok: await this.sheets.ensureLoaded(scene, 'beam', layer.sheet.key, fps),
                })),
            )
        )
            .filter(entry => entry.ok)
            .map(entry => entry.layer);
        if (available.length === 0) return inert();

        const geometryOf = (name: string) => {
            const found = available.find(entry => entry.name === name);
            return found
                ? {
                      frame_width: found.layer.frame_width,
                      frame_height: found.layer.frame_height,
                      stretch: found.layer.stretch,
                  }
                : undefined;
        };
        const layout = beamLayout(from, to, {
            tail: geometryOf('Tail'),
            body: geometryOf('Body'),
            head: geometryOf('Head'),
        });

        // A still flash never loops, so it never needs the repeat form —
        // it is torn down by the hold timer below like a held beam is.
        const flash = opts.flashFrame != null;
        const repeat = !flash && (opts.holdMs ?? 0) > 0 ? -1 : 0;
        const sprites: Phaser.GameObjects.Sprite[] = [];

        const spawn = (sheetKey: string, x: number, y: number, scaleY = 1) => {
            const anim = flash ? null : this.sheets.resolveAnim(scene, 'beam', sheetKey, 'down', fps);
            if (!flash && !anim) return;
            const sprite = scene.add
                .sprite(x, y, this.sheets.textureKey('beam', sheetKey))
                .setOrigin(0.5, 0.5)
                .setDepth(EFFECT_DEPTH_OVER);
            sprite.setRotation(layout.rotation);
            sprite.setScale(1, scaleY);
            if (anim) sprite.anims.play({ key: anim, repeat, frameRate: fps });
            else sprite.setFrame(this.flashFrameName(sheetKey, opts.flashFrame ?? 0));
            sprites.push(sprite);
        };

        const sheetFor = (name: string) => available.find(entry => entry.name === name)?.sheet.key;

        const tailKey = sheetFor('Tail');
        if (tailKey && layout.tail) spawn(tailKey, layout.tail.x, layout.tail.y);
        const bodyKey = sheetFor('Body');
        if (bodyKey) {
            for (const segment of layout.body) {
                spawn(bodyKey, segment.x, segment.y, segment.scaleY);
            }
        }
        const headKey = sheetFor('Head');
        if (headKey && layout.head) spawn(headKey, layout.head.x, layout.head.y);

        if (sprites.length === 0) return inert();

        let done = false;
        let resolve!: () => void;
        const whenComplete = new Promise<void>(r => (resolve = r));
        let timer: Phaser.Time.TimerEvent | null = null;

        const clock = sprites[0];
        const finish = () => {
            if (done) return;
            done = true;
            timer?.remove(false);
            timer = null;
            clock.off(Phaser.Animations.Events.ANIMATION_COMPLETE, finish);
            for (const sprite of sprites) {
                sprite.anims.stop();
                sprite.destroy();
            }
            resolve();
        };

        // A still flash has no animation to complete, so the timer is the
        // ONLY thing that can tear it down — waiting on ANIMATION_COMPLETE
        // there would leave the frame painted on the floor forever.
        if (repeat === -1 || flash) {
            timer = scene.time.addEvent({
                delay: Math.max(0, opts.holdMs ?? 0),
                callback: finish,
                loop: false,
            });
        } else {
            clock.once(Phaser.Animations.Events.ANIMATION_COMPLETE, finish);
        }

        return { sprites, layout, stop: finish, whenComplete };
    }

    /**
     * The atlas frame name for a still flash. The generator emits
     * `<key>_<row:03d>_<col:03d>.png` and every beam layer is one row, so
     * the index is clamped into that row rather than trusted — a caller's
     * frame constant outliving a re-rip must degrade to the last frame, not
     * to a missing-texture box.
     */
    private flashFrameName(sheetKey: string, frame: number): string {
        const sheet = this.sheets.get('beam', sheetKey);
        const last = Math.max(0, (sheet?.frames_per_row ?? 1) - 1);
        const index = Math.min(Math.max(0, Math.round(frame)), last);
        return `${sheetKey}_000_${index.toString().padStart(3, '0')}.png`;
    }
}

/** Nothing to draw — callers never special-case an unavailable beam. */
function inert(): BeamInstance {
    return { sprites: [], layout: null, stop: () => undefined, whenComplete: Promise.resolve() };
}
