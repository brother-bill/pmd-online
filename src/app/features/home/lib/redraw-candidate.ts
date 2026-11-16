import type { RgbaImage } from '../../../shared/lib/wardrobe/wardrobe-art';
import { baseProfile, boxStretch, feetGap, isAngledBase, measureSilhouette, proposeBoxTop } from './projection-audit';
import type { Size } from './projection-audit';

/**
 * Scores a PixelLab candidate against what a redraw batch asked of it
 * (docs/art/perspective-redraw-2026-10.md §3), so the pick among four or
 * eight candidates starts from the same measures the projection audit
 * judges the published sheet by, not from a squint at a grid.
 *
 * Pure and three-free like `projection-audit.ts`, whose measures it reuses:
 * `scripts/score-redraw-candidates.ts` reads the PNGs and prints the table.
 * A FAIL is something the audit or the 3D view would reject after
 * publishing; the score only orders the candidates that pass, and the pick
 * is still made by eye on the shortlist.
 */

/** A front-on redraw: one picture at the batch's `sourcePx`, drawn at `art`. */
export interface FrontCandidateSpec {
    sourcePx: Size;
    art: Size;
    footprint: Size;
    /** The row becomes a box: a measurable cut is required. */
    box: boolean;
}

export interface FrontCandidateScore {
    fails: string[];
    /** Widest opaque row over the canvas width. */
    fill: number;
    /** The two lowest drawn rows' mean span over the widest row's. */
    baseShare: number;
    feetGap: number;
    boxTop: number | null;
    stretch: number | null;
    /** Higher is better; meaningful only among candidates with no fails. */
    score: number;
}

/**
 * A box fills its width (the batch prompt: at most 1 source px clear each
 * side), or the 3D box's opaque back panel shows beside it as dark wings.
 * Measured on the live sheets 2026-10-13: the boxes with wings on the stage
 * capture fill 0.79–0.88 (`Table_Chess_Front`, `Dresser_Front`,
 * `Piano_Upright_Front`, `Kitchen_Counter_Front`, `Wardrobe_Closet_Front`),
 * the clean ones 0.96–1.00 (`Bookshelf_Small_Front`, `Arcade_Cabinet_Front`).
 */
export const FRONT_MIN_FILL = 0.9;
/**
 * A front-on box stands on its whole front edge, so its base is nearly as
 * wide as its widest row; a corner-on one stands on a point or a short edge
 * of its diamond. Measured 2026-10-13: the live corner-on `Winter_Present`
 * 0.19, `Crate_Wood` 0.33 and `Extra_Crates` 0.58; every 2026-10-06 `_Front`
 * style reference 0.82 or more.
 */
export const BOX_MIN_BASE_SHARE = 0.75;
/** Over this the box's top strip reads blocky (doc 58 §2.3 flags it over 2). */
export const BOX_MAX_STRETCH = 3;

export function scoreFrontCandidate(image: RgbaImage, spec: FrontCandidateSpec): FrontCandidateScore {
    const fails: string[] = [];
    if (image.width !== spec.sourcePx.w || image.height !== spec.sourcePx.h) {
        fails.push(`canvas ${image.width}×${image.height}, asked ${spec.sourcePx.w}×${spec.sourcePx.h}`);
    }
    const silhouette = measureSilhouette(image);
    const profile = baseProfile(silhouette);
    if (!profile) {
        return { fails: [...fails, 'empty'], fill: 0, baseShare: 0, feetGap: image.height, boxTop: null, stretch: null, score: 0 };
    }
    const fill = profile.maxSpan / image.width;
    const baseShare = profile.baseSpan / profile.maxSpan;
    const gap = feetGap(silhouette);
    if (gap > 1) fails.push(`${gap} px clear under the feet`);
    if (isAngledBase(profile)) fails.push('angled base (rule d)');
    if (spec.box && baseShare < BOX_MIN_BASE_SHARE) fails.push(`base ${Math.round(baseShare * 100)}% of its width: corner-on`);
    if (spec.box && fill < FRONT_MIN_FILL) fails.push(`fills ${Math.round(fill * 100)}% of the width: the back panel shows beside it`);
    let boxTop: number | null = null;
    let stretch: number | null = null;
    if (spec.box) {
        const cut = proposeBoxTop(image, spec.art);
        if (!cut) {
            fails.push('no box cut: no unbroken outline under the top');
        } else {
            boxTop = cut.boxTop;
            stretch = boxStretch(cut.boxTop, spec.footprint);
            if (stretch > BOX_MAX_STRETCH) fails.push(`top stretched ${stretch.toFixed(1)}×`);
        }
    }
    const stretchPenalty = stretch === null ? 0 : Math.max(0, stretch - 2) * 0.1;
    return { fails, fill, baseShare, feetGap: gap, boxTop, stretch, score: fill + baseShare * 0.5 - stretchPenalty };
}

/** A turnaround: `views` frames of `canvas`² in one horizontal strip. */
export interface TurnCandidateSpec {
    views: number;
    canvas: number;
    /** The display width the S view's opaque width is fitted to (the 2D piece's width). */
    displayWidth: number;
}

export interface TurnCandidateScore {
    fails: string[];
    /** Per frame: the lowest drawn row and the opaque width, source px. */
    frames: { bottom: number; width: number }[];
    /** The registry's `turnaround.art` side: the canvas at the S view's fit, to the half px. */
    art: number | null;
    /** `turnaround.feet`: display px of empty rows under the S view's base. */
    feet: number | null;
}

export function scoreTurnCandidate(image: RgbaImage, spec: TurnCandidateSpec): TurnCandidateScore {
    const fails: string[] = [];
    if (image.width !== spec.views * spec.canvas || image.height !== spec.canvas) {
        fails.push(`strip ${image.width}×${image.height}, asked ${spec.views * spec.canvas}×${spec.canvas}`);
        return { fails, frames: [], art: null, feet: null };
    }
    const frames = Array.from({ length: spec.views }, (_, i) => {
        const silhouette = measureSilhouette(image, { x: i * spec.canvas, y: 0, w: spec.canvas, h: spec.canvas });
        const spans = silhouette.spans.filter((span): span is readonly [number, number] => span !== null);
        const width = spans.length ? Math.max(...spans.map(([l, r]) => r - l + 1)) : 0;
        return { bottom: spec.canvas - 1 - feetGap(silhouette), width, gap: feetGap(silhouette) };
    });
    frames.forEach((frame, i) => {
        if (frame.width === 0) fails.push(`view ${i} is empty`);
        else if (frame.gap > 1) fails.push(`view ${i}: ${frame.gap} px clear under the base`);
    });
    if (new Set(frames.map(frame => frame.bottom)).size > 1) {
        fails.push(`baselines differ: ${frames.map(frame => frame.bottom).join(', ')}`);
    }
    const south = frames[0];
    const art = south.width ? Math.round((spec.canvas * spec.displayWidth * 2) / south.width) / 2 : null;
    const feet = art === null ? null : Math.round((south.gap * art * 2) / spec.canvas) / 2;
    return { fails, frames: frames.map(({ bottom, width }) => ({ bottom, width })), art, feet };
}
