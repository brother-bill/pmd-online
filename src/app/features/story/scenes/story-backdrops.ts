import type Phaser from 'phaser';
import { STORY_LIGHT_DEPTH, overBlack, type BackdropPoint, type HeldBlack } from './story-staging';

/**
 * Painted backdrops for the story beats told in a place with no walkable map
 * (doc 68 §3.2, doc 70 §14.1, doc 71 §15 item 20): one 320×180 painting per
 * place, made with PixelLab on 2026-11-03/04 in the friend-area paintings'
 * style, published under `feature/story/` on 2026-11-18.
 *
 * `sky-of-wells` (gray clouds with upside-down wells hanging in them) left
 * the table on 2026-11-29: the summit (A3-7d, A3-7e) was the only place that
 * drew it, and read as "floating buildings" there (`summit-staging.ts`). The
 * CDN still serves it; it comes back with a row, an allowlist row and its
 * PNG if a beat ever fits it. The summit has its own painting since the
 * same day, `vast-ice-summit` (the owner's pick), on the CDN since
 * 2026-11-30.
 *
 * `hill-dusk` (the hill above town at dusk) left the table on 2026-12-14:
 * A4-6b and the Return's second half, the only beats that drew it, sit on
 * the square's own hill now, A1-6's set (`hill-set.ts`, doc 71 §15 item
 * 13). The CDN still serves it, as it does `sky-of-wells`.
 *
 * Every key here is in `docs/reference/story-backdrops/upload-allowlist.json`
 * with its sha256, and its native PNG beside it (`story-backdrops.spec.ts`
 * holds all three equal); `pnpm run audit:story-backdrops` checks the CDN
 * serves each one. A new painting needs all of them.
 *
 * A painting loads when its beat starts. One that fails or is slow (2.5 s)
 * leaves `overBlack`'s plain black, the one fallback: the lines still play.
 */
export const STORY_BACKDROPS = {
    /** A2-1a and the epilogue, while Saltlight's own map has no painting to stand on (R85): Lanturn's lighthouse over the hamlet at dusk. */
    'saltlight-dusk': 'feature/story/saltlight-dusk.png',
    /** A2-3d, the Clash: the Sealed Coast, storm against sun. */
    'sealed-coast-clash': 'feature/story/sealed-coast-clash.png',
    /** A3-1a, while Halfturn's own map has no painting to stand on (R85): the ferry village on the river that runs both ways. */
    halfturn: 'feature/story/halfturn.png',
    /** A3-2a: the summit at night and the door of dusk. */
    'door-of-dusk': 'feature/story/door-of-dusk.png',
    /** A3-3b, A3-4a: Team Rascal's stash behind the old mill. */
    hideout: 'feature/story/hideout.png',
    /** A3-7a and A3-7c, while the Observatory's own map has no painting to stand on (R85): Team Alakazam's camp in the snow. */
    observatory: 'feature/story/observatory.png',
    /** Giratina's world, the inverted graypatch (doc 70 item 11). */
    'inverted-world': 'feature/story/inverted-world.png',
    /** Act 4: Harrowfield, the harvest village (A4-1a, while Harrowfield's own map has no painting to stand on, R85). */
    harrowfield: 'feature/story/harrowfield.png',
    /** Act 4: Lastlight, the lamp at the end of the road (A4-2a and the masks, while Lastlight's own map has no painting to stand on, R85). */
    lastlight: 'feature/story/lastlight.png',
    /** Act 4 and the door of dusk's view: the Partner's town and its tower at dusk. */
    'partner-town-dusk': 'feature/story/partner-town-dusk.png',
    // Art pass 2 (2026-11-04), the beats pass 1 left on plain black:
    /** A4-7a Nib's name and A4-6a the credits ("The guild, some time later"). */
    'guild-hall': 'feature/story/guild-hall.png',
    /**
     * Whiscash's pond in the morning. Drawn for A3-4b's montage, which is
     * board jobs now (#6490); kept for player stories (their starter
     * template, and any saved pack that names it).
     */
    'pond-morning': 'feature/story/pond-morning.png',
    /** A2-1b Ho-Oh's `after`: Mt. Faraway's summit over the sea, where Lugia answers. */
    'faraway-sea': 'feature/story/faraway-sea.png',
    /**
     * A3-7d and A3-7e: the summit of Vast Ice Mountain, a snow ledge over a
     * sea of cloud (owner-picked, 2026-11-29, uploaded 2026-11-30;
     * `summit-staging.ts`).
     */
    'vast-ice-summit': 'feature/story/vast-ice-summit.png',
} as const;

export type StoryBackdrop = keyof typeof STORY_BACKDROPS;

/** The texture key a backdrop loads under. */
export function backdropTextureKey(name: StoryBackdrop): string {
    return `story-backdrop-${name}`;
}

/** How long a beat waits for its painting before it settles for black. */
export const BACKDROP_LOAD_TIMEOUT_MS = 2500;

/** A scene that can join a CDN path into a URL (`DistrictScene.assetUrl`). */
interface AssetUrlHost {
    assetUrl?(path: string): string;
}

/**
 * Load a backdrop onto `scene`, resolving true once its texture is in the
 * cache, false on a 404, a scene with no asset joiner, or the timeout.
 * Never rejects.
 */
export function loadStoryBackdrop(
    scene: Phaser.Scene,
    name: StoryBackdrop,
    timeoutMs = BACKDROP_LOAD_TIMEOUT_MS,
): Promise<boolean> {
    const key = backdropTextureKey(name);
    // A scene double in a spec has no joiner, and often no loader: black.
    const host = scene as unknown as AssetUrlHost;
    if (typeof host.assetUrl !== 'function' || !scene.load || !scene.textures) return Promise.resolve(false);
    if (scene.textures.exists(key)) return Promise.resolve(true);
    const url = host.assetUrl(STORY_BACKDROPS[name]);
    if (!url) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
        let done = false;
        const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            scene.load.off(`filecomplete-image-${key}`, onFile);
            scene.load.off('loaderror', onError);
            resolve(ok);
        };
        const onFile = () => finish(true);
        const onError = (file: { key?: string }) => {
            if (file?.key === key) finish(false);
        };
        scene.load.once(`filecomplete-image-${key}`, onFile);
        scene.load.on('loaderror', onError);
        scene.time?.delayedCall(timeoutMs, () => finish(scene.textures.exists(key)));
        scene.load.image(key, url);
        if (!scene.load.isLoading()) scene.load.start();
    });
}

/**
 * `overBlack` with a painting in it: the screen goes black, the place's
 * backdrop fades in over it, the dialog narrates. A painting that will not
 * load leaves plain black.
 *
 * Until 2026-11-30 a painting not on the CDN yet could name a stand-in to
 * draw instead (`STORY_BACKDROP_STAND_INS`): the summit drew the
 * Observatory while its own painting waited on the owner's upload. That was
 * the table's only row, and it went with the upload.
 */
export async function overBackdrop(scene: Phaser.Scene, name: StoryBackdrop, inMs = 600): Promise<HeldBlack> {
    const loaded = await loadStoryBackdrop(scene, name);
    return overBlack(scene, inMs, loaded ? { backdrop: backdropTextureKey(name) } : {});
}

/**
 * Props a beat lays over its painting (doc 71 §15 item 20: the masks, the
 * Stellar Lamp and the rest as things on screen, not only words): staged
 * object sheets, single-frame, loaded straight from `objects/<key>.png`.
 */
export const STORY_PROPS = {
    maskCornerstone: 'Mask_Cornerstone.None',
    maskWellspring: 'Mask_Wellspring.None',
    maskHearthflame: 'Mask_Hearthflame.None',
    stellarLamp: 'Stellar_Lamp.None',
    bellCracked: 'Bell_Cracked.None',
    doorDusk: 'Door_Dusk.None',
    lampPost: 'Lamp_Post_Lastlight.None',
    lanternLit: 'Lantern_Stone_Lit.None',
    carrotStone: 'Carrot_Stone.None',
    /**
     * Ho-Oh's fire's ring of stones (owner R15, `keeper-fire.ts`): one frame
     * with no flame in it, the drawn flames go over it until the animated
     * strip ships (`KEEPER_FIRE_ART`).
     */
    campfire: 'Campfire.Flip',
    // Art pass 2 (2026-11-04):
    /** Kirlia's board at Lastlight, the masks laid out before it (doc 71 A4-2a, the masks). */
    lastlightBoard: 'Board_Lastlight.None',
    /** Calyrex's harvest table (doc 71 §15 item 9). */
    harvestTable: 'Harvest_Table.None',
    /** Ogerpon's Hiding floor: a teal mask peeking out of a bush (doc 71 §15 item 7). */
    maskBush: 'Bush_Mask_Peek.None',
} as const;

export type StoryProp = keyof typeof STORY_PROPS;

export function storyPropTextureKey(prop: StoryProp): string {
    return `story-prop-${STORY_PROPS[prop]}`;
}

/**
 * Load one image onto `scene` under `key` (a strip of `frame`-sized frames
 * when `frame` is given); true once it is in the cache, false on an error,
 * no joiner or the timeout (the festival lanterns load theirs through it
 * too, `story-lantern-art.ts`).
 */
export function loadStoryImage(
    scene: Phaser.Scene,
    key: string,
    path: string,
    timeoutMs: number,
    frame?: { frameWidth: number; frameHeight: number },
): Promise<boolean> {
    const host = scene as unknown as AssetUrlHost;
    if (typeof host.assetUrl !== 'function' || !scene.load || !scene.textures) return Promise.resolve(false);
    if (scene.textures.exists(key)) return Promise.resolve(true);
    const url = host.assetUrl(path);
    if (!url) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
        let done = false;
        const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            scene.load.off(`filecomplete-${frame ? 'spritesheet' : 'image'}-${key}`, onFile);
            scene.load.off('loaderror', onError);
            resolve(ok);
        };
        const onFile = () => finish(true);
        const onError = (file: { key?: string }) => {
            if (file?.key === key) finish(false);
        };
        const kind = frame ? 'spritesheet' : 'image';
        scene.load.once(`filecomplete-${kind}-${key}`, onFile);
        scene.load.on('loaderror', onError);
        scene.time?.delayedCall(timeoutMs, () => finish(scene.textures.exists(key)));
        if (frame) scene.load.spritesheet(key, url, frame);
        else scene.load.image(key, url);
        if (!scene.load.isLoading()) scene.load.start();
    });
}

/**
 * Load a strip of frames from the CDN (`path`) under `key`, for a staged
 * object that animates (Ho-Oh's fire, `keeper-fire.ts`); never rejects.
 */
export function loadStorySheet(
    scene: Phaser.Scene,
    key: string,
    path: string,
    frame: { frameWidth: number; frameHeight: number },
    timeoutMs = BACKDROP_LOAD_TIMEOUT_MS,
): Promise<boolean> {
    return loadStoryImage(scene, key, path, timeoutMs, frame);
}

/** Load a story prop; never rejects. */
export function loadStoryProp(scene: Phaser.Scene, prop: StoryProp, timeoutMs = BACKDROP_LOAD_TIMEOUT_MS): Promise<boolean> {
    return loadStoryImage(scene, storyPropTextureKey(prop), `objects/${STORY_PROPS[prop]}.png`, timeoutMs);
}

/**
 * Lay a prop on the painting `held` shows, at `at` (painting pixels, the
 * prop's centre). Nothing happens on plain black or when the prop is not
 * on the CDN: the line that names it still says it. Resolves the image, or
 * null.
 */
export async function placeStoryProp(
    scene: Phaser.Scene,
    held: HeldBlack,
    prop: StoryProp,
    at: BackdropPoint,
    opts: { scale?: number; inMs?: number; angle?: number; depth?: number } = {},
): Promise<Phaser.GameObjects.Image | null> {
    if (!held.hasBackdrop || !(await loadStoryProp(scene, prop))) return null;
    const image = scene.add.image(0, 0, storyPropTextureKey(prop)).setAngle(opts.angle ?? 0);
    return (await held.place(image, at, opts)) ? image : null;
}

/** A stage actor's sprite as `placeStoryActor` pins it: anything with a sprite and a shadow. */
interface BackdropActor {
    sprite: Phaser.GameObjects.Sprite;
    shadow?: Phaser.GameObjects.Sprite;
    /** The actor's animation driver: pinned (`pinDepth`, when it has one), so a y-sorted scene stops re-depthing the sprite. */
    driver?: object;
}

/**
 * Pin a spawned actor's sprite over the painting (the Clash's three, Lugia
 * over the sea): its shadow goes (a painting has its own ground), its
 * animation keeps playing. The actor's owner still destroys it; `held`
 * fades it with the painting. False on plain black (a blank stage, `canStage`,
 * takes it) or a missing actor.
 */
export async function placeStoryActor(
    held: HeldBlack,
    actor: BackdropActor | null,
    at: BackdropPoint,
    opts: { scale?: number; inMs?: number; depth?: number } = {},
): Promise<boolean> {
    if (!actor || !(held.canStage ?? held.hasBackdrop) || !actor.sprite.active) return false;
    actor.shadow?.setVisible(false);
    // Off the y-sort a dungeon keeps, at the depth `place` gives it.
    const driver = actor.driver as { pinDepth?: (depth: number) => void } | undefined;
    driver?.pinDepth?.(STORY_LIGHT_DEPTH + 10.5 + (opts.depth ?? 0.1));
    return held.place(actor.sprite, at, opts);
}
