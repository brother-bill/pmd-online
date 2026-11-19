import type { WalkShadeFrame } from '../services/walk-frame';
import { clamp, clamp01 } from '../../../shared/lib/util/clamp';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The camera as `cameraShade` reads it: its fade and its flash. Phaser's
 * typings keep an effect's colour and alpha to themselves (they are public
 * fields at run time, `Fade.js` and `Flash.js`: `isRunning`, `isComplete`,
 * `alpha`, `red`, `green`, `blue`), so each is read field by field.
 */
export interface CameraShadeSource {
    readonly fadeEffect?: unknown;
    readonly flashEffect?: unknown;
}

/** How much of the picture an effect covers now, 0 to 1: 0 while it draws nothing. */
function coverOf(effect: unknown, holds: boolean): number {
    if (!isRecord(effect)) return 0;
    if (!(effect['isRunning'] === true || (holds && effect['isComplete'] === true))) return 0;
    const alpha = effect['alpha'];
    return typeof alpha === 'number' && Number.isFinite(alpha) ? clamp01(alpha) : 0;
}

/** One colour channel of an effect, 0 to 255. */
function channel(effect: unknown, key: 'red' | 'green' | 'blue'): number {
    const value = isRecord(effect) ? effect[key] : undefined;
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, 0, 255)) : 0;
}

/**
 * What the scene's main camera lays over its picture this frame, for a 3D
 * view drawing that scene (gap 7 of the 2026-11-18 parity audit): sleep's
 * fade to black (`PlotScene.sleepHere`), a door's fade, a story's fade to
 * white or its flash. Phaser draws these as a camera post-effect, which the
 * 3D views never see, because the scene steps headless behind them; the
 * effects still advance on the scene's clock, so the frame reads them here
 * and each view lays the same colour over its canvas.
 *
 * A finished fade-out holds its colour until a fade-in (Phaser's own rule),
 * a flash only while it runs, and the stronger of the two wins. Null while
 * neither covers anything, which is nearly every frame: nothing allocated.
 */
export function cameraShade(camera: CameraShadeSource | null | undefined): WalkShadeFrame | null {
    if (!camera) return null;
    const fade = coverOf(camera.fadeEffect, true);
    const flash = coverOf(camera.flashEffect, false);
    if (fade <= 0 && flash <= 0) return null;
    const effect = fade >= flash ? camera.fadeEffect : camera.flashEffect;
    return {
        alpha: Math.max(fade, flash),
        color: `rgb(${channel(effect, 'red')}, ${channel(effect, 'green')}, ${channel(effect, 'blue')})`,
    };
}
