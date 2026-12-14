import type Phaser from 'phaser';
import { addReadableWorldText } from '../canvas-text/screen-text-size';
import { WORLD_TEXT_RESIZED } from '../canvas-text/canvas-text';
import { centredWorldView } from './off-view';
import type { StagePoint } from './stage-direction';

/**
 * Voices rising out of a point as lines of canvas text (doc 71 §9, A4-6c,
 * and §15 item 13: "subtitles drift up from the well one after another…
 * overlapping, fading as the next one comes"). Built for the Return's well,
 * where the town's voices come up out of the water.
 *
 * - Each line is its speaker's name tag and their words ("Whiscash: Ho ho…"),
 *   so doc 71 §24's attribution survives the box going away.
 * - The lines come one after another, every `staggerMs`. Each one starts at
 *   the point, fades in and drifts up and out to its place over `riseMs`,
 *   which is longer than the stagger, so two or three are moving at once.
 *   The ones already up dim while the next one comes.
 * - When the last line has risen, every line comes back to full strength and
 *   stays where it is. Nothing leaves on a timer (WCAG 2.2.1, 2.2.2): the
 *   caller holds them until the player continues, then calls `dismiss()`.
 * - Each line is announced politely as it appears (`announce`), since a
 *   screen reader cannot read a canvas.
 * - Reduced motion: no drift and no fades. Each line appears in its place,
 *   still one after another.
 *
 * The text is the readable rule's (`addReadableWorldText`), and the lines
 * are laid out again when the rule raises or lowers one
 * (`WORLD_TEXT_RESIZED`), so a raised line never sits on its neighbor.
 * Every place comes from `risingVoiceSlots`: one column over the point when
 * the lines fit, otherwise two, the first half on the left.
 */
export interface RisingVoice {
    /** The speaker's tag as the story box writes it (`story.box.speaker`: "Whiscash:"). */
    speaker: string;
    text: string;
}

/** The timings and look, in one place (ms and world px). */
export const RISING_VOICES = {
    /** One line starts this long after the one before it. */
    staggerMs: 1500,
    /** A line's climb from the point to its place: longer than the stagger, so lines overlap. */
    riseMs: 2600,
    /** The fade in at the start of the climb. */
    fadeInMs: 700,
    /** The lines already up while the next one comes. */
    dimAlpha: 0.55,
    dimMs: 500,
    /** Every line back to full strength once the last one is up. */
    brightenMs: 400,
    /** The fade when the caller lets them go. */
    dismissMs: 600,
    /** The text's size at the authored zoom (world px), before the readable rule. */
    textPx: 8,
    /** Between two lines of a column. */
    lineGapPx: 3,
    /** From the point to the bottom of the lowest line. */
    pointGapPx: 18,
    /** From the point to the inner edge of each column, when there are two. */
    gutterPx: 10,
    /** Kept clear inside the view's edges. */
    marginPx: 6,
    color: '#f4ecd8',
    depth: 70,
} as const;

/** A world rectangle (`camera.worldView`). */
export interface VoiceView {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Where a line rests: its top edge at `y`, and `x` read by `originX` (0 left edge, 0.5 center, 1 right edge). */
export interface VoiceSlot {
    x: number;
    y: number;
    originX: 0 | 0.5 | 1;
}

/** The size of a line as drawn, world px. */
export interface VoiceBox {
    width: number;
    height: number;
}

type Layout = Pick<typeof RISING_VOICES, 'lineGapPx' | 'pointGapPx' | 'gutterPx' | 'marginPx'>;

/**
 * Where each line rests, in order. The lines stack upward from just above
 * `from` (the first line on top, so they read in the order they came). One
 * column, centered over the point, when every line fits between the point
 * and the top of the view; two otherwise, the first half on the left (right
 * edges to the gutter) and the rest on the right (left edges to it), each
 * column ending at the same line above the point. A column too tall for the
 * view starts at the top and closes its gaps; a line too wide is pushed back
 * inside the view.
 */
export function risingVoiceSlots(from: StagePoint, view: VoiceView, boxes: readonly VoiceBox[], look: Layout = RISING_VOICES): VoiceSlot[] {
    const top = view.y + look.marginPx;
    const bottom = from.y - look.pointGapPx;
    const left = view.x + look.marginPx;
    const right = view.x + view.width - look.marginPx;
    const tall = (column: readonly VoiceBox[]): number =>
        column.reduce((sum, box) => sum + box.height, 0) + look.lineGapPx * Math.max(0, column.length - 1);
    const ys = (column: readonly VoiceBox[]): number[] => {
        const height = tall(column);
        const room = bottom - top;
        const fits = height <= room;
        const gap = fits || column.length < 2 ? look.lineGapPx : Math.max(0, (room - (height - look.lineGapPx * (column.length - 1))) / (column.length - 1));
        let y = fits ? bottom - height : top;
        return column.map(box => {
            const at = y;
            y += box.height + gap;
            return at;
        });
    };
    if (tall(boxes) <= bottom - top) {
        return ys(boxes).map((y, i) => {
            const half = boxes[i].width / 2;
            return { x: Math.min(Math.max(from.x, left + half), right - half), y, originX: 0.5 };
        });
    }
    const split = Math.ceil(boxes.length / 2);
    const first = boxes.slice(0, split);
    const second = boxes.slice(split);
    const leftSlots = ys(first).map((y, i): VoiceSlot => ({ x: Math.max(from.x - look.gutterPx, left + first[i].width), y, originX: 1 }));
    const rightSlots = ys(second).map((y, i): VoiceSlot => ({ x: Math.min(from.x + look.gutterPx, right - second[i].width), y, originX: 0 }));
    return [...leftSlots, ...rightSlots];
}

/** Where a line starts its climb: its center on the point, its bottom edge on it. */
export function risingVoiceStart(from: StagePoint, slot: VoiceSlot, box: VoiceBox): StagePoint {
    return { x: from.x - box.width * (0.5 - slot.originX), y: from.y - box.height };
}

export interface RisingVoicesOptions {
    /** The point the lines rise from (world px): the well's mouth. */
    from: StagePoint;
    reducedMotion: boolean;
    /** A pause the scene's run can cancel (`CutsceneDirector.wait`). */
    wait(ms: number): Promise<void>;
    /** Say a line to a screen reader, politely. */
    announce?(text: string): void;
    /** The view the lines must stay in; the main camera's `worldView` when absent. */
    view?(): VoiceView;
    /** How a line is drawn: the readable rule's own label (`READABLE_VOICE_LABEL`) unless a spec stands in for it. */
    makeLabel?: typeof addReadableWorldText;
}

/** Every line is readable world text, held to `BALANCE.canvasTextMinCssPx` at any zoom; never a bare world label. */
export const READABLE_VOICE_LABEL: typeof addReadableWorldText = addReadableWorldText;

export interface RisingVoices {
    /** Resolves when every line is up, back at full strength and holding. */
    readonly risen: Promise<void>;
    /** The lines on screen now (for a spec, and for a caller that wants to read them back). */
    readonly lines: readonly Phaser.GameObjects.Text[];
    /** Fade every line out and remove it (a cut under reduced motion). */
    dismiss(): Promise<void>;
    /** Remove every line now: for a `finally` after a cancelled run. Safe to call twice. */
    destroy(): void;
}

/** A line's words as the box would write them: the speaker's tag, then the line. */
export function risingVoiceText(voice: RisingVoice): string {
    return voice.speaker ? `${voice.speaker} ${voice.text}` : voice.text;
}

function mainView(scene: Phaser.Scene, from: StagePoint): VoiceView {
    const camera = scene.cameras.main as Partial<Phaser.Cameras.Scene2D.Camera> | undefined;
    const view = camera?.worldView;
    if (view && view.width > 0 && view.height > 0) return { x: view.x, y: view.y, width: view.width, height: view.height };
    const zoom = typeof camera?.zoom === 'number' && camera.zoom > 0 ? camera.zoom : 1;
    return centredWorldView(camera?.width ?? 0, camera?.height ?? 0, zoom, from);
}

function boxOf(label: Phaser.GameObjects.Text): VoiceBox {
    const width = Number(label.displayWidth);
    const height = Number(label.displayHeight);
    return {
        width: Number.isFinite(width) && width > 0 ? width : 0,
        height: Number.isFinite(height) && height > 0 ? height : RISING_VOICES.textPx,
    };
}

/**
 * Raise `voices` out of `opts.from`, one after another (see the file's
 * header). The lines stay until `dismiss()` or `destroy()`.
 */
export function riseVoices(scene: Phaser.Scene, voices: readonly RisingVoice[], opts: RisingVoicesOptions): RisingVoices {
    const look = RISING_VOICES;
    const still = opts.reducedMotion;
    const labels: Phaser.GameObjects.Text[] = [];
    const texts = voices.map(risingVoiceText);
    /** Lines whose climb is over: laid out again in place when a size changes. */
    const settled = new Set<Phaser.GameObjects.Text>();
    let slots: VoiceSlot[] = [];
    let gone = false;
    const zoom = (): number => {
        const value = scene.cameras.main?.zoom;
        return typeof value === 'number' && value > 0 ? value : 1;
    };
    const view = (): VoiceView => opts.view?.() ?? mainView(scene, opts.from);

    // Every line is made up front (hidden) so the layout knows them all from
    // the start: a line's place never moves because a later one arrived.
    for (const text of texts) {
        const label = (opts.makeLabel ?? READABLE_VOICE_LABEL)(scene, zoom(), opts.from.x, opts.from.y, text, look.textPx, { color: look.color });
        label.setOrigin(0.5, 0).setDepth(look.depth).setAlpha(0).setVisible(false);
        labels.push(label);
    }
    const place = (label: Phaser.GameObjects.Text, i: number): void => {
        const slot = slots[i];
        label.setOrigin(slot.originX, 0).setPosition(slot.x, slot.y);
    };
    const layout = (): void => {
        if (gone) return;
        slots = risingVoiceSlots(opts.from, view(), labels.map(boxOf));
        labels.forEach((label, i) => {
            if (settled.has(label)) place(label, i);
        });
    };
    layout();
    for (const label of labels) label.on?.(WORLD_TEXT_RESIZED, layout);

    const fade = (label: Phaser.GameObjects.Text, alpha: number, ms: number): void => {
        if (label.active === false) return;
        if (still || ms <= 0) {
            scene.tweens.killTweensOf?.(label);
            label.setAlpha(alpha);
            return;
        }
        scene.tweens.add({ targets: label, alpha, duration: ms });
    };

    const show = (i: number): void => {
        const label = labels[i];
        const slot = slots[i];
        label.setVisible(true);
        opts.announce?.(texts[i]);
        if (still) {
            place(label, i);
            label.setAlpha(1);
            settled.add(label);
            return;
        }
        // Starts centered on the point, its own column's origin already set,
        // so the climb only moves it.
        const start = risingVoiceStart(opts.from, slot, boxOf(label));
        label.setOrigin(slot.originX, 0).setPosition(start.x, start.y);
        scene.tweens.add({ targets: label, alpha: 1, duration: look.fadeInMs });
        scene.tweens.add({
            targets: label,
            x: slot.x,
            y: slot.y,
            duration: look.riseMs,
            ease: 'Sine.easeOut',
            onComplete: () => {
                settled.add(label);
                // The layout may have moved since the climb set out.
                if (!gone) place(label, i);
            },
        });
    };

    const run = async (): Promise<void> => {
        for (let i = 0; i < labels.length; i++) {
            if (gone) return;
            // "Fading as the next one comes": the ones before it step back.
            if (!still) for (const earlier of labels.slice(0, i)) fade(earlier, look.dimAlpha, look.dimMs);
            show(i);
            if (i < labels.length - 1) await opts.wait(look.staggerMs);
        }
        if (gone || labels.length === 0) return;
        if (!still) await opts.wait(look.riseMs);
        if (gone) return;
        // Every line up: all of them in place, full strength, and held.
        labels.forEach((label, i) => {
            scene.tweens.killTweensOf?.(label);
            settled.add(label);
            place(label, i);
            fade(label, 1, look.brightenMs);
        });
    };

    const destroy = (): void => {
        if (gone) return;
        gone = true;
        for (const label of labels) {
            label.off?.(WORLD_TEXT_RESIZED, layout);
            scene.tweens.killTweensOf?.(label);
            label.destroy();
        }
        settled.clear();
    };

    return {
        risen: run(),
        lines: labels,
        dismiss: async () => {
            if (gone) return;
            if (!still) {
                for (const label of labels) fade(label, 0, look.dismissMs);
                await opts.wait(look.dismissMs);
            }
            destroy();
        },
        destroy,
    };
}
