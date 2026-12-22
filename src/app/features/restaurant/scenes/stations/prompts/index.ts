import type Phaser from 'phaser';
import { activeGamepad } from '../../../../../shared/lib/input/gamepad-poll';
import type { KitchenState } from '../../../lib/kitchen/kitchen-machine';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { DISTRICT_DEPTHS } from '../../../../../core/scenes/district-kit/district-plumbing';
import type { WorkMode } from '../../input/work/work-mode';
import type { KitchenLayerContext } from '../../kitchen-layers';
import { ROOM_CELL_PX } from '../../restaurant-map';
import { promptGlyph } from './prompt-glyphs';
import type { PromptVerb, StationPrompt } from './prompt-model';
import { boardNotches, stationPrompt, stoveArcs } from './prompt-model';
import type { StoveBands } from './prompt-model';
import { KITCHEN_TEXT_PX } from '../../kitchen-text';
import { CAFE_SURFACE_LIFT } from '../../../config/restaurant/cafe-furniture';
import { DONENESS_LOOKS } from '../../../config/restaurant/doneness-look';
import { makeWorldTextReadable, readableGrowth } from '../../../../../shared/lib/canvas-text/screen-text-size';
import { foodTexture } from '../food-art';
import { BUBBLE_CORNER, BUBBLE_TAIL, bubbleOutline, paintBubbleOutline } from '../../../../../shared/lib/bubble/bubble-outline';
import { DIAL, donenessGauge, layoutGauges } from './doneness-gauge';
import type { DonenessGauge, GaugeSpot } from './doneness-gauge';
import { ingredientNameText } from '../../../../../shared/lib/items/item-name';

export { boardNotches, platedBandWord, stationPrompt, stoveArcs, stoveBands } from './prompt-model';
export type { StationPrompt, StoveArcs, StoveBands } from './prompt-model';
export { DIAL, dialRect, donenessGauge, layoutGauges, wantedBands } from './doneness-gauge';
export type { DonenessGauge, GaugeAnchor, GaugeRect, GaugeSpot, GaugeTail } from './doneness-gauge';

/**
 * `stations/prompts/` (doc 45 §16.2, §16.3, R13): the stove's three arcs,
 * the board's notches, and the one prompt over the station a press would hit.
 *
 * - **The stove's ring** is one turn split into cooking (fills, orange),
 *   the DONE WINDOW (green, a ✓ from the stations view) and its last 40%,
 *   the WARNING (amber, "!"). The whole track is drawn faint from the moment
 *   the pot starts, so the window a player is aiming for is visible before
 *   they reach it; the fill runs over it in solid colour.
 * - **A timed dish's gauge** (a steak, hotcakes; owner 2026-11-06, redone
 *   after the owner's playtest of 2026-11-13: "ugly and hard to tell what
 *   was going on") is its BANDS instead, and a chip atop them
 *   (`doneness-gauge.ts`):
 *   - the dial: raw, then the dish's three bands (rare, medium, well done)
 *     in their own colours (`doneness-look.ts`) on an ink track, a cream
 *     divider at the start of each and a red cap where it burns. Bands
 *     ahead are thin, bands passed are thick, and a cream pip with an ink
 *     rim rides the tip, so "how long until medium" is a distance on the
 *     ring. Every band an open order asks for is BRACKETED in brass, inside
 *     and out — a shape, not only a colour;
 *   - the chip, over the dial: a cream ticket (ink edge, honey-oak
 *     border: the café HUD's frame, `cafe-art/style-guide.md`) holding the
 *     food in the pan as it looks now (`food-art.ts`) and the stage's word
 *     in bold ink — Raw, Rare, Medium, Well done, Burnt — with a ✓ and a
 *     green border while it is in an ordered band, and a ! in red with a
 *     flashing red border once it is about to burn (the stove's own ✓ / !
 *     stand down for a timed dish). The chips of a row of
 *     stoves stand side by side in one line over the dials, sliding apart
 *     rather than overlapping, each with a tail down to its own dial, and
 *     every dial fits its own cell (`layoutGauges`); the
 *     faced station's name and prompt stand over the chip (`labelsAbove`).
 *     The word is held to the readable floor (`makeWorldTextReadable`), so
 *     a phone's close camera raises it; the phone's Glance keeps the
 *     picture and drops the word, as it drops the order bubbles.
 *   A tick sounds at each crossing (`kitchenSoundCues`) and a screen reader
 *   hears each band (`kitchen-announcements.ts`).
 * - **The board's notches**: one pip per stroke the ingredient needs, lit as
 *   they land — the count, not a clock, because chopping is counted (§16.2).
 * - **The prompt** (`prompt-model.ts`): mark, the player's own glyph for the
 *   verb (`prompt-glyphs.ts`), and at most one word. Colour is never the only
 *   signal: each state has its mark (§6.3). Reduced motion: nothing here
 *   moves anyway but the fill.
 */

const PX = ROOM_CELL_PX;
/** A station block's top stands this far above its cell (a counter is 16×20). */
const TOP_RISE = 4;
const UI_DEPTH = DISTRICT_DEPTHS.stationLabel - 1;
/** Both rings, the plain one and the doneness dial, at the dial's size (`DIAL`), so each fits its own cell. */
const RING_R = DIAL.radius;

/** The chip's text: the café's ink (style guide), Spinda red once burnt. */
const CHIP_INK = '#282018';
const CHIP_BURNT = '#a83830';
/** The food's picture in a chip, world px at the label's authored size. */
const CHIP_ICON = 9;
/** Inner padding of a chip, world px, inside its 2 px frame. */
const CHIP_PAD_X = 1.5;
const CHIP_PAD_Y = 0.5;
/** The chip's frame: 1 px ink, then 1 px honey oak (green while on an ordered band): two outline rings. */
const CHIP_FRAME = 2;
/** Clear world px between two chips side by side. */
const CHIP_GAP = 1;
/** World px between the dials' tops and the chips' bottoms: where the tails run (the outline's tail height). */
const CHIP_DROP = BUBBLE_TAIL.height;
/** Half a tail's base, world px: the one bubble tail's. */
const TAIL_HALF = BUBBLE_TAIL.halfWidth;

const COLOURS = {
    track: 0x000000,
    cook: 0xffb347,
    done: 0x5ad16a,
    warn: 0xffb020,
    notch: 0x7fd3ff,
    notchOff: 0x2a3138,
    raw: 0xd8dce4,
    bandMark: 0xffffff,
    burn: 0xff4a4a,
    // The café palette (docs/design/cafe-art/style-guide.md).
    ink: 0x282018,
    cream: 0xf8f0c8,
    oak: 0xa87038,
    brass: 0xe8b030,
    leaf: 0x58b858,
    spindaRed: 0xd85848,
} as const;

/** A stove's chip objects, made the first frame it shows a gauge and reused after. */
interface ChipObjects {
    label: Phaser.GameObjects.Text;
    icon: Phaser.GameObjects.Image;
}

const MARK_COLOUR: Record<NonNullable<StationPrompt['mark']>, string> = {
    '↑↓': '#7fd3ff',
    '✓': '#5ad16a',
    '!': '#ffb020',
};

export interface PromptsInput {
    /** The cell a press would hit (the outline's). */
    target: number;
    mode: WorkMode;
    gripping: boolean;
}

export class StationPrompts {
    private readonly g: Phaser.GameObjects.Graphics;
    private readonly label: Phaser.GameObjects.Text;
    /** The chips' frames, over the ring. */
    private readonly chipFrames: Phaser.GameObjects.Graphics;
    /** Stove cell → its chip's text and picture. */
    private readonly chips = new Map<number, ChipObjects>();
    /** Stove cell → the top of its chip this frame (`labelsAbove`). */
    private readonly chipTops = new Map<number, number>();
    private announced: string | null = null;
    private fetchItem = '';
    private fetchText = '';

    constructor(private readonly ctx: KitchenLayerContext) {
        this.g = ctx.scene.add.graphics().setDepth(UI_DEPTH + 0.5);
        this.chipFrames = ctx.scene.add.graphics().setDepth(UI_DEPTH + 1.5);
        this.label = ctx
            .text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2, fontStyle: 'bold' })
            .setOrigin(0.5, 1)
            .setDepth(UI_DEPTH + 2)
            .setVisible(false);
    }

    render(state: KitchenState, input: PromptsInput): void {
        this.g.clear();
        const grid = this.ctx.grid;
        const gauges: { cell: number; gauge: DonenessGauge }[] = [];
        grid.stations.forEach((station, at) => {
            const cell = state.cells[at];
            if (!cell) return;
            if (station.kind === 'stove') {
                const gauge = this.drawStove(state, cell.holds[0], station.c);
                if (gauge) gauges.push({ cell: station.c, gauge });
            } else if (station.kind === 'board') this.drawNotches(state, cell.holds[0], station.c);
        });
        this.drawChips(gauges);
        this.drawPrompt(state, input);
    }

    /**
     * Where labels over `cell` start (their bottom edge, world px) when a
     * doneness chip stands atop it this frame; null when none does.
     */
    labelsAbove(cell: number): number | null {
        const top = this.chipTops.get(cell);
        return top === undefined ? null : top - 1;
    }

    /** A stove's ring; a timed dish's gauge is handed back for its chip. */
    private drawStove(state: KitchenState, id: number | undefined, c: number): DonenessGauge | null {
        const vessel = id === undefined ? undefined : state.items[id];
        const gauge = vessel ? donenessGauge(state, vessel) : null;
        if (gauge) {
            if (gauge.ring) this.drawBands(gauge.ring, gauge.wanted, c);
            return gauge;
        }
        const arcs = vessel ? stoveArcs(state, vessel) : null;
        if (!arcs) return null;
        const { x, y } = this.centre(c);
        const g = this.g;
        g.lineStyle(DIAL.track, COLOURS.track, 0.45).strokeCircle(x, y, RING_R);
        // The track: where the window is, before the fill reaches it.
        this.arc(0, arcs.done, COLOURS.cook, 0.3, x, y);
        this.arc(arcs.done, arcs.warn, COLOURS.done, 0.35, x, y);
        this.arc(arcs.warn, 1, COLOURS.warn, 0.35, x, y);
        // The fill.
        this.arc(0, Math.min(arcs.at, arcs.done), COLOURS.cook, 1, x, y);
        if (arcs.at > arcs.done) this.arc(arcs.done, Math.min(arcs.at, arcs.warn), COLOURS.done, 1, x, y);
        if (arcs.at > arcs.warn) this.arc(arcs.warn, arcs.at, COLOURS.warn, 1, x, y);
        return null;
    }

    /**
     * A timed dish's dial: an ink track; each span (raw, the three bands) in
     * its colour, thin ahead of the dish and thick behind it; a cream divider
     * at each band's start and a red cap where it burns; every band an open
     * order wants bracketed in brass; and the tip, a cream pip with an ink rim.
     */
    private drawBands(ring: StoveBands, wanted: readonly number[], c: number): void {
        const look = DONENESS_LOOKS[ring.dish];
        if (!look) return;
        const { x, y } = this.centre(c);
        const g = this.g;
        const [b0, b1, b2] = ring.bands;
        const spans: [number, number, number][] = [
            [0, b0, COLOURS.raw],
            [b0, b1, look.bands[0]],
            [b1, b2, look.bands[1]],
            [b2, 1, look.bands[2]],
        ];
        // The track, in the café's ink, so every band's colour reads against the stove and the pan.
        g.lineStyle(DIAL.track, COLOURS.ink, 0.9).strokeCircle(x, y, RING_R);
        // An ordered band: a brass bracket inside and outside its span.
        for (const band of wanted) {
            const [from, to] = spans[band + 1];
            this.arc(from, to, COLOURS.brass, 1, x, y, DIAL.bracketWidth, DIAL.bracketOut);
            this.arc(from, to, COLOURS.brass, 1, x, y, DIAL.bracketWidth, DIAL.bracketIn);
        }
        // Ahead of the dish: each band, thin.
        for (const [from, to, colour] of spans) this.arc(Math.max(from, ring.at), to, colour, 0.9, x, y, DIAL.ahead);
        // Behind it: the same bands, thick — the fill.
        for (const [from, to, colour] of spans) this.arc(from, Math.min(to, ring.at), colour, 1, x, y, DIAL.track);
        // Each band's start, a cream divider across the track.
        for (const at of ring.bands) this.tick(at, COLOURS.cream, x, y, 1);
        if (ring.burns) this.tick(1, COLOURS.spindaRed, x, y, 2);
        // The tip: where the dish is now.
        const angle = -Math.PI / 2 + ring.at * Math.PI * 2;
        const tipX = x + Math.cos(angle) * RING_R;
        const tipY = y + Math.sin(angle) * RING_R;
        g.fillStyle(COLOURS.ink, 1).fillCircle(tipX, tipY, DIAL.pipRim);
        g.fillStyle(COLOURS.cream, 1).fillCircle(tipX, tipY, DIAL.pip);
    }

    /**
     * The chips over every gauge this frame: laid out (`layoutGauges`), then
     * framed, pictured and worded. A chip is made the first frame its stove
     * shows a gauge and hidden, not destroyed, when it stops.
     */
    private drawChips(gauges: readonly { cell: number; gauge: DonenessGauge }[]): void {
        this.chipFrames.clear();
        this.chipTops.clear();
        const glance = this.ctx.glance();
        const live = new Set<number>();
        const sized = gauges.map(({ cell, gauge }) => {
            live.add(cell);
            const chip = this.chipFor(cell);
            const word = this.ctx.storyText(gauge.word);
            const text = `${word}${gauge.onWanted ? ' ✓' : ''}${gauge.warning ? ' !' : ''}`;
            if (chip.label.text !== text) chip.label.setText(text);
            const colour = gauge.band >= 3 || gauge.warning ? CHIP_BURNT : CHIP_INK;
            if (chip.label.style.color !== colour) chip.label.setColor(colour);
            chip.label.setVisible(!glance);
            // The picture grows with the word when the readable floor raises it.
            const icon = CHIP_ICON * readableGrowth(chip.label);
            const wordW = glance ? 0 : chip.label.displayWidth + 1;
            const innerH = Math.max(icon, glance ? 0 : chip.label.displayHeight);
            return {
                cell,
                gauge,
                chip,
                icon,
                width: icon + wordW + 2 * (CHIP_PAD_X + CHIP_FRAME),
                height: innerH + 2 * (CHIP_PAD_Y + CHIP_FRAME),
            };
        });
        const spots = layoutGauges(
            sized.map(({ cell, width, height }) => ({ ...this.centre(cell), width, height })),
            {
                gap: CHIP_GAP,
                drop: CHIP_DROP,
                tailHalf: TAIL_HALF,
                // The base keeps clear of the box's cut corners, so the border
                // turns down into both walls.
                tailInset: BUBBLE_CORNER,
                bounds: { left: 0, right: this.ctx.grid.w * PX },
            },
        );
        sized.forEach((one, i) => {
            this.drawChip(spots[i], one.gauge, one.chip, one.icon, glance);
            this.chipTops.set(one.cell, spots[i].chip.top);
        });
        for (const [cell, chip] of this.chips) {
            if (live.has(cell)) continue;
            if (chip.label.visible) chip.label.setVisible(false);
            if (chip.icon.visible) chip.icon.setVisible(false);
        }
    }

    /**
     * One chip: the frame and its tail down to its own dial, the picture, the
     * word. The frame is the game's one bubble outline (`bubble-outline.ts`)
     * in two rings, ink then the gauge's color, so the rim runs down the tail
     * with no line across its top (owner playtest 2026-11-29). On whole world
     * px: the outline is a pixel silhouette.
     */
    private drawChip(spot: GaugeSpot, gauge: DonenessGauge, chip: ChipObjects, icon: number, glance: boolean): void {
        const { tail } = spot;
        const tipX = Math.round(tail.tipX);
        const tipY = Math.round(tail.tipY);
        const left = Math.round(spot.chip.left);
        const width = Math.max(1, Math.round(spot.chip.right) - left);
        const bottom = tipY - CHIP_DROP;
        const top = Math.min(bottom - 1, Math.round(spot.chip.top));
        const height = bottom - top;
        const outline = bubbleOutline({
            width,
            height,
            offset: left - tipX,
            lean: Math.round((tail.left + tail.right) / 2) - tipX,
            tailHeight: CHIP_DROP,
            rings: CHIP_FRAME,
        });
        paintBubbleOutline(this.chipFrames, outline, [COLOURS.ink, this.chipBorder(gauge), COLOURS.cream], 1, tipX, tipY);
        const midY = top + height / 2;
        const iconX = left + CHIP_FRAME + CHIP_PAD_X + icon / 2;
        const art = foodTexture(this.ctx.scene, gauge.dish, gauge.band);
        if (art) {
            if (chip.icon.texture.key !== art.key || (art.frame !== undefined && chip.icon.frame.name !== art.frame)) {
                chip.icon.setTexture(art.key, art.frame);
            }
            chip.icon.setPosition(iconX, midY).setDisplaySize(icon, icon).setVisible(true);
        } else {
            chip.icon.setVisible(false);
        }
        if (!glance) chip.label.setPosition(iconX + icon / 2 + 1, midY);
    }

    /**
     * The chip's inner border: Spinda red about to burn (flashing on the
     * scene clock, steady under reduced motion), leaf green in an ordered
     * band, honey oak otherwise. The word's ! and ✓ say the same.
     */
    private chipBorder(gauge: DonenessGauge): number {
        if (gauge.warning) {
            const on = this.ctx.reducedMotion || Math.floor(this.ctx.scene.time.now / 250) % 2 === 0;
            return on ? COLOURS.spindaRed : COLOURS.oak;
        }
        return gauge.onWanted ? COLOURS.leaf : COLOURS.oak;
    }

    /** A stove's chip objects, made the first time they are needed. */
    private chipFor(cell: number): ChipObjects {
        const made = this.chips.get(cell);
        if (made) return made;
        const label = makeWorldTextReadable(
            // Ink on cream needs no outline: the world text's default navy stroke smeared it.
            this.ctx.text(0, 0, '', KITCHEN_TEXT_PX.label, { color: CHIP_INK, fontStyle: 'bold', strokeThickness: 0 }),
        )
            .setOrigin(0, 0.5)
            .setDepth(UI_DEPTH + 2.5);
        const icon = this.ctx.scene.add.image(0, 0, '__DEFAULT').setDepth(UI_DEPTH + 2).setVisible(false);
        const chip = { label, icon };
        this.chips.set(cell, chip);
        return chip;
    }

    /** A short radial mark across the ring at `at` of a turn. */
    private tick(at: number, colour: number, x: number, y: number, width: number): void {
        const angle = -Math.PI / 2 + at * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        this.g
            .lineStyle(width, colour, 1)
            .lineBetween(
                x + cos * (RING_R - DIAL.tickReach),
                y + sin * (RING_R - DIAL.tickReach),
                x + cos * (RING_R + DIAL.tickReach),
                y + sin * (RING_R + DIAL.tickReach),
            );
    }

    private arc(from: number, to: number, colour: number, alpha: number, x: number, y: number, width = 2, radius: number = RING_R): void {
        if (to <= from) return;
        const start = -Math.PI / 2;
        this.g
            .lineStyle(width, colour, alpha)
            .beginPath()
            .arc(x, y, radius, start + from * Math.PI * 2, start + to * Math.PI * 2)
            .strokePath();
    }

    /** One pip per stroke along the board's TOP edge, lit as they land — its front carries the "Board" tag (R23). */
    private drawNotches(state: KitchenState, id: number | undefined, c: number): void {
        const notches = boardNotches(state, id === undefined ? undefined : state.items[id]);
        if (!notches) return;
        const { x, y } = this.centre(c);
        const span = PX - 2;
        const step = span / notches.need;
        const w = Math.max(0.75, step - 0.6);
        const left = x - span / 2;
        for (let i = 0; i < notches.need; i++) {
            const lit = i < notches.done;
            this.g.fillStyle(lit ? COLOURS.notch : COLOURS.notchOff, 1).fillRect(left + i * step, y - PX / 2 + 0.5, w, 1.5);
        }
    }

    private drawPrompt(state: KitchenState, input: PromptsInput): void {
        const prompt = stationPrompt(state, this.ctx.grid, input.target, this.ctx.self, input.mode, input.gripping);
        if (!prompt || this.ctx.inputCaptured()) {
            this.label.setVisible(false);
            this.announce(null);
            return;
        }
        const parts: string[] = [];
        if (prompt.mark) parts.push(prompt.mark);
        if (prompt.verb) parts.push(`[${this.glyph(prompt.verb)}]`);
        if (prompt.word) parts.push(this.ctx.storyText(`story.restaurant.prompt.${prompt.word}`));
        if (prompt.item) parts.push(this.fetchWord(prompt.item));
        if (prompt.band) parts.push(`· ${this.ctx.storyText(`story.restaurant.doneness.${prompt.band}`)}`);
        if (prompt.notches) parts.push(`${prompt.notches.done}/${prompt.notches.need}`);
        const text = parts.join(' ');
        // On a phone the compact bar says it, beside the station's name: a
        // label over the block there covers the chef and the art around it.
        const compact = this.ctx.compact();
        this.announce(compact ? text : null);
        const { x } = this.centre(input.target);
        // Above the station's name label (the stations view's, on the cell's
        // top edge — or over the doneness chip there — one label tall).
        const base = this.labelsAbove(input.target) ?? Math.floor(input.target / this.ctx.grid.w) * PX - TOP_RISE - 1;
        const top = base - KITCHEN_TEXT_PX.label;
        this.label
            .setText(text)
            .setColor(prompt.mark ? MARK_COLOUR[prompt.mark] : '#ffffff')
            .setPosition(x, top)
            .setVisible(!compact);
    }

    /** "take Steak" for a crate, resolved once per crate faced rather than once a frame. */
    private fetchWord(item: string): string {
        if (item !== this.fetchItem) {
            this.fetchItem = item;
            this.fetchText = this.ctx.storyText('story.restaurant.prompt.fetch', {
                item: ingredientNameText(item, this.ctx.storyText),
            });
        }
        return this.fetchText;
    }

    /** Tell the compact bar, only on a change. */
    private announce(prompt: string | null): void {
        if (prompt === this.announced) return;
        this.announced = prompt;
        this.ctx.announcePrompt(prompt);
    }

    private glyph(verb: 'interact' | 'work'): string {
        return verbGlyph(this.ctx, verb);
    }

    /** The middle of the station block's top, where its token and ring are (`CAFE_SURFACE_LIFT`). */
    private centre(c: number): { x: number; y: number } {
        const w = this.ctx.grid.w;
        return { x: (c % w) * PX + PX / 2, y: Math.floor(c / w) * PX + PX / 2 - CAFE_SURFACE_LIFT };
    }

    destroy(): void {
        this.announce(null);
        this.g.destroy();
        this.chipFrames.destroy();
        for (const chip of this.chips.values()) {
            chip.label.destroy();
            chip.icon.destroy();
        }
        this.chips.clear();
        this.label.destroy();
    }
}

/**
 * A verb as the player's own glyph, resolved: the device they last touched
 * (the scene's `InputDeviceService`, read structurally) and its binding.
 * The station prompt and the tutorial coach's lines (R20) both say it this way.
 */
export function verbGlyph(ctx: Pick<KitchenLayerContext, 'scene' | 'storyText'>, verb: PromptVerb): string {
    const device =
        (ctx.scene as unknown as { inputDevice?: { device(): InputDevice } }).inputDevice?.device() ?? 'keyboard';
    const glyph = promptGlyph(verb, device, activeGamepad());
    return 'text' in glyph ? glyph.text : ctx.storyText(glyph.key);
}
