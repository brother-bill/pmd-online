import type Phaser from 'phaser';
import { activeGamepad } from '../../../../../shared/lib/input/gamepad-poll';
import type { KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { InputDevice } from '../../../../services/input/input-device.service';
import { DISTRICT_DEPTHS } from '../../../district/district-plumbing';
import type { WorkMode } from '../../input/work/work-mode';
import type { KitchenLayerContext } from '../../kitchen-layers';
import { ROOM_CELL_PX } from '../../restaurant-map';
import { promptGlyph } from './prompt-glyphs';
import type { PromptVerb, StationPrompt } from './prompt-model';
import { boardNotches, stationPrompt, stoveArcs, stoveBands } from './prompt-model';
import type { StoveBands } from './prompt-model';
import { KITCHEN_TEXT_PX } from '../../kitchen-text';
import { CAFE_SURFACE_LIFT } from '../../../../../shared/config/restaurant/cafe-furniture';
import { DONENESS_LOOKS } from '../../../../../shared/config/restaurant/doneness-look';
import { ingredientName } from '../../../../../shared/config/recipes.config';

export { boardNotches, platedBandWord, stationPrompt, stoveArcs, stoveBands } from './prompt-model';
export type { StationPrompt, StoveArcs, StoveBands } from './prompt-model';

/**
 * `stations/prompts/` (doc 45 §16.2, §16.3, R13): the stove's three arcs,
 * the board's notches, and the one prompt over the station a press would hit.
 *
 * - **The stove's ring** is one turn split into cooking (fills, orange),
 *   the DONE WINDOW (green, a ✓ from the stations view) and its last 40%,
 *   the WARNING (amber, "!"). The whole track is drawn faint from the moment
 *   the pot starts, so the window a player is aiming for is visible before
 *   they reach it; the fill runs over it in solid colour.
 * - **A timed dish's ring** (a steak, owner 2026-11-06) is its BANDS instead:
 *   raw, then the dish's three (rare, medium, well done) in their own
 *   colours (`doneness-look.ts`), a white notch at the start of each, and a
 *   red cap where it burns. The track shows every band from the moment the
 *   steak goes on; the fill runs over it in the band's own colour, and a
 *   white pip rides its tip, so "how long until medium" is a distance on
 *   the ring. The band's word is the prompt's (`stationPrompt`), and a tick
 *   sounds at each crossing (`kitchenSoundCues`).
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
const RING_R = 7;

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
} as const;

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
    private announced: string | null = null;
    private fetchItem = '';
    private fetchText = '';

    constructor(private readonly ctx: KitchenLayerContext) {
        this.g = ctx.scene.add.graphics().setDepth(UI_DEPTH + 0.5);
        this.label = ctx
            .text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2, fontStyle: 'bold' })
            .setOrigin(0.5, 1)
            .setDepth(UI_DEPTH + 2)
            .setVisible(false);
    }

    render(state: KitchenState, input: PromptsInput): void {
        this.g.clear();
        const grid = this.ctx.grid;
        grid.stations.forEach((station, at) => {
            const cell = state.cells[at];
            if (!cell) return;
            if (station.kind === 'stove') this.drawStove(state, cell.holds[0], station.c);
            else if (station.kind === 'board') this.drawNotches(state, cell.holds[0], station.c);
        });
        this.drawPrompt(state, input);
    }

    private drawStove(state: KitchenState, id: number | undefined, c: number): void {
        const vessel = id === undefined ? undefined : state.items[id];
        const bands = vessel ? stoveBands(state, vessel) : null;
        if (bands) {
            this.drawBands(bands, c);
            return;
        }
        const arcs = vessel ? stoveArcs(state, vessel) : null;
        if (!arcs) return;
        const { x, y } = this.centre(c);
        const g = this.g;
        g.lineStyle(3, COLOURS.track, 0.45).strokeCircle(x, y, RING_R);
        // The track: where the window is, before the fill reaches it.
        this.arc(0, arcs.done, COLOURS.cook, 0.3, x, y);
        this.arc(arcs.done, arcs.warn, COLOURS.done, 0.35, x, y);
        this.arc(arcs.warn, 1, COLOURS.warn, 0.35, x, y);
        // The fill.
        this.arc(0, Math.min(arcs.at, arcs.done), COLOURS.cook, 1, x, y);
        if (arcs.at > arcs.done) this.arc(arcs.done, Math.min(arcs.at, arcs.warn), COLOURS.done, 1, x, y);
        if (arcs.at > arcs.warn) this.arc(arcs.warn, arcs.at, COLOURS.warn, 1, x, y);
    }

    /** A timed dish's band ring: the track, the fill in each band's colour, a notch per band, the burn cap and the tip. */
    private drawBands(ring: StoveBands, c: number): void {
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
        // A dark outline under the band arcs, so each band's own colour reads against the stove.
        g.lineStyle(5, COLOURS.track, 0.8).strokeCircle(x, y, RING_R);
        // Ahead of the dish: each band in its colour, a little dimmed and thin.
        for (const [from, to, colour] of spans) this.arc(from, to, colour, 0.85, x, y, 1.5);
        // Behind it: the same bands, full and thick — the fill.
        for (const [from, to, colour] of spans) this.arc(from, Math.min(to, ring.at), colour, 1, x, y, 3.5);
        // Each band's start, marked across the ring.
        for (const at of ring.bands) this.tick(at, COLOURS.bandMark, x, y);
        if (ring.burns) this.tick(1, COLOURS.burn, x, y);
        // The tip: where the dish is now.
        const angle = -Math.PI / 2 + ring.at * Math.PI * 2;
        g.fillStyle(COLOURS.bandMark, 1).fillCircle(x + Math.cos(angle) * RING_R, y + Math.sin(angle) * RING_R, 1.25);
    }

    /** A short radial mark across the ring at `at` of a turn. */
    private tick(at: number, colour: number, x: number, y: number): void {
        const angle = -Math.PI / 2 + at * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        this.g
            .lineStyle(1, colour, 1)
            .lineBetween(x + cos * (RING_R - 2.5), y + sin * (RING_R - 2.5), x + cos * (RING_R + 2.5), y + sin * (RING_R + 2.5));
    }

    private arc(from: number, to: number, colour: number, alpha: number, x: number, y: number, width = 2): void {
        if (to <= from) return;
        const start = -Math.PI / 2;
        this.g
            .lineStyle(width, colour, alpha)
            .beginPath()
            .arc(x, y, RING_R, start + from * Math.PI * 2, start + to * Math.PI * 2)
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
        // Above the station's name label (the stations view's, on the cell's top edge, one label tall).
        const top = Math.floor(input.target / this.ctx.grid.w) * PX - TOP_RISE - 1 - KITCHEN_TEXT_PX.label;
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
            this.fetchText = this.ctx.storyText('story.restaurant.prompt.fetch', { item: ingredientName(item) });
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
