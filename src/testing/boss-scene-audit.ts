/**
 * The boss-floor framing audit (owner playtest 2026-10-07): stage every boss
 * floor's scene on a set of screens and ask whether the player can see the
 * boss while it talks.
 *
 * What is REAL here, read from the code the game runs:
 *
 * - the arena and the cast's tiles — `buildBossArena(boss.count)` and the
 *   staging helpers the scene itself calls (`boss-cutscene-staging.ts`);
 * - every boss's sprite frame — its Idle frame from the CDN, frozen in
 *   `fixtures/sprite-frame-sizes.json` (`pnpm run emit:sprite-frames`);
 * - the camera's answer — `frameCast` / `frameSpeaker` with the shipped
 *   `BALANCE.bossSceneCamera` and `dungeonZoom.base`, held on the arena's
 *   tiles as the scene holds it (`frameCast`'s floor, `keepOnFloor`, and the
 *   speaker pan's `floorFillZoom`);
 * - the story box's place on the page — `estimateStoryBoxCovers`, from the
 *   dialog's own authored numbers and `computeUiScaleVars`; on a phone
 *   (`isPhoneLayout`, the arithmetic twin of `UI_PHONE_LAYOUT_QUERY`) the
 *   compact box, and no HUD corners at all, since a phone folds them for
 *   the scene (`PhoneLayoutService.hudFolded`);
 * - the co-op settle — every party member on its combat slot
 *   (`arenaSlotsAround`, the formation `settleBossFormation` warps the hero
 *   onto), framed by `frameSettled` for the hero on EACH slot in turn;
 * - the canvas's box on each screen — the rules in phaser-game.component
 *   (`gameWidthForViewport`, the touch portrait/landscape containers, FIT).
 *
 * What is MODELLED, because measuring it needs a browser: the story box's
 * height (a two-line box — `BALANCE.bossSceneCamera.storyBoxDesignPx`, or a
 * phone's one-line `compactStoryBoxDesignPx`; the live scene re-measures the
 * real one) and the HUD's two top corners
 * (`HUD_TOP_LEFT_DESIGN` / `HUD_TOP_RIGHT_DESIGN` below, design px; the
 * live scene measures the real elements). A party member's frame is the
 * roster's median Idle frame.
 */

import { GAME_HEIGHT, gameWidthForViewport } from '../app/core/components/phaser-game/game-aspect';
import { BALANCE } from '../app/shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../app/shared/config/dungeon-registry';
import { tileToWorld } from '../app/shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../app/shared/lib/floor-generator/tile-config';
import { computeUiScaleVars, isPhoneLayout } from '../app/shared/config/ui-scale.config';
import { arenaFloorRect, arenaSlotsAround, buildBossArena } from '../app/features/dungeon/lib/boss/boss-arena-builder';
import {
    bossCutsceneCenter,
    bossCutsceneFlanks,
    bossCutsceneTile,
} from '../app/features/dungeon/lib/boss/boss-cutscene-staging';
import type {
    CameraFraming,
    CanvasBox,
    Cover,
    FramingTuning,
    FramingView,
    Rect,
    SettledShot,
} from '../app/features/dungeon/lib/cutscene/cutscene-framing';
import {
    cssToViewRect,
    floorFillZoom,
    frameCast,
    frameSettled,
    frameSpeaker,
    keepOnFloor,
    legibleMinZoom,
    rectAround,
    rectInClearView,
} from '../app/features/dungeon/lib/cutscene/cutscene-framing';
import type { CssRect } from '../app/features/dungeon/lib/cutscene/scene-covers';
import { estimateStoryBoxCovers } from '../app/features/dungeon/lib/cutscene/scene-covers';
import type { FrameSize, SpriteFrameSizes } from './sprite-frames';

/** A screen the audit stages every floor on. */
export interface AuditScreen {
    name: string;
    width: number;
    height: number;
    /** A touch device: the game's aspect is the screen's long side over its short (game-aspect.ts). */
    touch: boolean;
}

/**
 * The screens: the smallest supported viewport both ways up (320x480 is
 * `ui-scale.config.spec.ts`'s "smallest supported"), a common phone both
 * ways up, the smallest desktop window that spec checks, and the design size.
 */
export const AUDIT_SCREENS: readonly AuditScreen[] = [
    { name: '320x480 phone portrait (smallest supported)', width: 320, height: 480, touch: true },
    { name: '480x320 phone landscape (smallest supported, turned)', width: 480, height: 320, touch: true },
    { name: '390x844 phone portrait', width: 390, height: 844, touch: true },
    { name: '844x390 phone landscape', width: 844, height: 390, touch: true },
    { name: '960x540 desktop window', width: 960, height: 540, touch: false },
    { name: '1920x1080 desktop', width: 1920, height: 1080, touch: false },
];

/** Party sizes staged: alone, a full first flank row, a full party. */
export const AUDIT_PARTY_SIZES: readonly number[] = [1, 5, BALANCE.partyMaxPlayers];

/**
 * The HUD's top-left block (the leader region with the map slot under it,
 * dungeon-hud-overlay's layout B) and the right rail (260 design px wide),
 * design px. Approximations — see the header. The left block is the status
 * card stacked over a ~336x192 map; when the leader becomes B's wide strip,
 * this is the number to revisit.
 */
const HUD_TOP_LEFT_DESIGN = { x: 16, y: 16, width: 360, height: 340 };
const HUD_TOP_RIGHT_DESIGN = { right: 16, y: 16, width: 260, height: 240 };

/** The game's size and the canvas's on-page box on `screen`. */
export function stageScreen(screen: AuditScreen): { gameWidth: number; canvas: CanvasBox } {
    const { width: vw, height: vh } = screen;
    const gameWidth = gameWidthForViewport(vw, vh, screen.touch);
    if (screen.touch && vh > vw) {
        // Portrait: the canvas is pinned to the top at full width.
        return { gameWidth, canvas: { left: 0, top: 0, width: vw, height: (vw * GAME_HEIGHT) / gameWidth } };
    }
    return { gameWidth, canvas: fit(vw, vh, gameWidth) };
}

/** Phaser FIT, centred in a `vw` x `vh` box. */
function fit(vw: number, vh: number, gameWidth: number): CanvasBox {
    const scale = Math.min(vw / gameWidth, vh / GAME_HEIGHT);
    const width = gameWidth * scale;
    const height = GAME_HEIGHT * scale;
    return { left: (vw - width) / 2, top: (vh - height) / 2, width, height };
}

/** The HUD corners as CSS rects over `canvas` (design space: `--ui-scale`). */
function hudCovers(canvas: CanvasBox, uiScale: number): CssRect[] {
    const boxWidth = canvas.width / uiScale;
    const left: CssRect = {
        left: canvas.left + HUD_TOP_LEFT_DESIGN.x * uiScale,
        top: canvas.top + HUD_TOP_LEFT_DESIGN.y * uiScale,
        width: HUD_TOP_LEFT_DESIGN.width * uiScale,
        height: HUD_TOP_LEFT_DESIGN.height * uiScale,
    };
    const right: CssRect = {
        left: canvas.left + (boxWidth - HUD_TOP_RIGHT_DESIGN.right - HUD_TOP_RIGHT_DESIGN.width) * uiScale,
        top: canvas.top + HUD_TOP_RIGHT_DESIGN.y * uiScale,
        width: HUD_TOP_RIGHT_DESIGN.width * uiScale,
        height: HUD_TOP_RIGHT_DESIGN.height * uiScale,
    };
    return [left, right];
}

/**
 * The camera's view on `screen`, with the HUD and the story box over it — on
 * a phone, the compact box and no HUD (both `PhoneLayoutService`'s doing).
 */
export function auditView(screen: AuditScreen): FramingView & { cssPerViewPx: number } {
    const { gameWidth, canvas } = stageScreen(screen);
    const phone = isPhoneLayout(screen.width, screen.height);
    const vars = computeUiScaleVars(canvas.width, canvas.height);
    const magnification = Number(vars['--ui-magnification']);
    const uiScale = Number(vars['--ui-scale']);
    const view = (rects: CssRect[], edge: Cover['edge']): Cover[] =>
        rects.flatMap(r => {
            const at = cssToViewRect(r, canvas, gameWidth, GAME_HEIGHT);
            return at ? [{ ...at, edge }] : [];
        });
    const covers = [
        ...(phone ? [] : view(hudCovers(canvas, uiScale), 'top')),
        ...view(estimateStoryBoxCovers(screen.width, screen.height, magnification, { compact: phone }), 'bottom'),
    ];
    return { width: gameWidth, height: GAME_HEIGHT, covers, cssPerViewPx: canvas.height / GAME_HEIGHT };
}

/** The roster's median Idle frame (by area) — a party member's body. */
export function medianIdleFrame(sizes: SpriteFrameSizes): FrameSize {
    const frames = Object.values(sizes.sprites)
        .map(s => s.idle)
        .sort((a, b) => a[0] * a[1] - b[0] * b[1]);
    return frames[Math.floor(frames.length / 2)];
}

/** One floor on one screen with one party size. */
export interface FloorFraming {
    /** The zoom the cast is framed at, or null when it pans to each speaker. */
    zoom: number | null;
    /** The boss is on screen and clear of every cover while it speaks. */
    bossVisible: boolean;
    /**
     * The white clears on the settled formation: the least the camera could
     * hold over every slot the hero may be warped to (`cast` beats `pair`
     * beats `hero`; the lowest zoom among those), `"pair 4"`.
     */
    settled: string;
    /** Formation slots (party rank) where the hero would land off-frame or under a cover. */
    heroHiddenSlots: number[];
}

const SHOT_ORDER: readonly SettledShot[] = ['cast', 'pair', 'hero'];

/** Stage `bossDexNo`'s scene and frame it the way `BossSceneCamera` does. */
export function frameFloor(
    bossCount: number,
    bossFrame: FrameSize,
    partyFrame: FrameSize,
    partySize: number,
    view: FramingView,
    cssPerViewPx: number,
): FloorFraming {
    const arena = buildBossArena(bossCount);
    const center = bossCutsceneCenter(arena);
    const bossTile = bossCutsceneTile(arena);
    const tiles = [center, ...bossCutsceneFlanks(center, partySize - 1)];
    const body = (t: { x: number; y: number }, frame: FrameSize): Rect =>
        rectAround(tileToWorld(t.x), tileToWorld(t.y), frame[0], frame[1]);
    const boss = body(bossTile, bossFrame);
    const cast = [boss, ...tiles.map(t => body(t, partyFrame))];
    const tuning = BALANCE.bossSceneCamera;
    const framing: FramingTuning = {
        baseZoom: BALANCE.dungeonZoom.base,
        minZoom: legibleMinZoom(tuning.minZoom, tuning.minTileCssPx, DungeonConfig.TILE.TILE_SIZE, cssPerViewPx),
        zoomStep: tuning.zoomStep,
        marginPx: tuning.marginPx,
    };
    // The map the camera keeps every framing on (`BossSceneCameraHost.floor`):
    // the arena's tiles. A painted arena's painting is the live scene's.
    const floor = arenaFloorRect(arena)!;
    const fallbackZoom = (ladderFloor: number) =>
        Math.max(ladderFloor, floorFillZoom(floor, view, framing.baseZoom, framing.zoomStep));
    const onFloor = (f: CameraFraming, keep: Rect[]) => keepOnFloor(f, keep, floor, view);
    const whole = frameCast(cast, view, framing, floor);
    if (!whole) throw new Error('an empty cast');
    // The pan fallback: what the screen shows while the BOSS speaks.
    const shown: CameraFraming = onFloor(
        whole.fits ? whole : frameSpeaker(boss, view, fallbackZoom(whole.zoom), tuning.marginPx),
        [...cast, boss],
    );

    // The settle: everyone on a combat slot, and the hero on each in turn
    // (which slot is ours depends on the party's sorted ids).
    const slots = arenaSlotsAround(arena, center).slice(0, partySize);
    const formation = slots.map(t => body(t, partyFrame));
    const rankOf = (shot: SettledShot) => SHOT_ORDER.indexOf(shot);
    let worst: { shot: SettledShot; zoom: number } | null = null;
    const heroHiddenSlots: number[] = [];
    for (const [rank, hero] of formation.entries()) {
        const framed = frameSettled(formation, boss, hero, view, framing, floor);
        const settled = framed && {
            ...onFloor(
                framed.shot === 'hero' ? frameSpeaker(hero, view, fallbackZoom(framed.zoom), tuning.marginPx) : framed,
                [...formation, boss, hero],
            ),
            shot: framed.shot,
        };
        if (!settled || !rectInClearView(hero, settled, view)) heroHiddenSlots.push(rank);
        if (!settled) continue;
        const worse =
            !worst ||
            rankOf(settled.shot) > rankOf(worst.shot) ||
            (settled.shot === worst.shot && settled.zoom < worst.zoom);
        if (worse) worst = { shot: settled.shot, zoom: settled.zoom };
    }
    return {
        zoom: whole.fits ? whole.zoom : null,
        bossVisible: rectInClearView(boss, shown, view),
        settled: worst ? `${worst.shot} ${worst.zoom}` : 'none',
        heroHiddenSlots,
    };
}

/** A floor's row in the committed report. */
export interface FloorReport {
    dungeon: string;
    boss: string;
    /**
     * Per screen name, one cell per party size: `"x1 4 · x5 3.5 · x8 pans"` —
     * the zoom the whole cast is framed at, or `pans` where it cannot fit at
     * the legibility floor and the camera goes to each speaker instead.
     */
    screens: Record<string, string>;
    /**
     * Per screen name, what the white clears on once the party stands on its
     * combat slots (`frameSettled`), one cell per party size:
     * `"x1 cast 4 · x5 cast 3.5 · x8 pair 4"`.
     */
    settled: Record<string, string>;
}

export interface BossSceneReport {
    /** Every floor staged, in registry order. */
    checked: FloorReport[];
    /** Floors with no frame data (no CDN sprite) — not staged. */
    unchecked: string[];
    /** `dungeon @ screen x party` where the boss is NOT visible while speaking. */
    bossHidden: string[];
    /** `dungeon @ screen x party slot k` where the settled hero would land out of shot. */
    heroHidden: string[];
}

/** `dungeon @ screen x party` wherever the cast does not fit and the camera pans. */
export function pansIn(report: BossSceneReport): string[] {
    return report.checked.flatMap(row =>
        Object.entries(row.screens).flatMap(([screen, cells]) =>
            cells
                .split(' · ')
                .filter(cell => cell.endsWith(' pans'))
                .map(cell => `${row.dungeon} @ ${screen} x ${cell.slice(1, -' pans'.length)}`),
        ),
    );
}

/** Stage every boss floor in the registry on every audit screen. */
export function auditBossScenes(sizes: SpriteFrameSizes): BossSceneReport {
    const partyFrame = medianIdleFrame(sizes);
    const views = AUDIT_SCREENS.map(screen => ({ screen, view: auditView(screen) }));
    const report: BossSceneReport = { checked: [], unchecked: [], bossHidden: [], heroHidden: [] };
    for (const def of DUNGEON_REGISTRY) {
        const frames = sizes.sprites[String(def.boss.dexNo).padStart(4, '0')];
        if (!frames) {
            report.unchecked.push(`${def.id} (${def.boss.species})`);
            continue;
        }
        const row: FloorReport = { dungeon: def.id, boss: def.boss.species, screens: {}, settled: {} };
        for (const { screen, view } of views) {
            const cells: string[] = [];
            const settled: string[] = [];
            for (const size of AUDIT_PARTY_SIZES) {
                const result = frameFloor(def.boss.count ?? 1, frames.idle, partyFrame, size, view, view.cssPerViewPx);
                cells.push(`x${size} ${result.zoom === null ? 'pans' : result.zoom}`);
                settled.push(`x${size} ${result.settled}`);
                if (!result.bossVisible) report.bossHidden.push(`${def.id} @ ${screen.name} x ${size}`);
                for (const rank of result.heroHiddenSlots) {
                    report.heroHidden.push(`${def.id} @ ${screen.name} x ${size} slot ${rank}`);
                }
            }
            row.screens[screen.name] = cells.join(' · ');
            row.settled[screen.name] = settled.join(' · ');
        }
        report.checked.push(row);
    }
    return report;
}
