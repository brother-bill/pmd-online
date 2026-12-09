/**
 * A sprite whose art was freed from under it goes blank, never fatal.
 *
 * Sentry PMD-ONLINE-M ("can't access property resolution, i.source is
 * null", 265 events), PMD-ONLINE-N and -31 ("sourceSize of null", 177) and
 * the players' "frozen in town" reports (dec7, 2026-12-06) are one fault:
 * a texture was removed (`TextureManager.remove`) while a game object still
 * showed one of its frames. Phaser's `Frame.destroy` nulls the frame's
 * `source`, `data` and `texture`, and the object keeps the dead frame. The
 * next read of it throws inside Phaser's step: the Canvas renderer reads
 * `frame.source.resolution`, the WebGL one `frame.source.glTexture`, and a
 * sizing (`setSizeToFrame`, `getBounds`, `displayWidth`) reads
 * `frame.data.sourceSize`. A throw there is a frozen game for good, because
 * Phaser's `RequestAnimationFrame.step` asks for the next frame only after
 * the current one returns.
 *
 * Every sweep that frees art already tries not to free what a live scene
 * shows (`unloadAllExcept`'s `sceneStillDraws`, the town budget's display
 * list read, the handoff stilling its objects), and each was one more case
 * found by a freeze. This is the floor under all of them: whenever a texture
 * goes, every object still holding a dead frame is moved
 * onto Phaser's blank `__DEFAULT` texture in the same call, before anything
 * can draw or size it, and its animation is stopped (so Phaser's own
 * `AnimationState.globalRemove`, when the animation goes after its texture,
 * finds nothing playing to put back on frame 0). The owner of the
 * object loads its art again the next time it plays an animation
 * (`PMDAnimationDriver` repairs a missing one), so a walker blinks rather
 * than taking the game with it.
 *
 * A live scene losing art it shows is still a bug in whatever freed it, so
 * each one is reported (`onOrphan`) with the texture, the scene and the
 * object's type: that is the lead to the sweep at fault.
 *
 * The removal-time repair reaches only what a scene lists (its display and
 * update lists) at the moment the texture goes. A dead frame set on an
 * object AFTER that (a driver holding a cached `Frame`), or an object on
 * neither list, still reached WebGL's `TexturerImage.run`, which reads
 * `frame.source.resolution` (PMD-ONLINE-M's `initialize.run`, #6007). So on
 * WebGL the quad submitter is guarded too (`installWebglDrawGuard`): an
 * object about to be drawn from a dead frame is repaired the same way and
 * skipped for that frame. The Canvas renderer has its own draw-time skip
 * (`canvas-tint.ts`).
 */

/** Phaser's blank texture (`TextureManager.boot`), what a repaired object shows. */
export const BLANK_TEXTURE = '__DEFAULT';

/** `Phaser.Textures.Events.REMOVE`, by value (this file imports nothing from Phaser). */
const TEXTURE_REMOVED = 'removetexture';

/** `Phaser.Scenes.RUNNING`: a scene the player is looking at. */
const SCENE_RUNNING = 5;

/** The slice of a `Phaser.Textures.Frame` that tells a destroyed one. */
interface FrameLike {
    source?: unknown;
    data?: unknown;
    texture?: unknown;
}

/** The slice of a game object this reads and repairs. */
interface ObjectLike {
    type?: string;
    frame?: FrameLike | null;
    texture?: { key?: unknown } | null;
    list?: unknown;
    anims?: { stop?: () => unknown } | null;
    setTexture?: (key: string) => unknown;
    setVisible?: (visible: boolean) => unknown;
}

interface SceneLike {
    sys?: {
        settings?: { key?: string; status?: number };
        displayList?: { list?: readonly unknown[] } | null;
        updateList?: { getActive?: () => readonly unknown[] } | null;
    };
}

/** What a repair found: an object that held a frame of a texture that is gone. */
export interface OrphanedObject {
    /** The scene it is in. */
    scene: string;
    /** Whether that scene is the one running (rather than leaving or asleep). */
    live: boolean;
    /** The game object's type ('Sprite', 'Image', …). */
    type: string;
    /** The texture removed when this was found, if a texture removal found it. */
    texture?: string;
    /**
     * `'draw'` when the WebGL draw guard caught it (a dead frame about to be
     * drawn, which the removal-time repair never saw); absent when a texture
     * removal found it.
     */
    caught?: 'draw';
}

/**
 * Is this frame one Phaser has destroyed (its texture removed)? A missing
 * frame on an object that shows one counts too: nothing can draw it.
 */
export function frameIsGone(frame: FrameLike | null | undefined): boolean {
    if (!frame || typeof frame !== 'object') return true;
    return frame.source == null || frame.data == null || frame.texture == null;
}

/** Does this object show a texture frame (an Image, a Sprite, a Text…)? */
function showsFrame(object: ObjectLike): boolean {
    return 'frame' in object && typeof object.setTexture === 'function';
}

/**
 * Move one object off a dead frame onto the blank texture, its animation
 * stopped. True when it needed it. Never throws: a repair that cannot be
 * made hides the object instead.
 */
export function repairOrphanedObject(object: ObjectLike): boolean {
    if (!showsFrame(object) || !frameIsGone(object.frame)) return false;
    try {
        object.anims?.stop?.();
    } catch {
        /* an animation that cannot stop is stopped by the texture below */
    }
    try {
        object.setTexture?.(BLANK_TEXTURE);
    } catch {
        // No texture manager to ask (the object's scene is gone): it is not
        // drawn again either way, but say so in the only way left.
        try { object.setVisible?.(false); } catch { /* nothing left to do */ }
    }
    return true;
}

/**
 * Repair every object in these scenes that holds a dead frame: each scene's
 * display list (into containers and layers) and its update list (a sprite
 * stepped but not drawn). Returns what was repaired.
 */
export function repairOrphanedObjects(scenes: readonly SceneLike[], texture?: string): OrphanedObject[] {
    const found: OrphanedObject[] = [];
    for (const scene of scenes) {
        const sys = scene?.sys;
        if (!sys) continue;
        const key = sys.settings?.key ?? '';
        const live = sys.settings?.status === SCENE_RUNNING;
        const seen = new Set<unknown>();
        const visit = (node: unknown, depth: number): void => {
            if (!node || typeof node !== 'object' || seen.has(node) || depth > 32) return;
            seen.add(node);
            const object = node as ObjectLike;
            if (repairOrphanedObject(object)) {
                found.push({ scene: key, live, type: object.type ?? 'unknown', ...(texture ? { texture } : {}) });
            }
            if (Array.isArray(object.list)) for (const child of object.list) visit(child, depth + 1);
        };
        for (const object of sys.displayList?.list ?? []) visit(object, 0);
        let stepped: readonly unknown[] = [];
        try { stepped = sys.updateList?.getActive?.() ?? []; } catch { stepped = []; }
        for (const object of stepped) visit(object, 0);
    }
    return found;
}

/** Where an orphaned frame is reported (`CrashReportService.captureDegradation`). */
export const ORPHANED_FRAME_WHERE = 'rendering/orphaned-frame';

/**
 * The report for one: grouped by scene and object type (the message), with
 * the texture that went as a tag, since one sweep removes many.
 */
export function orphanedFrameReport(orphan: OrphanedObject): {
    where: string;
    message: string;
    tags: Record<string, string>;
} {
    if (orphan.caught === 'draw') {
        // Its own message, so it groups apart: a draw-time catch is a dead
        // frame set after the removal (or on an unlisted object), a
        // different lead from a sweep freeing art a scene shows.
        return {
            where: ORPHANED_FRAME_WHERE,
            message: `A ${orphan.type} in ${orphan.scene} was about to be drawn from a removed texture`,
            tags: { scene: orphan.scene, object: orphan.type, texture: orphan.texture ?? 'unknown', caught: 'draw' },
        };
    }
    return {
        where: ORPHANED_FRAME_WHERE,
        message: `A texture was removed under a live ${orphan.type} in ${orphan.scene}`,
        tags: { scene: orphan.scene, object: orphan.type, texture: orphan.texture ?? 'unknown' },
    };
}

/** The WebGL quad submitter's name in Phaser's `RenderNodeManager`. */
const QUAD_SUBMITTER = 'SubmitterQuad';

/** `SubmitterQuad.run`'s signature, as Phaser calls it. */
type SubmitRun = (
    drawingContext: unknown,
    gameObject: unknown,
    parentMatrix: unknown,
    element: unknown,
    texturerNode: unknown,
    transformerNode: unknown,
    tinterNode: unknown,
    normalMap: unknown,
    normalMapRotation: unknown,
) => unknown;

/** The slice of a WebGL render node this wraps. */
interface SubmitterLike {
    run?: SubmitRun;
}

/** The slice of `Phaser.Game` the guard listens to. */
export interface OrphanGuardGame {
    readonly textures?: {
        on?: (event: string, fn: (key: unknown) => void) => unknown;
        off?: (event: string, fn: (key: unknown) => void) => unknown;
    } | null;
    readonly scene?: { scenes?: readonly SceneLike[] } | null;
    /** The WebGL renderer has `renderNodes`; the Canvas one does not. */
    readonly renderer?: unknown;
}

/** The slice of the WebGL renderer the draw guard reads. */
interface RenderNodesHolder {
    renderNodes?: { getNode?: (name: string) => unknown } | null;
}

/** What the draw guard can say about the object it caught. */
function drawnOrphan(object: ObjectLike & { scene?: SceneLike | null }): OrphanedObject {
    const settings = object.scene?.sys?.settings;
    const key = object.texture?.key;
    return {
        scene: settings?.key ?? 'unknown',
        live: settings?.status === SCENE_RUNNING,
        type: object.type ?? 'unknown',
        ...(typeof key === 'string' && key !== BLANK_TEXTURE ? { texture: key } : {}),
        caught: 'draw',
    };
}

/**
 * Wrap the WebGL renderer's quad submitter (`SubmitterQuad.run`, the one
 * node every Image, Sprite, Text, BitmapText, Blitter and particle emitter
 * submits through) so an object whose frame is dead is repaired onto the
 * blank texture and skipped for that frame. The WHOLE submit is skipped,
 * not just the texturer: the transformer and the batch read the frame too.
 * `onCaught` hears each object once. Returns the release, which puts the
 * original method back. A no-op on the Canvas renderer (no `renderNodes`).
 *
 * Objects hold the manager's one node instance as their default Submitter,
 * so patching the instance reaches all of them; Phaser's subclasses
 * (`SubmitterTile`, `SubmitterTileSprite`, …) are separate instances with
 * their own texturers and are left alone.
 */
export function installWebglDrawGuard(
    game: OrphanGuardGame,
    onCaught?: (orphan: OrphanedObject) => void,
): () => void {
    let node: SubmitterLike | null = null;
    try {
        const found = (game.renderer as RenderNodesHolder | null | undefined)?.renderNodes?.getNode?.(QUAD_SUBMITTER);
        if (found && typeof found === 'object') node = found as SubmitterLike;
    } catch {
        node = null;
    }
    const submitter = node;
    const original = submitter?.run;
    if (!submitter || typeof original !== 'function') return () => undefined;
    const ownRun = Object.prototype.hasOwnProperty.call(submitter, 'run');
    const reported = new WeakSet<object>();
    const wrapped: SubmitRun = function (this: unknown, context, gameObject, parent, element, texturer, transformer, tinter, normalMap, normalRotation) {
        const object = gameObject as (ObjectLike & { scene?: SceneLike | null }) | null | undefined;
        if (object && typeof object === 'object' && showsFrame(object) && frameIsGone(object.frame)) {
            repairOrphanedObject(object);
            if (onCaught && !reported.has(object)) {
                reported.add(object);
                // A report must never throw from inside Phaser's render.
                try { onCaught(drawnOrphan(object)); } catch { /* the skip below still stands */ }
            }
            return undefined;
        }
        return original.call(this, context, gameObject, parent, element, texturer, transformer, tinter, normalMap, normalRotation);
    };
    submitter.run = wrapped;
    return () => {
        if (submitter.run !== wrapped) return;
        if (ownRun) submitter.run = original;
        else delete submitter.run;
    };
}

/**
 * Listen for every texture removal in this game (Phaser emits it after the
 * texture's frames are destroyed), and repair what it leaves holding a dead
 * frame, synchronously, in the call that removed it; and, on WebGL, guard
 * the draw against a dead frame the removal never saw
 * (`installWebglDrawGuard`). `onOrphan` hears each object a removal found
 * in a RUNNING scene, and each object the draw guard caught (once, with
 * `caught: 'draw'`, whatever its scene's state: it was being drawn).
 * Returns the release.
 */
export function installOrphanedFrameGuard(
    game: OrphanGuardGame,
    onOrphan?: (orphan: OrphanedObject) => void,
): () => void {
    const textures = game.textures;
    const repair = (texture?: string): void => {
        let found: OrphanedObject[];
        try {
            found = repairOrphanedObjects(game.scene?.scenes ?? [], texture);
        } catch {
            return; // the guard never throws from inside Phaser's own removal
        }
        if (!onOrphan) return;
        for (const orphan of found) if (orphan.live) onOrphan(orphan);
    };
    const onTexture = (key: unknown): void => repair(typeof key === 'string' ? key : undefined);
    textures?.on?.(TEXTURE_REMOVED, onTexture);
    const releaseDraw = installWebglDrawGuard(game, onOrphan);
    return () => {
        textures?.off?.(TEXTURE_REMOVED, onTexture);
        releaseDraw();
    };
}
