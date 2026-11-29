import type Phaser from 'phaser';
import { ensureWeatherTexture, WeatherOverlayLayer, type WeatherTextureRefs } from '../../../dungeon/lib/weather/weather-overlay';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { BACKDROP_LOAD_TIMEOUT_MS } from '../../../story/scenes/story-backdrops';
import type { SheetWeatherSpec } from '../../../dungeon/config/weather-overlays.config';
import type { WeatherType } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { BACKDROP_UNDER_CAST_DEPTH, STORY_LIGHT_DEPTH, type HeldBlack } from '../../../story/scenes/story-staging';

/**
 * The gray blizzard on the summit of Vast Ice Mountain, drawn over the
 * summit's painting for A3-7e (owner playtest 2026-11-29: "snow animations
 * like some of our other regions … especially for the scenes where an Act
 * ends").
 *
 * Three layers, the dungeon's own weather where there is art for it:
 *
 * - **The overcast**: a gray sheet over the painting and under the cast
 *   (`BACKDROP_UNDER_CAST_DEPTH`), so the painting reads as a gray blizzard
 *   and the faces on it keep their color. The wind breathes in it: the gray
 *   swells and eases on a slow loop.
 * - **The snow and the wind**: the two skies a snowy dungeon floor wears,
 *   `snow` (`Snow.16`, the flakes falling and swaying) and `hail`
 *   (`Blizzard.1`, streaks driven down and to the left by the wind), each a
 *   `WeatherOverlayLayer` like the floor's, over the cast and under the
 *   held black's flares. Like a floor's sky they are sized to the screen
 *   and re-fitted to the camera's zoom, so they keep their size on screen
 *   over a painting that keeps its own.
 * - **A gust**: `gust()` whitens the whole frame for a moment (the held
 *   black's flare), for the beats the scene times one to.
 * - **The whiteout**: a slate overcast band down the sky, and banks of
 *   blown snow up both sides of the ground, over the painting and under the
 *   cast, swaying with the wind. The open snow between them, where the cast
 *   stands, stays clear. While the Observatory stands in for the summit
 *   (`SUMMIT_BACKDROP`) the banks are what hide its camp: the tents on the
 *   left, the hut on the right and a mound over the fire, and the overcast
 *   puts out its dawn sky
 *   (owner playtest 2026-11-29: "it doesnt seem like a snowfield or a
 *   mountain"). Painting px, `SUMMIT_BLIZZARD.drifts`.
 *
 * Under reduced motion the skies are still sheets (the floor's rule), the
 * overcast does not breathe and a gust does nothing. With no sky loader (a
 * spec, a context without one) or a sky that 404s, the overcast is the
 * whole blizzard. On plain black nothing is drawn.
 */

export const SUMMIT_BLIZZARD = {
    /** The overcast's gray, and how much of the painting it covers. */
    veilColor: 0x6f7888,
    veilAlpha: 0.36,
    /** The wind's breathing: the overcast swells by `breath` and back, `breathMs` each way. */
    breath: 0.1,
    breathMs: 2400,
    /** The dungeon's skies, flakes first. */
    skies: ['snow', 'hail'] as readonly WeatherType[],
    /** Over the cast and the gray drain's copy (`+10.7`), under the held black's flares (`+11`). */
    skyDepth: STORY_LIGHT_DEPTH + 10.8,
    /** A gust: a white flash over everything, up, held and out (ms). */
    gust: { color: 0xeef3f8, peak: 0.5, inMs: 260, holdMs: 220, outMs: 900 },
    /**
     * The whiteout, in painting px (`held.screenPoint`). Each bank is `bands`
     * nested sheets whose alphas stack to `peak` where they all overlap, so
     * its feathered edges fade out over `feather` px. `left` is covered from
     * the frame's edge to `edge - feather` and gone by `edge` (the
     * Observatory's tents); `right` starts at `edge` and is full by `edge +
     * feather` (its hut). Both run from `top` (feathered down over
     * `topFeather`) to the frame's foot. The marks (`SUMMIT_STAGING`, x 160
     * and 184) stand in the clear between.
     */
    drifts: {
        color: 0xe2e8ef,
        peak: 0.9,
        bands: 12,
        left: { edge: 146, feather: 40 },
        right: { edge: 202, feather: 34 },
        /**
         * A mound of blown snow over the camp's cooking fire, just right of
         * Tyranitar's mark (a summit has no fire), feathered on every side.
         * It stops short of the mark's x; Tyranitar is drawn over its edge.
         */
        mound: { x0: 186, x1: 222, y0: 118, y1: 158, feather: 8 },
        top: 82,
        topFeather: 22,
        /** The banks sway with the wind: this far (painting px) and back, ms each way. */
        swayPx: 3,
        swayMs: 2600,
    },
    /** The overcast band down the sky, feathered out by `bottom` (painting px), over the painting's dawn. */
    sky: { color: 0x5d6677, peak: 0.42, bands: 6, bottom: 104, feather: 56 },
} as const;

/** The painting the drifts are laid out on, painting px (the story set's size). */
const PAINTING = { w: 320, h: 180 } as const;

export interface SummitBlizzardDeps {
    scene: Phaser.Scene;
    held: HeldBlack;
    reducedMotion: boolean;
    /** Resolve a dungeon sky's art (the scene's sheet loader, `ensureWeatherTexture`); without it, the overcast only. */
    sky?: (spec: SheetWeatherSpec) => Promise<WeatherTextureRefs | null>;
    /** How long the overcast takes to come up. */
    inMs?: number;
}

export class SummitBlizzard {
    private readonly tick = (_time: number, delta: number) => {
        for (const layer of this.layers) layer.update(delta);
    };

    private constructor(
        private readonly deps: SummitBlizzardDeps,
        private readonly veil: Phaser.GameObjects.Rectangle,
        private readonly layers: readonly WeatherOverlayLayer[],
        private readonly whiteout: readonly Phaser.GameObjects.Rectangle[],
    ) {}

    /** Bring the blizzard up over `held`'s painting; null on plain black. */
    static over(deps: SummitBlizzardDeps): SummitBlizzard | null {
        const { scene, held, reducedMotion } = deps;
        if (!held.hasBackdrop) return null;
        const camera = scene.cameras.main;
        const B = SUMMIT_BLIZZARD;
        const veil = scene.add
            .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, B.veilColor)
            .setScrollFactor(0)
            .setDepth(BACKDROP_UNDER_CAST_DEPTH)
            .setAlpha(0);
        const sky = deps.sky;
        const layers = sky
            ? B.skies.map(weather => {
                  const layer = new WeatherOverlayLayer({ scene, reducedMotion, depth: B.skyDepth, ensureTexture: sky });
                  void layer.apply(weather);
                  return layer;
              })
            : [];
        const whiteout = whiteoutSheets(scene, held);
        const blizzard = new SummitBlizzard(deps, veil, layers, whiteout.map(sheet => sheet.rect));
        scene.events?.on?.('update', blizzard.tick);
        const inMs = reducedMotion ? 0 : deps.inMs ?? 600;
        for (const sheet of whiteout) blizzard.tween(sheet.rect, { alpha: sheet.alpha }, inMs, () => undefined);
        const banks = whiteout.filter(sheet => sheet.bank).map(sheet => sheet.rect);
        if (!reducedMotion && banks.length > 0) {
            const sway = (held.screenPoint({ x: B.drifts.swayPx, y: 0 })?.x ?? 0) - (held.screenPoint({ x: 0, y: 0 })?.x ?? 0);
            scene.tweens.add({ targets: banks, x: `+=${sway}`, duration: B.drifts.swayMs, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
        }
        blizzard.tween(veil, { alpha: B.veilAlpha }, inMs, () => {
            if (reducedMotion || !veil.active) return;
            scene.tweens.add({
                targets: veil,
                alpha: B.veilAlpha + B.breath,
                duration: B.breathMs,
                ease: 'Sine.easeInOut',
                yoyo: true,
                repeat: -1,
            });
        });
        return blizzard;
    }

    /** The dungeon skies that are up (read by the specs). */
    get skies(): readonly WeatherOverlayLayer[] {
        return this.layers;
    }

    /** The overcast (read by the specs). */
    get overcast(): Phaser.GameObjects.Rectangle {
        return this.veil;
    }

    /** The whiteout's sheets: the sky band's, then the snow banks' (read by the specs). */
    get drifts(): readonly Phaser.GameObjects.Rectangle[] {
        return this.whiteout;
    }

    /** A gust of wind: the frame whitens and clears. Nothing under reduced motion. */
    gust(): Promise<void> {
        if (this.deps.reducedMotion) return Promise.resolve();
        const { color, ...opts } = SUMMIT_BLIZZARD.gust;
        return this.deps.held.flare(color, opts);
    }

    /** Take the blizzard down with the painting's lift: the skies fade as a floor's do, the overcast over `ms`. */
    fadeOut(ms: number): Promise<void> {
        for (const layer of this.layers) void layer.apply(null);
        this.deps.scene.tweens.killTweensOf(this.veil);
        for (const sheet of this.whiteout) this.tween(sheet, { alpha: 0 }, ms, () => undefined);
        return new Promise(resolve => this.tween(this.veil, { alpha: 0 }, ms, resolve));
    }

    destroy(): void {
        this.deps.scene.events?.off?.('update', this.tick);
        for (const layer of this.layers) layer.destroy();
        this.deps.scene.tweens.killTweensOf(this.veil);
        this.veil.destroy();
        this.deps.scene.tweens.killTweensOf([...this.whiteout]);
        for (const sheet of this.whiteout) sheet.destroy();
    }

    private tween(target: object, props: Record<string, number>, ms: number, done: () => void): void {
        if (ms <= 0) {
            Object.assign(target, props);
            done();
            return;
        }
        this.deps.scene.tweens.add({ targets: target, ...props, duration: ms, onComplete: () => done() });
    }
}

/** A painting-px rectangle. */
interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

/**
 * The whiteout's sheets over `held`'s painting, at alpha 0 (the blizzard
 * fades each to its `alpha`): the sky band, then the two snow banks and the fire's mound. Each
 * soft-edged shape is `bands` nested sheets, the n-th shrunk by n steps of
 * its feather from the sides that fade, each at the alpha that stacks to the
 * shape's peak where all overlap. Under the cast, over the overcast.
 */
function whiteoutSheets(scene: Phaser.Scene, held: HeldBlack): { rect: Phaser.GameObjects.Rectangle; alpha: number; bank: boolean }[] {
    const { drifts: D, sky: K } = SUMMIT_BLIZZARD;
    const origin = held.screenPoint({ x: 0, y: 0 });
    const corner = held.screenPoint({ x: PAINTING.w, y: PAINTING.h });
    if (!origin || !corner) return [];
    const sx = (corner.x - origin.x) / PAINTING.w;
    const sy = (corner.y - origin.y) / PAINTING.h;
    const out: { rect: Phaser.GameObjects.Rectangle; alpha: number; bank: boolean }[] = [];
    /** One soft shape: `fade` names the edges that feather inward, by `feather` px over `bands` sheets. */
    const shape = (box: Box, fade: { left?: number; right?: number; top?: number; bottom?: number }, color: number, peak: number, bands: number, bank: boolean) => {
        const alpha = 1 - Math.pow(1 - peak, 1 / bands);
        for (let i = 0; i < bands; i++) {
            const step = i / bands;
            const b: Box = {
                x0: box.x0 + (fade.left ?? 0) * step,
                x1: box.x1 - (fade.right ?? 0) * step,
                y0: box.y0 + (fade.top ?? 0) * step,
                y1: box.y1 - (fade.bottom ?? 0) * step,
            };
            const x = origin.x + b.x0 * sx;
            const y = origin.y + b.y0 * sy;
            const w = (b.x1 - b.x0) * sx;
            const h = (b.y1 - b.y0) * sy;
            const rect = scene.add.rectangle(x + w / 2, y + h / 2, w, h, color).setScrollFactor(0).setDepth(BACKDROP_UNDER_CAST_DEPTH).setAlpha(0);
            out.push({ rect, alpha, bank });
        }
    };
    // The banks run past the frame's side and foot, so the sway never shows an edge.
    const margin = D.swayPx + 2;
    shape({ x0: 0, y0: 0, x1: PAINTING.w, y1: K.bottom }, { bottom: K.feather }, K.color, K.peak, K.bands, false);
    shape({ x0: -margin, y0: D.top, x1: D.left.edge, y1: PAINTING.h + margin }, { right: D.left.feather, top: D.topFeather }, D.color, D.peak, D.bands, true);
    shape({ x0: D.right.edge, y0: D.top, x1: PAINTING.w + margin, y1: PAINTING.h + margin }, { left: D.right.feather, top: D.topFeather }, D.color, D.peak, D.bands, true);
    const M = D.mound;
    const f = M.feather;
    shape({ x0: M.x0, y0: M.y0, x1: M.x1, y1: M.y1 }, { left: f, right: f, top: f, bottom: f }, D.color, D.peak, D.bands, true);
    return out;
}

/** What `weatherSkyTexture` needs of the sheet loader. */
type SkySheets = Pick<SheetLoaderService, 'isReady' | 'preloadManifests' | 'initFromCache' | 'ensureLoaded' | 'frameNames'>;

/**
 * A dungeon sky's art for weather over a painting, from a town scene: the
 * `bg/` manifest is read first when this visit has not read it (the square
 * reads it only for a biome's ambience; a floor, the Landing and the Guild
 * Grounds read every manifest), bounded like a painting's load, then the
 * floor's own `ensureWeatherTexture`. Null when the art is not there.
 */
export async function weatherSkyTexture(scene: Phaser.Scene, sheets: SkySheets, spec: SheetWeatherSpec): Promise<WeatherTextureRefs | null> {
    if (!sheets.isReady('bg')) {
        sheets.preloadManifests(scene, ['bg']);
        await bounded(
            new Promise<void>(resolve => {
                scene.load.once('complete', () => resolve());
                if (!scene.load.isLoading()) scene.load.start();
            }),
            BACKDROP_LOAD_TIMEOUT_MS,
        );
        sheets.initFromCache(scene, ['bg']);
        if (!sheets.isReady('bg')) return null;
    }
    return ensureWeatherTexture(scene, spec, { sheets });
}
