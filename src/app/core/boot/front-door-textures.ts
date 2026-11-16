import Phaser from 'phaser';
import { BALANCE } from '../../shared/config/balance.config';
import { Scenes } from '../../shared/enums/scenes';
import {
    BOOT_GLOW_KEY,
    BOOT_WORDMARK_INLINE_KEY,
    BOOT_WORDMARK_KEY,
    MENU_BACKGROUND_KEY,
    TITLE_SCREEN_POSTER_KEY,
} from '../../shared/config/title-registry';
import {
    districtTextureLedger,
    removeTexture,
    sceneIsLive,
    textureRows,
    texturesOnScreen,
} from '../../features/town/scenes/district/district-texture-budget';

/**
 * The front door's art leaves once the player is through it (2026-11-04,
 * from the #3298 texture audit, `docs/audit/2026-11-04-district-texture-budget.md`).
 *
 * The loading screen's glow and wordmarks, the title poster and the menu
 * painting were ~18.8 MB of the ~51 MB resident in the square, kept for the
 * whole session though nothing in the game draws them. They are not town-map
 * art, so the district budget never counts them; this drops them in two
 * groups, on the district budget's own rules and with its helpers
 * (`district-texture-budget.ts`):
 *
 *  - **Boot art** (`BOOT_ONLY_TEXTURES`) is drawn only by the preloader, which
 *    runs once a page load. It goes once any later scene has entered (the
 *    title, the menu or the game) and Boot and the preloader have shut down.
 *  - **Menu art** (`MENU_TEXTURES`) is drawn by the title screen and the main
 *    menu. It goes once a scene that is not part of the front door has
 *    entered, and the intro, the title and the menu have all shut down.
 *
 * As in the district sweep: it runs on scene ENTRY, never on shutdown (a
 * transition starts the next scene first); never while a scene that owns a
 * group is starting, running, paused or asleep; and never while any live
 * scene's display list draws the texture. While one of those holds, the
 * entering scene tries again each frame (`scheduleFrontDoorRelease`).
 * Releases are logged in the district ledger, so `__pmdTestApi.textureBudget()`
 * lists them with the scene that made them.
 *
 * Coming back reloads what is missing, the same picture: the title screen
 * fetches its poster in `onPreload`, and the main menu fetches the painting
 * this session picked (`frontDoorSource`), not a new random one. Boot art is
 * never needed again (the preloader does not run twice), and the preloader
 * would redraw it if it did.
 */

/** Drawn by the preloader alone. */
export const BOOT_ONLY_TEXTURES: readonly string[] = [BOOT_GLOW_KEY, BOOT_WORDMARK_KEY, BOOT_WORDMARK_INLINE_KEY];
/** Drawn by the title screen and the main menu. */
export const MENU_TEXTURES: readonly string[] = [TITLE_SCREEN_POSTER_KEY, MENU_BACKGROUND_KEY];

const BOOT_SCENES: readonly string[] = [Scenes.Boot, Scenes.Preloader];
const MENU_SCENES: readonly string[] = [Scenes.Intro, Scenes.Title, Scenes.MainMenu];

/** Every front-door key; for the readout. */
export const FRONT_DOOR_TEXTURES: readonly string[] = [...BOOT_ONLY_TEXTURES, ...MENU_TEXTURES];

export interface FrontDoorPlan {
    /** Keys to remove now. */
    release: string[];
    /** Keys still resident that a live owner or a live display still holds: try again later. */
    waiting: string[];
}

/**
 * Which front-door textures the scene `entering` may release. `present` is
 * what the registry holds; `live` answers whether a scene other than the
 * entering one still owns its art; `inUse` is every texture a live scene
 * draws.
 */
export function planFrontDoorRelease(
    entering: string,
    present: ReadonlySet<string>,
    live: (sceneKey: string) => boolean,
    inUse: ReadonlySet<string>,
): FrontDoorPlan {
    const plan: FrontDoorPlan = { release: [], waiting: [] };
    if (BOOT_SCENES.includes(entering)) return plan;
    const groups: [readonly string[], readonly string[]][] = [[BOOT_ONLY_TEXTURES, BOOT_SCENES]];
    if (!MENU_SCENES.includes(entering)) groups.push([MENU_TEXTURES, MENU_SCENES]);
    for (const [keys, owners] of groups) {
        const held = keys.filter(key => present.has(key));
        if (!held.length) continue;
        if (owners.some(owner => owner !== entering && live(owner))) {
            plan.waiting.push(...held);
            continue;
        }
        for (const key of held) (inUse.has(key) ? plan.waiting : plan.release).push(key);
    }
    return plan;
}

type SceneLike = NonNullable<Parameters<typeof sceneIsLive>[0]>;

interface ManagerLike {
    scenes?: readonly SceneLike[];
    keys?: Record<string, SceneLike | undefined>;
}

/** Plan against the live registry and remove what may go. Returns the plan. */
export function releaseFrontDoorTextures(scene: Phaser.Scene): FrontDoorPlan {
    const empty: FrontDoorPlan = { release: [], waiting: [] };
    const textures = scene.textures as Phaser.Textures.TextureManager | undefined;
    if (!(textures as unknown as { list?: unknown } | undefined)?.list) return empty;
    const rows = textureRows(textures!);
    const present = new Set(rows.map(row => row.key));
    if (!FRONT_DOOR_TEXTURES.some(key => present.has(key))) return empty;
    const manager = (scene.scene.manager ?? {}) as unknown as ManagerLike;
    const entering = scene.scene.key;
    const live = (sceneKey: string): boolean => sceneKey !== entering && sceneIsLive(manager.keys?.[sceneKey]);
    const plan = planFrontDoorRelease(entering, present, live, texturesOnScreen(manager.scenes ?? []));
    const bytesOf = new Map(rows.map(row => [row.key, row.bytes]));
    const ledger = districtTextureLedger(textures!);
    for (const key of plan.release) {
        removeTexture(scene, key);
        ledger.evicted({ key, bytes: bytesOf.get(key) ?? 0, by: entering });
    }
    return plan;
}

/**
 * Release now, and while something still holds the art, again after each of
 * the entering scene's frames, for at most `frames` frames, and only while
 * `current()` (this visit is still the scene's live one).
 */
export function scheduleFrontDoorRelease(
    scene: Phaser.Scene,
    current: () => boolean,
    opts: { frames?: number; log?: (line: string) => void } = {},
): void {
    let frames = opts.frames ?? BALANCE.frontDoorTextures.retryFrames;
    const attempt = (): void => {
        if (!current()) return;
        let plan: FrontDoorPlan;
        try {
            plan = releaseFrontDoorTextures(scene);
        } catch (error) {
            // A release that fails keeps everything: memory, never a blank menu.
            console.warn('[FrontDoor] release skipped', error);
            return;
        }
        if (plan.release.length) opts.log?.(`[FrontDoor] ${scene.scene.key}: released ${plan.release.join(', ')}`);
        if (plan.waiting.length && frames-- > 0) scene.events.once(Phaser.Scenes.Events.POST_UPDATE, attempt);
    };
    attempt();
}

const sources = new WeakMap<object, Map<string, string>>();

/** The asset path a front-door texture was loaded from, kept per registry so a reload is the same picture. */
export function rememberFrontDoorSource(textures: object, key: string, path: string): void {
    let map = sources.get(textures);
    if (!map) {
        map = new Map();
        sources.set(textures, map);
    }
    map.set(key, path);
}

export function frontDoorSource(textures: object, key: string): string | undefined {
    return sources.get(textures)?.get(key);
}

/** Bytes (RGBA estimate) of front-door art still resident; for the readout. */
export function frontDoorResidentBytes(textures: Phaser.Textures.TextureManager): number {
    return textureRows(textures).filter(row => FRONT_DOOR_TEXTURES.includes(row.key)).reduce((sum, row) => sum + row.bytes, 0);
}
