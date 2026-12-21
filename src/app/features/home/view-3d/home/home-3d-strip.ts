import type * as THREE from 'three';

import { usedStripFrame, type UsedStripMotion } from '../../../dungeon/lib/sheets/animated-prop';
import type { WalkEffectFrame } from '../../services/walk-frame';
import type { Home3dImageArt } from './home-3d-art';

/**
 * Animated furniture in the 3D views (gap 14 of the 2026-11-18 parity
 * audit): a placed piece whose art is an animated `objects/` strip (a
 * flower bed's sway, a carpet's gust or tide, the signal tile's pulse) plays
 * its strip on its card or decal as the 2D prop does (`playAnimatedProp`),
 * where it used to stand on frame one. A row with a 3D model keeps its
 * model; a box (the stove) keeps its still box, whose five faces are cut
 * from one frame's pixels.
 *
 * Each frame is its own small texture, cut once from the strip's picture
 * by the view's texture registry (`PmdAssetTextures.imageRegion`, cached by
 * rectangle), so every piece on one strip shares the same few textures and
 * a frame change is a `map` swap: no new draw, no upload after the first.
 */

/** How a piece's strip plays: the rate and loop of its row (`furnitureAnimation`), and its cell's phase (`cellPhase`). */
export interface Home3dStripPlay {
    readonly fps: number;
    readonly loop: boolean;
    /** Frames to hold frame 0 before starting, so a bed does not sway in lockstep. */
    readonly phase: number;
    /**
     * Played by use, never by the clock (`AnimatedObject.onUse`, the diary):
     * frame 0 until the frame lists the piece `opening` or `closing`
     * (`home3dUsedStrips`), then `usedStripFrame`'s run, as 2D plays it.
     */
    readonly onUse?: true;
}

/** A used strip's run this draw: which way, and when it started on the view's clock. */
export interface Home3dStripUse {
    readonly motion: UsedStripMotion;
    readonly startedMs: number;
}

/**
 * Every piece whose used strip runs this draw, by instance id, filled into
 * `out`: the frame's `opening` effects (the diary's Team Log is up) and its
 * `closing` ones (the log just closed). The scene ends a piece's opening as
 * it starts the closing, so one piece is never listed both ways.
 */
export function home3dUsedStrips(
    effects: readonly WalkEffectFrame[] | undefined,
    out: Map<string, Home3dStripUse>,
): Map<string, Home3dStripUse> {
    out.clear();
    for (const effect of effects ?? []) {
        if (effect.instanceId === undefined || (effect.kind !== 'opening' && effect.kind !== 'closing')) continue;
        out.set(effect.instanceId, { motion: effect.kind === 'opening' ? 'open' : 'close', startedMs: effect.startedMs });
    }
    return out;
}

/**
 * The frame a strip of `frames` shows `elapsedMs` after its piece was
 * drawn: 2D's rule (`playAnimatedProp`), the phase a start DELAY of whole
 * frames, then frame 0 onwards, looping or held on the last. Frame 0
 * always under Reduce Motion, for a one-frame strip, for no rate, and for
 * a strip played by use (its runs are `usedStripFrame`'s, in `step`).
 */
export function home3dStripFrame(elapsedMs: number, frames: number, play: Home3dStripPlay, reducedMotion: boolean): number {
    if (play.onUse || reducedMotion || !(frames > 1) || !(play.fps > 0) || !Number.isFinite(elapsedMs)) return 0;
    const count = Math.floor(frames);
    const phase = ((Math.trunc(play.phase) % count) + count) % count;
    const t = elapsedMs - (phase * 1000) / play.fps;
    if (!(t > 0)) return 0;
    const frame = Math.floor((t * play.fps) / 1000);
    return play.loop ? frame % count : Math.min(count - 1, frame);
}

/** One strip's frame `index`: the same picture, its rectangle moved along row 0. */
export function home3dStripFrameArt(art: Home3dImageArt, index: number): Home3dImageArt {
    if (!art.region) return art;
    return { ...art, region: { ...art.region, x: art.region.x + index * art.region.w } };
}

/** What a strip piece's mesh hands over: its material, the frame-0 art, how it plays, and where frames load from. */
export interface Home3dStripPiece {
    readonly mesh: THREE.Object3D;
    readonly material: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial;
    readonly art: Home3dImageArt;
    readonly frames: number;
    readonly play: Home3dStripPlay;
    readonly load: (art: Home3dImageArt) => Promise<THREE.Texture>;
    /** True while the piece holds frame one whatever the clock says: a seed or a wilted bloom (`FlowerLook.still`), as 2D holds it. */
    readonly held?: () => boolean;
    /** The placed piece's instance id: what a used strip's run is looked up by (`step`'s `used`). */
    readonly key?: string;
}

interface StripEntry extends Home3dStripPiece {
    /** The view's clock at the first step: when this piece's strip started. */
    startMs: number | null;
    shown: number;
    /** Each frame's texture once cut; undefined while asked for, null if it failed. */
    readonly textures: (THREE.Texture | null | undefined)[];
}

/**
 * Every animated piece one view draws (the room's, or the camp's yard),
 * stepped once a draw. `add` is called once a piece's frame-0 picture is
 * on its material; it asks for the other frames at once (cut from the
 * picture already loaded, no new request), and its return takes the piece
 * out again (its material's dispose). A piece not in the scene graph (a
 * model standing in its place, a removed piece) is not stepped.
 */
export class Home3dStrips {
    private readonly entries = new Set<StripEntry>();
    private disposed = false;

    add(piece: Home3dStripPiece): () => void {
        if (this.disposed || !(piece.frames > 1)) return () => undefined;
        const frames = Math.floor(piece.frames);
        const entry: StripEntry = { ...piece, frames, startMs: null, shown: 0, textures: new Array(frames).fill(undefined) };
        entry.textures[0] = piece.material.map;
        for (let index = 1; index < frames; index++) {
            void piece.load(home3dStripFrameArt(piece.art, index)).then(
                texture => { entry.textures[index] = texture; },
                () => { entry.textures[index] = null; },
            );
        }
        this.entries.add(entry);
        return () => { this.entries.delete(entry); };
    }

    /** How many pieces play a strip now, for a spec and the probe. */
    get size(): number {
        return this.entries.size;
    }

    /**
     * This draw's frame on every piece in the scene: a cut frame shows, one
     * still being cut keeps the last. A used strip follows its run in `used`
     * (`home3dUsedStrips`, by `key`), and holds frame 0 with none.
     */
    step(nowMs: number, reducedMotion: boolean, used?: ReadonlyMap<string, Home3dStripUse>): void {
        if (this.disposed) return;
        for (const entry of this.entries) {
            if (!entry.mesh.parent) continue;
            entry.startMs ??= nowMs;
            const use = entry.play.onUse && entry.key !== undefined ? used?.get(entry.key) : undefined;
            const index = use
                ? usedStripFrame(use.motion, nowMs - use.startedMs, entry.frames, entry.play.fps, reducedMotion)
                : home3dStripFrame(nowMs - entry.startMs, entry.frames, entry.play, reducedMotion || !!entry.held?.());
            if (index === entry.shown) continue;
            const texture = entry.textures[index];
            if (!texture) continue;
            entry.shown = index;
            entry.material.map = texture;
        }
    }

    /** Forget every piece. The textures are the registry's, freed with it. */
    dispose(): void {
        this.disposed = true;
        this.entries.clear();
    }
}
