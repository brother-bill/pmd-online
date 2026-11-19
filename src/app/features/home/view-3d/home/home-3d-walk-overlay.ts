import type { WalkShadeFrame } from '../../services/walk-frame';

/**
 * The DOM the room's and the camp's 3D walk views lay over their canvas
 * for what the scene draws as a Phaser overlay (gaps 5 and 7 of the
 * 2026-11-18 parity audit): a story's emotion glyph over a body, and the
 * camera's fade or flash over the whole picture. No three.js: both views'
 * chunks read it.
 */

/** A story's glyph over a body's head, whole CSS px on the canvas (`WalkEmoteFrame`, projected). */
export interface EmoteChip {
    readonly glyph: string;
    readonly color: string;
    readonly x: number;
    readonly y: number;
}

/** The same glyphs at the same spots: a view sets its signal only when this is false. */
export function sameEmoteChips(a: readonly EmoteChip[], b: readonly EmoteChip[]): boolean {
    return a.length === b.length && a.every((chip, i) =>
        chip.glyph === b[i].glyph && chip.color === b[i].color && chip.x === b[i].x && chip.y === b[i].y);
}

/**
 * The camera's fade, written straight to one element's style each frame:
 * its colour, and its opacity rounded to a hundredth, each written only
 * when it changes. Imperative on purpose: a fade changes on every frame it
 * runs, and a signal would cost the view a change-detection pass a frame.
 * With no shade the element is clear, and nothing is written again.
 */
export class ScreenShade {
    private opacity = 0;
    private color = '';

    apply(element: HTMLElement, shade: WalkShadeFrame | null | undefined): void {
        const opacity = shade ? Math.round(Math.min(1, Math.max(0, shade.alpha)) * 100) / 100 : 0;
        if (shade && shade.color !== this.color) {
            this.color = shade.color;
            element.style.background = shade.color;
        }
        if (opacity === this.opacity) return;
        this.opacity = opacity;
        element.style.opacity = String(opacity);
    }
}
