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
 * An object Phaser has already destroyed is not one of them, and the sweep
 * skips it. `GameObject.destroy` takes a body off the display list at once,
 * but its update list only queues the removal (`ProcessQueue.remove`), so
 * until the scene's next step `getActive()` still returns the dead body. A
 * body destroyed and its art freed in the same call (a leader swapping
 * species, `HubWorldPlayer.switchPokemon`; the Colosseum re-seating its
 * stands, which destroys each `SpriteGPULayer` and then repacks
 * `colosseum-crowd-pack`) was reported as a live orphan (Sentry
 * PMD-ONLINE-BF, -BK, 2026-12-08). Nothing steps or draws a destroyed body
 * (its `active` is false, its `scene` gone), and `setTexture` on one throws,
 * so there is nothing to repair either. Phaser sets `scene` to undefined as
 * the last step of `destroy`, which is how the sweep tells one.
 *
 * The removal event alone did not hold the floor. PMD-ONLINE-M went on in
 * Chrome's words ("Cannot read properties of null (reading 'resolution') at
 * initialize.run", 171 events, 2026-12-07 to -08, #6007): `initialize.run`
 * is the WebGL `TexturerImage.run`, whose first read is
 * `frame.source.resolution`. Two paths destroy frames without the event:
 * `Texture.destroy()` called on its own (a `RenderTexture` or
 * `DynamicTexture` going, a baked canvas freed) only takes its key off the
 * manager (`removeKey`), and `Texture.remove(frame)` drops one frame. A dead
 * frame set on an object AFTER a removal (a driver holding a cached
 * `Frame`), or an object on neither list (drawn into a dynamic texture,
 * stamped), is never found by a sweep either. So the guard also listens to
 * `removeKey`, and on WebGL repairs at the draw itself, in two places: the
 * quad submitter (`installWebglDrawGuard`) repairs an object about to be
 * drawn from a dead frame and skips it for that frame, and the game's one
 * `TexturerImage` node (`guardTexturerNode`) checks each frame before it
 * reads it, for the submitters that are not the quad one. Both nodes exist
 * only once the renderer has booted (just before the game's `ready`). The
 * Canvas renderer has its own draw-time skip (`canvas-tint.ts`).
 */

/** Phaser's blank texture (`TextureManager.boot`), what a repaired object shows. */
export const BLANK_TEXTURE = '__DEFAULT';

/** `Phaser.Textures.Events.REMOVE`, by value (this file imports nothing from Phaser). */
const TEXTURE_REMOVED = 'removetexture';

/** `Phaser.Scenes.RUNNING`: a scene the player is looking at. */
const SCENE_RUNNING = 5;

/** `Phaser.Core.Events.READY`: the renderer has booted (its render nodes exist). */
const GAME_READY = 'ready';

/** The WebGL render node that resolves an Image's or Sprite's frame (`DefaultImageNodes`, `DefaultStampNodes`). */
export const IMAGE_TEXTURER_NODE = 'TexturerImage';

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

/** The slice of a game object's scene that says which one it is. */
interface ObjectSceneLike {
    scene?: { sys?: { settings?: { key?: string; status?: number } } } | null;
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

/**
 * Has Phaser destroyed this object? `GameObject.destroy` ends by setting
 * `scene` to undefined; a live one always has its scene. An object with no
 * `scene` field at all (a double) is taken as live.
 */
function isDestroyedObject(object: object): boolean {
    return 'scene' in object && (object as { scene?: unknown }).scene == null;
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
 * stepped but not drawn). An object already destroyed is skipped (see the
 * file's header). Returns what was repaired.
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
            // A body destroyed this step, still in the update list's queue.
            if (isDestroyedObject(node)) return;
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

/** The texture key an object still names after its frames died (`Texture.destroy` keeps `key`). */
function textureKeyOf(object: ObjectLike): string | undefined {
    try {
        const key = object.texture?.key;
        return typeof key === 'string' && key ? key : undefined;
    } catch {
        return undefined;
    }
}

/** What one object, repaired outside any sweep, is reported as. */
function orphanOf(object: ObjectLike & ObjectSceneLike, texture: string | undefined): OrphanedObject {
    let scene = '';
    let live = false;
    try {
        const settings = object.scene?.sys?.settings;
        scene = settings?.key ?? '';
        live = settings?.status === SCENE_RUNNING;
    } catch { /* a scene torn down under it: nameless */ }
    return { scene, live, type: object.type ?? 'unknown', ...(texture ? { texture } : {}) };
}

/** The slice of a WebGL render node this wraps (`RenderNode#run`). */
interface RenderNodeLike {
    run?: (drawingContext: unknown, gameObject: unknown, ...rest: unknown[]) => unknown;
}

/**
 * Wrap a texturer node's `run` so an object holding a dead frame is
 * repaired before the node reads `frame.source.resolution`. One that cannot
 * be re-textured is drawn from `blankFrame` this once rather than throw.
 * `onRepair` hears each object fixed here, with the texture it had lost.
 * Returns the release.
 */
export function guardTexturerNode(
    node: RenderNodeLike,
    onRepair: (orphan: OrphanedObject) => void,
    blankFrame?: () => unknown,
): () => void {
    const original = node.run;
    if (typeof original !== 'function') return () => undefined;
    const wrapped: NonNullable<RenderNodeLike['run']> = function (this: unknown, drawingContext, gameObject, ...rest) {
        const object = gameObject as (ObjectLike & ObjectSceneLike) | null | undefined;
        if (object && typeof object === 'object' && 'frame' in object && frameIsGone(object.frame)) {
            // Read before the repair: `setTexture` replaces the texture it names.
            const orphan = orphanOf(object, textureKeyOf(object));
            repairOrphanedObject(object);
            if (frameIsGone(object.frame)) {
                try {
                    const blank = blankFrame?.();
                    if (blank) object.frame = blank as FrameLike;
                } catch { /* nothing to draw it from: the node throws as it always did */ }
            }
            try { onRepair(orphan); } catch { /* a report never stops a draw */ }
        }
        return original.call(this, drawingContext, gameObject, ...rest);
    };
    node.run = wrapped;
    return () => {
        if (node.run === wrapped) node.run = original;
    };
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
        /** Called by `Texture.destroy` after its frames are destroyed, with or without `remove`. */
        removeKey?: (key: string) => unknown;
        getFrame?: (key: string) => unknown;
    } | null;
    readonly scene?: { scenes?: readonly SceneLike[] } | null;
    /** The WebGL renderer has `renderNodes` (`RendererWithNodes`); the Canvas one does not. */
    readonly renderer?: object | null;
    readonly events?: {
        once?: (event: string, fn: () => void) => unknown;
        off?: (event: string, fn: () => void) => unknown;
    } | null;
}

/** The slice of the WebGL renderer the draw guard reads. */
interface RendererWithNodes {
    renderNodes?: { getNode?: (name: string) => unknown } | null;
}

/** The renderer's node manager, when it is the WebGL one and has built it. */
function renderNodesOf(game: OrphanGuardGame): RendererWithNodes['renderNodes'] {
    const renderer = game.renderer as RendererWithNodes | null | undefined;
    return renderer?.renderNodes;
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
 * original method back. A no-op on the Canvas renderer (no `renderNodes`), and before the WebGL
 * renderer has booted (`installOrphanedFrameGuard` waits for `ready`).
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
        const found = renderNodesOf(game)?.getNode?.(QUAD_SUBMITTER);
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
 * Listen for every texture removal in this game, and repair what it leaves
 * holding a dead frame, synchronously, in the call that removed it: the
 * manager's `removetexture` event (Phaser emits it after the texture's
 * frames are destroyed) and its `removeKey`, which `Texture.destroy` calls
 * when a texture is destroyed without `remove`. Once the WebGL renderer is
 * up, the draw is guarded too, for whatever a sweep cannot reach: the quad
 * submitter (`installWebglDrawGuard`) and the `TexturerImage` node
 * (`guardTexturerNode`). `onOrphan` hears each object a sweep found in a
 * RUNNING scene, each object the quad guard caught (once, with
 * `caught: 'draw'`, whatever its scene's state: it was being drawn), and
 * each one the texturer repaired. Returns the release.
 */
export function installOrphanedFrameGuard(
    game: OrphanGuardGame,
    onOrphan?: (orphan: OrphanedObject) => void,
): () => void {
    const textures = game.textures;
    const report = (orphan: OrphanedObject): void => {
        try { onOrphan?.(orphan); } catch { /* a report never stops the game */ }
    };
    const repair = (texture?: string): void => {
        let found: OrphanedObject[];
        try {
            found = repairOrphanedObjects(game.scene?.scenes ?? [], texture);
        } catch {
            return; // the guard never throws from inside Phaser's own removal
        }
        for (const orphan of found) if (orphan.live) report(orphan);
    };

    // `remove` destroys the texture (whose `destroy` calls `removeKey`) and
    // then emits: the key swept in `removeKey` is not swept again by its event.
    const sweptByKey = new Set<string>();
    const onTexture = (key: unknown): void => {
        if (typeof key === 'string' && sweptByKey.delete(key)) return;
        repair(typeof key === 'string' ? key : undefined);
    };
    textures?.on?.(TEXTURE_REMOVED, onTexture);

    let restoreRemoveKey = (): void => undefined;
    const originalRemoveKey = textures?.removeKey;
    if (textures && typeof originalRemoveKey === 'function') {
        const wrappedRemoveKey = function (this: unknown, key: string): unknown {
            const result = originalRemoveKey.call(this, key);
            if (typeof key === 'string') {
                repair(key);
                sweptByKey.add(key);
                // An emit that never comes (a bare `Texture.destroy`) leaves no mark behind.
                queueMicrotask(() => sweptByKey.delete(key));
            }
            return result;
        };
        textures.removeKey = wrappedRemoveKey;
        restoreRemoveKey = () => {
            if (textures.removeKey === wrappedRemoveKey) textures.removeKey = originalRemoveKey;
        };
    }

    let releaseNode = (): void => undefined;
    let releaseDraw = (): void => undefined;
    const guardNode = (): void => {
        releaseDraw = installWebglDrawGuard(game, onOrphan);
        let node: unknown;
        try {
            node = renderNodesOf(game)?.getNode?.(IMAGE_TEXTURER_NODE);
        } catch {
            return; // a renderer without the node draws without the guard
        }
        if (!node || typeof node !== 'object') return;
        releaseNode = guardTexturerNode(node as RenderNodeLike, report, () => textures?.getFrame?.(BLANK_TEXTURE));
    };
    // The WebGL renderer builds its nodes when the textures are ready, just
    // before the game emits `ready`: right after `new Phaser.Game` they are
    // not there yet. The Canvas renderer never has them (it is swept only).
    if (renderNodesOf(game)) guardNode();
    else game.events?.once?.(GAME_READY, guardNode);

    return () => {
        textures?.off?.(TEXTURE_REMOVED, onTexture);
        restoreRemoveKey();
        game.events?.off?.(GAME_READY, guardNode);
        releaseNode();
        releaseDraw();
    };
}
