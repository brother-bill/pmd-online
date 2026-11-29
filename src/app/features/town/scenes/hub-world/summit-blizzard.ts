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
} as const;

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
        const blizzard = new SummitBlizzard(deps, veil, layers);
        scene.events?.on?.('update', blizzard.tick);
        const inMs = reducedMotion ? 0 : deps.inMs ?? 600;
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
        return new Promise(resolve => this.tween(this.veil, { alpha: 0 }, ms, resolve));
    }

    destroy(): void {
        this.deps.scene.events?.off?.('update', this.tick);
        for (const layer of this.layers) layer.destroy();
        this.deps.scene.tweens.killTweensOf(this.veil);
        this.veil.destroy();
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
