import type Phaser from 'phaser';
import { ingredientNameText } from '../../../../shared/lib/items/item-name';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { StationDef, StationKind } from '../../lib/kitchen/kitchen-grid';
import { griddleDish, vesselBand, vesselStage, vesselTimer } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { cookTicks, ingredientKey, timedDishIn } from '../../lib/kitchen/kitchen-recipes';
import { DONENESS_LOOKS } from '../../config/restaurant/doneness-look';
import { foodTexture } from './food-art';
import { bubbleOutline, paintBubbleOutline } from '../../../../shared/lib/bubble/bubble-outline';
import type { FoodArt } from './food-art';
import {
    DISTRICT_DEPTHS,
    WALKER_FEET_DY,
    districtActorDepth,
    districtPropDepth,
} from '../../../../core/scenes/district-kit/district-plumbing';
import type { KitchenLayerContext } from '../kitchen-layers';
import { chefAt } from '../kitchen-view';
import { ROOM_CELL_PX, unitsToWorld } from '../restaurant-map';
import { isStationCell } from '../input/kitchen-target';
import { itemTexture, tokenTexture } from './kitchen-item-art';
import { ImagePool, TextPool } from './kitchen-pools';
import { stationTag, stationTagKey } from './station-tags';
import { whereItGoes } from './where-it-goes';
import { CrateCalls } from './crate-calls';
import type { StationTag } from './station-tags';
import { KITCHEN_TEXT_PX } from '../kitchen-text';
import {
    CAFE_ATLAS,
    CAFE_CRATE_ICON,
    CAFE_STEAM_FPS,
    CAFE_STEAM_FRAMES,
    CAFE_SURFACE_LIFT,
    CAFE_VESSEL_ART,
} from '../../config/restaurant/cafe-furniture';
import type { CafeFrame } from '../../config/restaurant/cafe-furniture';
import { playCafeLoop } from '../room/cafe-anim';

/**
 * Every station, drawn from the machine's state (doc 45 §2.2, §4.5, §6.3).
 *
 * The room draws each station in the café art (`cafe-furniture.ts`,
 * `room/room-art.ts`) — a counter block with its appliance on top, or a
 * block of its own — and everything a station holds stands on that block's
 * TOP (`CAFE_SURFACE_LIFT` above the cell's middle); this layer prints the
 * station's always-on tag on the block's front ("Pan", "Board", "Plates" —
 * `station-tags.ts`, R23), and then, once a frame, what every station HOLDS
 * and how far along it is:
 *
 * - counters, passes, boards and stoves: the one token on them;
 * - a stove's vessel — a copper pot seen from the side, a black skillet in
 *   a steel rim with a long handle seen from above: two shapes and two
 *   colours, never one grey lump twice (R23) — then a flame while it cooks,
 *   **✓** in green (done), **!** in amber (the burn warning, flashing unless reduced motion) and
 *   smoke once burnt — an icon for every stage as well as a colour (§6.3:
 *   colour is never the only signal). Its three-arc ring is `prompts/`'s;
 * - a board: what is on it (its stroke notches are `prompts/`'s); the press: its fruit and ring, ✓ when a bottle
 *   is ready; the sink: the dirty stack, its count and the wash ring; a
 *   rack: its clean plates and their count; a crate: its ingredient, as
 *   a picture in its open top (a kitchen-only one, the steak, is its raw
 *   painted food) and as a word on its front;
 * - a crate an open order is waiting on (`crate-calls.ts`, owner playtest
 *   2026-11-13: "its hard to tell which crate the food we want is in"): a
 *   white order bubble bobbing over it with the ingredient inside, white
 *   corners round it and its word in gold — a shape and a bounce as well as
 *   a colour (§6.3), the same for every cook in a party;
 * - over every chef, what they carry, and the dirty-plate count;
 * - for the local chef, an outline on the station a press would hit
 *   (`facingTarget` — the same function the press uses) with its name, the
 *   reach on a press and a red cross when the machine refused it; and while
 *   they carry something, gold corners and an arrow on every station it goes
 *   to next, with that station's tag in gold (`where-it-goes.ts`, R23).
 *
 * Tables are NOT drawn here: what sits on them — served food, coins, the
 * dirty plates left behind — is R5's `customers/` layer, with the customers.
 *
 * Tokens are item textures where the registry has one (an apple is the bag's
 * apple, a finished juice is the Dream Juice bottle); published café sheets
 * cover the pan and plate vessels, while pots and a stew with no matching
 * dish remain primitives. A TIMED dish (a steak, hotcakes) is drawn here
 * too, raw, straight on the stove (#4264 item 3; in a pan on a day that has
 * one) and on its plate, in its band's colour (`doneness-look.ts`): the food
 * on the stove turns as it cooks, beside the ring's band arcs (`prompts/`). The station-specific prompt glyphs (↑↓, the
 * player's own interact glyph, the stove's three arcs, the board's notches)
 * are R13's `stations/prompts/`.
 *
 * Depths: a station's contents sort with its row (`districtPropDepth` of the
 * cell's bottom edge), so a chef standing behind a counter is drawn behind
 * the pot on it and one in front is drawn over it; what a chef carries rides
 * a notch above that chef; rings, glyphs and the outline are UI and sit on
 * top of everything that walks.
 */

const PX = ROOM_CELL_PX;
const R = BALANCE.restaurant;
const WASH_TICKS = Math.round(R.washSecondsPerPlate * R.tickHz);
const UI_DEPTH = DISTRICT_DEPTHS.stationLabel - 1;
/**
 * A station tag's type size, and the smallest a long word is set to fit its
 * block — 6 still rasters to 8 at the café's zoom 4 (`kitchen-text.ts`), so
 * in practice only a denser canvas ever shrinks one.
 */
const TAG_PX = KITCHEN_TEXT_PX.label;
const TAG_MIN_PX = 6;
const TAG_COLOUR = '#f4f1e4';
/** A tag on a station the held item goes to next (`where-it-goes.ts`). */
const TAG_LIT = '#ffd54f';
/** A token sits this far above the depth of the row it is on (above the static block). */
const ON_ROW = 0.001;
/** How far a station block's top stands above its own cell (a counter is 16×20: 4 px). */
const TOP_RISE = 4;

/** A crate's order bubble: the one bubble outline round a 14×12 box (its 12×10 inside), computed once. */
const CRATE_CALL_BUBBLE = bubbleOutline({ width: 14, height: 12 });

const COLOURS = {
    flame: 0xff8a2a,
    flameCore: 0xffd35a,
    board: 0xf2dfb4,
    knife: 0xcfd6dc,
    plate: 0xf7f7f2,
    plateEdge: 0x9aa0a6,
    dirty: 0xc9c2b0,
    grime: 0x7a5a36,
    pot: 0xc0703a,
    potRim: 0xf0a868,
    potEar: 0x6e3a1c,
    pan: 0x2b2b2e,
    panRim: 0xc3cad2,
    panHandle: 0x8b5a2b,
    stew: 0x9a5b2e,
    fried: 0xd98a2b,
    juice: 0xa05ac8,
    char: 0x222222,
    smoke: 0x9a9a9a,
    ringBack: 0x000000,
    cook: 0xffb347,
    wash: 0x7fd3ff,
    done: 0x5ad16a,
    warn: 0xffb020,
    target: 0xffffff,
    goes: 0xffd54f,
    goesEdge: 0x3a2a0a,
    bonk: 0xff4a4a,
    /** A crate an order is waiting on: the customers' order bubble's white and ink. */
    call: 0xffffff,
    callInk: 0x1a1008,
} as const;
/** The order bubble's "!" when a crate's ingredient has no picture yet. */
const CALL_MARK_COLOUR = '#ffb020';

/** i18n key of a station's name (`story.restaurant.station.*`). */
export function stationNameKey(kind: StationKind): string {
    return `story.restaurant.station.${kind}`;
}

/** A stable colour for an ingredient that has no texture yet (hash of its id). */
function fallbackColour(itemId: string | undefined): number {
    let h = 0;
    for (const ch of itemId ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 0x404040 + (h & 0x9f9f9f);
}

export class StationsView {
    private readonly crateIcons = new Map<number, Phaser.GameObjects.Image>();
    /** Crate cell → the texture its ingredient draws with, once it exists (read by the order bubble). */
    private readonly crateTextures = new Map<number, FoodArt>();
    /** Station index → a crate's word on its front: its ingredient. */
    private readonly crateTags = new Map<number, { text: Phaser.GameObjects.Text; colour: string }>();
    private readonly crateCalls: CrateCalls;
    /** One graphics per grid row, at that row's depth. */
    private readonly rows = new Map<number, Phaser.GameObjects.Graphics>();
    /** One per chef, at that chef's depth. */
    private readonly carried = new Map<number, Phaser.GameObjects.Graphics>();
    private readonly ui: Phaser.GameObjects.Graphics;
    private readonly images: ImagePool;
    private readonly counts: TextPool;
    private readonly glyphs: TextPool;
    private readonly nameLabel: Phaser.GameObjects.Text;
    /** Station index → its always-on tag on the block's front (R23). */
    private readonly tags = new Map<number, { text: Phaser.GameObjects.Text; tag: StationTag; colour: string }>();
    /** What the compact bar was last told the chef faces (told only on a change). */
    private announced: string | null = null;
    private lastBonk = -1;
    private bonkCell = -1;
    private bonkUntil = 0;
    private lastReach = -1;
    /** Steam wisps over cooking pots, reused frame to frame. */
    private readonly steamPool: Phaser.GameObjects.Sprite[] = [];
    private steamUsed = 0;

    constructor(private readonly ctx: KitchenLayerContext) {
        const { scene } = ctx;
        this.crateCalls = new CrateCalls(ctx.grid);
        this.ui = scene.add.graphics().setDepth(UI_DEPTH);
        this.images = new ImagePool(scene);
        this.counts = new TextPool(() => ctx.text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2 }));
        this.glyphs = new TextPool(() =>
            ctx.text(0, 0, '', KITCHEN_TEXT_PX.mark, { stroke: '#000000', strokeThickness: 2, fontStyle: 'bold' }),
        );
        this.nameLabel = ctx
            .text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2 })
            .setOrigin(0.5, 1)
            .setDepth(UI_DEPTH + 1)
            .setVisible(false);
    }

    /**
     * The tag on a station's front, made the first frame it has one and
     * re-worded when it changes (a pan carried off leaves "Stove"). It sorts
     * with the station's row, like the block it is printed on: a chef
     * standing in front covers it, and the outline's name label over the
     * block says the same thing then.
     */
    private drawTag(state: KitchenState, station: StationDef, at: number, lit: boolean): void {
        const tag = stationTag(state, station, at);
        const shown = this.tags.get(at);
        // On a phone a tag raised to a legible size is two or three cells
        // wide: "Plate rack" ran over "Plates" and the room's edge cut "Bin"
        // (#1341's review). The compact bar names the faced station instead.
        if (!tag || this.ctx.compact()) {
            shown?.text.setVisible(false);
            return;
        }
        const colour = lit ? TAG_LIT : TAG_COLOUR;
        if (shown?.tag === tag) {
            shown.text.setVisible(true);
            if (shown.colour !== colour) {
                shown.text.setColor(colour);
                shown.colour = colour;
            }
            return;
        }
        shown?.text.destroy();
        const { x } = this.centre(station.c);
        const bottom = (Math.floor(station.c / this.ctx.grid.w) + 1) * PX;
        const text = this.tagText(x, bottom + 0.5, this.ctx.storyText(stationTagKey(tag)))
            .setColor(colour)
            .setDepth(this.rowDepth(station.c) + ON_ROW * 3);
        this.tags.set(at, { text, tag, colour });
    }

    /**
     * A tag no wider than its block: three stoves stand side by side, so
     * "Pot Pan Pot" must not run together — and フライパン is five glyphs.
     * A long word is set smaller rather than spilling onto its neighbour.
     */
    private tagText(x: number, y: number, word: string): Phaser.GameObjects.Text {
        const style = { stroke: '#000000', strokeThickness: 2, color: TAG_COLOUR };
        let text = this.ctx.text(x, y, word, TAG_PX, style).setOrigin(0.5, 1);
        if (text.displayWidth > PX - 1) {
            const size = Math.max(TAG_MIN_PX, (TAG_PX * (PX - 1)) / text.displayWidth);
            text.destroy();
            text = this.ctx.text(x, y, word, size, style).setOrigin(0.5, 1);
        }
        return text;
    }

    // ─── once: each crate's ingredient ───

    /**
     * A crate's ingredient, placed the first frame its texture exists. A
     * kitchen-only ingredient has no item texture (the steak, the batter):
     * its crate shows the raw food the pan draws, so no crate of food is
     * ever an empty box (owner 2026-11-13: the steak's was).
     */
    private ensureCrateIcon(station: StationDef): void {
        if (this.crateIcons.has(station.c) || station.crate === '') return;
        const texture = this.crateTexture(station.crate);
        if (!texture) return;
        // In the crate's open top (the approved `crate_empty`, 16×18).
        const { x } = this.centre(station.c);
        const bottom = (Math.floor(station.c / this.ctx.grid.w) + 1) * PX;
        const icon = this.ctx.scene.add
            .image(x, bottom - CAFE_CRATE_ICON.rise, texture.key, texture.frame)
            .setDisplaySize(CAFE_CRATE_ICON.size, CAFE_CRATE_ICON.size)
            .setDepth(this.rowDepth(station.c) + ON_ROW);
        this.crateIcons.set(station.c, icon);
        this.crateTextures.set(station.c, texture);
    }

    /** The picture an ingredient's crate shows, or null until it is in the registry. */
    private crateTexture(itemId: string): FoodArt | null {
        const texture = itemTexture(itemId);
        if (texture) return this.ctx.scene.textures.exists(texture) ? { key: texture } : null;
        const timed = timedDishIn('pan', [ingredientKey(itemId, [])]);
        return timed ? foodTexture(this.ctx.scene, timed.id, -1) : null;
    }

    /**
     * A crate's word on its front: what is in it (owner 2026-11-13), made
     * once — a crate's ingredient is fixed for the grid's life — and turned
     * gold while an order waits on it. A name too wide for one line at the
     * smallest tag size breaks at its last space and hangs its second line
     * just under the block ("Oran" over "Berry"): the crates stand in a row,
     * so one line would run into the next crate's word. An empty crate says
     * nothing; on a phone the compact bar names the faced crate instead.
     */
    private drawCrateTag(station: StationDef, at: number, lit: boolean): void {
        const shown = this.crateTags.get(at);
        if (station.crate === '' || this.ctx.compact()) {
            shown?.text.setVisible(false);
            return;
        }
        const colour = lit ? TAG_LIT : TAG_COLOUR;
        if (shown) {
            if (!shown.text.visible) shown.text.setVisible(true);
            if (shown.colour !== colour) {
                shown.text.setColor(colour);
                shown.colour = colour;
            }
            return;
        }
        const { x } = this.centre(station.c);
        const bottom = (Math.floor(station.c / this.ctx.grid.w) + 1) * PX;
        const name = ingredientNameText(station.crate, this.ctx.storyText);
        let text = this.tagText(x, bottom + 0.5, name);
        const space = name.lastIndexOf(' ');
        if (text.displayWidth > PX - 1 && space > 0) {
            text.destroy();
            const lines = `${name.slice(0, space)}\n${name.slice(space + 1)}`;
            const style = { stroke: '#000000', strokeThickness: 2, color: TAG_COLOUR, align: 'center' };
            text = this.ctx.text(x, bottom, lines, TAG_PX, style).setOrigin(0.5, 0.5);
            const widest = text.displayWidth;
            if (widest > PX - 1) {
                const size = Math.max(TAG_MIN_PX, (TAG_PX * (PX - 1)) / widest);
                text.destroy();
                text = this.ctx.text(x, bottom, lines, size, style).setOrigin(0.5, 0.5);
            }
        }
        text.setColor(colour).setDepth(this.rowDepth(station.c) + ON_ROW * 3);
        this.crateTags.set(at, { text, colour });
    }

    // ─── every frame ───

    render(
        state: KitchenState,
        prev: KitchenState,
        alpha: number,
        target: number,
        reach: number | null,
        /**
         * Where the labels over a station start, when something already
         * stands atop it there: a doneness gauge's chip (`prompts/`). The
         * faced station's name then goes over the chip, not under it.
         */
        labelsAbove?: (cell: number) => number | null,
        /** The station under the mouse, which a click would use (`KitchenPointer.hover`); -1 for none. */
        hover = -1,
    ): void {
        for (const g of this.rows.values()) g.clear();
        for (const g of this.carried.values()) g.clear();
        this.ui.clear();
        this.images.begin();
        this.counts.begin();
        this.glyphs.begin();
        this.steamUsed = 0;

        const grid = this.ctx.grid;
        const lit = new Set(whereItGoes(state, grid, this.ctx.self));
        // Worked out once per applied tick, into arrays it reuses (`crate-calls.ts`).
        const called = this.crateCalls.update(state);
        grid.stations.forEach((station, at) => {
            this.drawStation(state, station, at);
            if (station.kind === 'crate') this.drawCrateTag(station, at, called[at] === true);
            else this.drawTag(state, station, at, lit.has(station.c));
        });
        this.drawWhereItGoes(lit, target);
        this.drawCrateCalls(called, target);
        state.chefs.forEach((chef, index) => this.drawCarried(state, prev, alpha, index));
        this.drawTarget(state, target, reach, labelsAbove?.(target) ?? null);
        this.drawHover(state, hover, target);

        this.images.end();
        this.counts.end();
        this.glyphs.end();
        for (let i = this.steamUsed; i < this.steamPool.length; i++) {
            if (this.steamPool[i].visible) this.steamPool[i].setVisible(false);
        }
    }

    private drawStation(state: KitchenState, station: StationDef, at: number): void {
        const cell = state.cells[at];
        if (!cell) return;
        const { x, y } = this.surface(station.c);
        const depth = this.rowDepth(station.c) + ON_ROW;
        const g = this.rowGraphics(station.c);
        switch (station.kind) {
            case 'crate':
                this.ensureCrateIcon(station);
                return;
            case 'counter':
            case 'pass':
                this.drawHeldOn(state, cell.holds[0], x, y, depth, g);
                return;
            case 'board':
                // The chop's notches are R13's `prompts/` (strokes are counted, §16.2).
                this.drawHeldOn(state, cell.holds[0], x, y - 1, depth, g);
                return;
            case 'stove':
                this.drawStove(state, cell.holds[0], x, y, depth, g);
                return;
            case 'press': {
                const n = cell.holds.length;
                cell.holds.forEach((id, i) => this.drawToken(state, state.items[id], x - (n - 1) * 2.5 + i * 5, y - 1, 6, depth, g));
                if (n > 0) {
                    const total = cookTicks('press', n);
                    if (cell.progress >= total) this.glyph('✓', x, y - 7, COLOURS.done);
                    else this.ring(x, y, cell.progress / total, COLOURS.cook);
                }
                return;
            }
            case 'sink':
                if (cell.count > 0) {
                    this.drawDirty(g, x, y + 1, cell.count, depth);
                    if (cell.count > 1) this.count(`×${cell.count}`, x + 5, y - 4);
                    if (cell.progress > 0) this.ring(x, y, cell.progress / WASH_TICKS, COLOURS.wash);
                }
                return;
            case 'rack':
                if (cell.count > 1) {
                    if (!this.drawCafePlate(CAFE_VESSEL_ART.plateStack, x, y + 2, depth)) {
                        for (let i = 0; i < Math.min(cell.count, 4); i++) {
                            if (!this.drawCafePlate(CAFE_VESSEL_ART.plateClean, x, y + 4 - i * 2, depth)) {
                                this.drawPlate(g, x, y + 4 - i * 2, 10);
                            }
                        }
                    }
                } else if (cell.count > 0 && !this.drawCafePlate(CAFE_VESSEL_ART.plateClean, x, y + 4, depth)) {
                    this.drawPlate(g, x, y + 4, 10);
                }
                // Top right: the block's front is the tag's.
                if (cell.count > 0) this.count(`×${cell.count}`, x + 5, y - 4);
                return;
            case 'bin':
            case 'table':
                return;
        }
    }

    private drawStove(
        state: KitchenState,
        id: number | undefined,
        x: number,
        y: number,
        depth: number,
        g: Phaser.GameObjects.Graphics,
    ): void {
        const vessel = id === undefined ? undefined : state.items[id];
        if (!vessel) return;
        const stage = vesselStage(state, vessel);
        if (stage === 'cooking' || stage === 'done' || stage === 'warning') this.drawFlame(g, x, y + 6, state.tick);
        // A steak straight on the stove (#4264 item 3): the food itself, in its band's colour, where a pan's would sit.
        const griddle = griddleDish(vessel);
        if (griddle && DONENESS_LOOKS[griddle]) this.drawFood(griddle, vesselBand(state, vessel) ?? -1, x, y - 0.5, 12 * 0.8, depth);
        else this.drawToken(state, vessel, x, y, 12, depth, g);
        // Steam off a pot while it cooks (the concept's missing animation).
        if (vessel.kind === 'pot' && (stage === 'cooking' || stage === 'done')) this.steam(x, y - 9, depth);
        // The ring — cooking, the done window, the warning — is R13's `prompts/` (§16.2).
        // A timed dish's ✓ and ! are its doneness chip's, which stands where they would.
        const timed = stage !== 'burnt' && DONENESS_LOOKS[vesselTimer(state, vessel)?.dish ?? ''] !== undefined;
        if (timed) return;
        switch (stage) {
            case 'cooking':
                return;
            case 'done':
                this.glyph('✓', x, y - 7, COLOURS.done);
                return;
            case 'warning': {
                // Flashes on the machine's clock; a steady amber under reduced motion.
                const on = this.ctx.reducedMotion || Math.floor(state.tick / 4) % 2 === 0;
                if (on) this.glyph('!', x, y - 7, COLOURS.warn);
                return;
            }
            case 'burnt':
                this.drawSmoke(g, x, y - 5, state.tick);
                return;
            case 'empty':
                return;
        }
    }

    /** What a chef carries, a notch above that chef, and the dirty stack's count. */
    private drawCarried(state: KitchenState, prev: KitchenState, alpha: number, index: number): void {
        const to = state.chefs[index];
        const item = to ? state.items[to.held] : undefined;
        if (!to || !item) return;
        const units = chefAt(prev.chefs[index] ?? to, to, alpha);
        const at = unitsToWorld(units.x, units.y);
        const depth = districtActorDepth(at.y + WALKER_FEET_DY) + 0.004;
        let g = this.carried.get(index);
        if (!g) {
            g = this.ctx.scene.add.graphics();
            this.carried.set(index, g);
        }
        if (g.depth !== depth) g.setDepth(depth);
        const x = at.x;
        const y = at.y - 12;
        if (item.kind === 'dirty') {
            this.drawDirty(g, x, y, item.count ?? 1, depth);
            if ((item.count ?? 1) > 1) this.count(`×${item.count}`, x + 6, y + 6);
            return;
        }
        this.drawToken(state, item, x, y, 11, depth, g);
    }

    /** The outline on what a press would hit, its name, the reach and the bonk. */
    private drawTarget(state: KitchenState, target: number, reach: number | null, labelBottom: number | null): void {
        const grid = this.ctx.grid;
        const now = this.ctx.scene.time.now;
        const self = state.chefs[this.ctx.self];
        if (reach !== null) {
            this.lastReach = reach;
            this.playReach(reach);
        }
        if (self) {
            if (this.lastBonk >= 0 && self.bonk > this.lastBonk) {
                this.bonkCell = this.lastReach >= 0 ? this.lastReach : target;
                this.bonkUntil = now + 300;
            }
            this.lastBonk = self.bonk;
        }

        const live = state.phase !== 'ended' && state.phase !== 'countdown';
        const compact = this.ctx.compact();
        let facing: string | null = null;
        if (live && target >= 0 && isStationCell(grid, target)) {
            const x = (target % grid.w) * PX;
            const y = Math.floor(target / grid.w) * PX;
            this.ui.lineStyle(1, COLOURS.target, 0.95);
            this.corners(x, y);
            const at = grid.stationAt[target];
            facing = this.stationName(state, grid.stations[at], at);
            // Over the block's top, which stands `TOP_RISE` above its cell —
            // except on a phone, where the label would cover the chef at the
            // block and its neighbours' art: the compact bar says it there.
            // Over a doneness chip when the block carries one.
            this.nameLabel
                .setText(facing)
                .setPosition(x + PX / 2, labelBottom ?? y - TOP_RISE - 1)
                .setVisible(!compact);
        } else {
            this.nameLabel.setVisible(false);
        }
        const announced = compact ? facing : null;
        if (announced !== this.announced) {
            this.announced = announced;
            this.ctx.announceFacing(announced);
        }

        if (now < this.bonkUntil && this.bonkCell >= 0) {
            const { x, y } = this.surface(this.bonkCell);
            this.ui.lineStyle(2, COLOURS.bonk, 1);
            this.ui.lineBetween(x - 4, y - 4, x + 4, y + 4).lineBetween(x + 4, y - 4, x - 4, y + 4);
        }
    }

    /**
     * The station a click would use (owner 2026-11-26, click to walk): the
     * faced station's own corners, fainter, so the mouse shows what it is on
     * before the press. The faced station already has them at full strength.
     */
    private drawHover(state: KitchenState, hover: number, target: number): void {
        const grid = this.ctx.grid;
        if (hover < 0 || hover === target || !isStationCell(grid, hover)) return;
        if (state.phase === 'ended' || state.phase === 'countdown') return;
        this.ui.lineStyle(1, COLOURS.target, 0.5);
        this.corners((hover % grid.w) * PX, Math.floor(hover / grid.w) * PX);
    }

    /**
     * Where the held item goes next (R23): gold corners and a gold arrow
     * bobbing over each such station — the arrow only where the chef is not
     * already facing it, since that one has the outline and its prompt. The
     * arrow is a shape AND a colour (§6.3); under reduced motion it holds still.
     */
    private drawWhereItGoes(lit: ReadonlySet<number>, target: number): void {
        if (lit.size === 0) return;
        const w = this.ctx.grid.w;
        const t = this.ctx.scene.time.now;
        const still = this.ctx.reducedMotion;
        const alpha = still ? 1 : 0.65 + 0.35 * Math.sin(t / 220);
        const bob = still ? 0 : Math.round(Math.sin(t / 180) * 1.5);
        for (const c of lit) {
            const x = (c % w) * PX;
            const y = Math.floor(c / w) * PX;
            this.ui.lineStyle(1, COLOURS.goes, alpha);
            this.corners(x, y);
            if (c === target) continue;
            const cx = x + PX / 2;
            const tip = y - TOP_RISE - 2 + bob;
            this.ui.fillStyle(COLOURS.goesEdge, 1).fillTriangle(cx - 4, tip - 5, cx + 4, tip - 5, cx, tip + 0.5);
            this.ui.fillStyle(COLOURS.goes, 1).fillTriangle(cx - 3, tip - 4.5, cx + 3, tip - 4.5, cx, tip - 0.5);
        }
    }

    /**
     * The crates an open order is waiting on (`crate-calls.ts`): white
     * corners pulsing round the block and, over it, a white order bubble —
     * the customers' own — with the ingredient inside, bobbing. The faced
     * crate keeps its corners but not the bubble: its prompt says the same
     * thing there. Under reduced motion nothing pulses or bobs. Nothing here
     * allocates: the flags are the cached array, the pictures the pool's.
     */
    private drawCrateCalls(called: readonly boolean[], target: number): void {
        const stations = this.ctx.grid.stations;
        const w = this.ctx.grid.w;
        const still = this.ctx.reducedMotion;
        const t = this.ctx.scene.time.now;
        const alpha = still ? 1 : 0.7 + 0.3 * Math.sin(t / 220);
        const bob = still ? 0 : Math.round(Math.sin(t / 160) * 1.5);
        const ui = this.ui;
        for (let at = 0; at < stations.length; at++) {
            if (!called[at]) continue;
            const c = stations[at].c;
            const x = (c % w) * PX;
            const y = Math.floor(c / w) * PX;
            ui.lineStyle(1, COLOURS.call, alpha);
            this.corners(x, y);
            if (c === target) continue;
            // The bubble: the game's one bubble outline (`bubble-outline.ts`),
            // a 14×12 box, its tail's tip on the crate's top.
            const cx = Math.round(x + PX / 2);
            const tip = Math.round(y - TOP_RISE - 1 + bob);
            paintBubbleOutline(ui, CRATE_CALL_BUBBLE, [COLOURS.callInk, COLOURS.call], 1, cx, tip);
            const middle = tip + CRATE_CALL_BUBBLE.box.y + CRATE_CALL_BUBBLE.box.h / 2;
            const texture = this.crateTextures.get(c);
            if (texture) this.images.takeSized(texture.key, cx, middle, 8, 8, UI_DEPTH + 0.5, 0.5, 0.5, texture.frame);
            else this.glyphs.take('!', cx, middle + 5, UI_DEPTH + 1, CALL_MARK_COLOUR);
        }
    }

    /** The immediate answer to a press, before the machine has had its say (§3.5). */
    private playReach(cell: number): void {
        const { x, y } = this.surface(cell);
        const ring = this.ctx.scene.add.circle(x, y, 4).setStrokeStyle(1.5, COLOURS.target, 1).setDepth(UI_DEPTH);
        if (this.ctx.reducedMotion) {
            this.ctx.scene.time.delayedCall(150, () => ring.destroy());
            return;
        }
        this.ctx.scene.tweens.add({
            targets: ring,
            radius: 10,
            alpha: 0,
            duration: 180,
            ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
        });
    }

    private stationName(state: KitchenState, station: StationDef, at: number): string {
        if (station.kind === 'crate' && station.crate !== '') {
            const item = ingredientNameText(station.crate, this.ctx.storyText);
            return this.ctx.storyText('story.restaurant.station.crateOf', { item });
        }
        // The front's "Pan" is behind the chef standing at it; the name over the block says it too.
        const tag = stationTag(state, station, at);
        if (station.kind === 'stove' && tag !== 'stove' && tag) {
            return this.ctx.storyText('story.restaurant.station.stoveOf', { vessel: this.ctx.storyText(stationTagKey(tag)) });
        }
        return this.ctx.storyText(stationNameKey(station.kind));
    }

    // ─── tokens ───

    private drawHeldOn(
        state: KitchenState,
        id: number | undefined,
        x: number,
        y: number,
        depth: number,
        g: Phaser.GameObjects.Graphics,
    ): void {
        if (id === undefined) return;
        const item = state.items[id];
        if (item?.kind === 'dirty') this.drawDirty(g, x, y, item.count ?? 1, depth);
        else this.drawToken(state, item, x, y, 11, depth, g);
    }

    /**
     * One token, `size` px across. Primitives go on `g` (the row's or the
     * chef's graphics); textures go in the image pool just above `depth`.
     */
    private drawToken(
        state: KitchenState,
        item: KitchenItem | undefined,
        x: number,
        y: number,
        size: number,
        depth: number,
        g: Phaser.GameObjects.Graphics,
    ): void {
        if (!item) return;
        switch (item.kind) {
            case 'ing': {
                const timed = timedDishIn('pan', [ingredientKey(item.itemId ?? '', item.via ?? [])]);
                if (timed && DONENESS_LOOKS[timed.id]) {
                    this.drawFood(timed.id, -1, x, y, size, depth);
                    return;
                }
                const chopped = (item.via ?? []).includes('chop');
                // Chopped: slices on a cream underlay, a little smaller — the
                // raw fruit and its slices must never look alike (§6.3).
                if (chopped) g.fillStyle(COLOURS.board, 1).fillEllipse(x, y + size * 0.25, size * 0.95, size * 0.45);
                this.picture(state, item, x, y - (chopped ? 1 : 0), chopped ? size * 0.75 : size, depth, g);
                return;
            }
            case 'plate': {
                if (!this.drawCafePlate(CAFE_VESSEL_ART.plateClean, x, y + size * 0.2, depth)) {
                    this.drawPlate(g, x, y + size * 0.2, size * 1.1);
                }
                const inside = item.contents ?? [];
                const spots = inside.length === 1 ? [[0, 0]] : [[-3, -1], [3, -1], [0, -3]];
                inside.slice(0, 3).forEach((id, i) => {
                    const [ox, oy] = spots[i];
                    this.drawToken(state, state.items[id], x + ox, y + oy, size * 0.6, depth + 0.0002, g);
                });
                return;
            }
            case 'mix':
            case 'bottle': {
                if (item.kind === 'mix' && item.done !== undefined) {
                    const keys = (item.contents ?? []).map(id => ingredientKey(state.items[id]?.itemId ?? '', state.items[id]?.via ?? []));
                    const timed = timedDishIn(item.vessel ?? 'pan', keys);
                    if (timed && DONENESS_LOOKS[timed.id]) {
                        this.drawFood(timed.id, item.done, x, y, size, depth);
                        return;
                    }
                }
                const texture = tokenTexture(state, item);
                if (texture && this.ctx.scene.textures.exists(texture)) {
                    this.images.take(texture, x, y, size, depth + 0.0001);
                    return;
                }
                if (item.kind === 'bottle') {
                    g.fillStyle(COLOURS.juice, 1).fillRoundedRect(x - size * 0.2, y - size * 0.4, size * 0.4, size * 0.8, 1.5);
                } else {
                    g.fillStyle(item.vessel === 'pan' ? COLOURS.fried : COLOURS.stew, 1).fillEllipse(x, y, size * 0.8, size * 0.5);
                }
                return;
            }
            case 'pot':
            case 'pan': {
                const burnt = item.burnt === true;
                const filled = (item.contents ?? []).length > 0;
                if (item.kind === 'pot' && !burnt && this.drawCafeVessel(CAFE_VESSEL_ART.pot, x, y, depth)) {
                    // The approved copper stock pot; what is in it shows as pips over its rim.
                } else if (item.kind === 'pot') {
                    // Side on and copper: ears, a rim, a deep body.
                    g.fillStyle(COLOURS.potEar, 1).fillRect(x - 7.5, y - 2, 2.5, 2).fillRect(x + 5, y - 2, 2.5, 2);
                    g.fillStyle(burnt ? COLOURS.char : COLOURS.pot, 1).fillRoundedRect(x - 5, y - 3, 10, 8, 2);
                    g.fillStyle(burnt ? COLOURS.char : COLOURS.potRim, 1).fillRect(x - 6, y - 4, 12, 1.5);
                    if (filled && !burnt) g.fillStyle(COLOURS.stew, 1).fillRect(x - 4, y - 2.5, 8, 1.5);
                } else if (!burnt && this.drawCafeVessel(CAFE_VESSEL_ART.pan, x, y, depth)) {
                    // The published pan is the vessel body. Ingredient pips below
                    // the rim still distinguish an empty pan from a loaded one.
                } else {
                    // From above and black, in a steel rim, its long wooden handle out to the right.
                    g.fillStyle(COLOURS.panHandle, 1).fillRect(x + 4, y - 0.75, 5.5, 1.75);
                    g.fillStyle(COLOURS.panRim, 1).fillCircle(x, y, 5.5);
                    g.fillStyle(burnt ? COLOURS.char : COLOURS.pan, 1).fillCircle(x, y, 4.25);
                    if (filled && !burnt) g.fillStyle(COLOURS.fried, 1).fillCircle(x, y, 2.5);
                }
                // A timed dish: the food itself, in the colour of its band now.
                const timer = filled ? vesselTimer(state, item) : null;
                if (timer && DONENESS_LOOKS[timer.dish]) {
                    this.drawFood(timer.dish, vesselBand(state, item) ?? -1, x, y - 0.5, size * 0.8, depth);
                    return;
                }
                // What is in it, as tiny pips above the rim — so a pot with two
                // of its three berries reads differently from a full one.
                (item.contents ?? []).forEach((id, i) => {
                    const inner = state.items[id];
                    g.fillStyle(fallbackColour(inner?.itemId), 1).fillCircle(x - 3 + i * 3, y - 5, 1);
                });
                return;
            }
            case 'dirty':
                this.drawDirty(g, x, y, item.count ?? 1, depth);
                return;
        }
    }

    /**
     * A timed dish at a doneness band (-1 raw, 0–2 the dish's bands, 3
     * burnt): the café atlas's frame for it, or while that is not in, the
     * painting `food-art.ts` makes from `DONENESS_LOOKS` (`foodTexture`,
     * shared with the doneness gauge's chip). Drawn through the image pool,
     * so it sorts ABOVE the published pan and plate sprites it sits in, as a
     * textured token does.
     */
    private drawFood(dishId: string, band: number, x: number, y: number, size: number, depth: number): void {
        const art = foodTexture(this.ctx.scene, dishId, band);
        if (art) this.images.takeSized(art.key, x, y, size, size, depth + 0.0003, 0.5, 0.5, art.frame);
    }

    /** An ingredient's texture, or a coloured dot until it lands. */
    private picture(
        state: KitchenState,
        item: KitchenItem,
        x: number,
        y: number,
        size: number,
        depth: number,
        g: Phaser.GameObjects.Graphics,
    ): void {
        const texture = tokenTexture(state, item);
        if (texture && this.ctx.scene.textures.exists(texture)) {
            this.images.take(texture, x, y, size, depth + 0.0001);
            return;
        }
        g.fillStyle(fallbackColour(item.itemId), 1).fillCircle(x, y, size * 0.35);
    }

    /** A café vessel or plate from the atlas, at its own size; false while the atlas is not in. */
    private drawCafeVessel(art: CafeFrame, x: number, y: number, depth: number): boolean {
        if (!this.ctx.scene.textures.exists(CAFE_ATLAS.key)) return false;
        this.images.takeSized(CAFE_ATLAS.key, x, y, art.w, art.h, depth + 0.0001, 0.5, 0.5, art.frame);
        return true;
    }

    private drawCafePlate(art: CafeFrame, x: number, y: number, depth: number): boolean {
        return this.drawCafeVessel(art, x, y, depth);
    }

    /** One wisp of steam, looping, pooled like the tokens. */
    private steam(x: number, y: number, depth: number): void {
        if (!this.ctx.scene.textures.exists(CAFE_ATLAS.key)) return;
        let sprite = this.steamPool[this.steamUsed];
        if (!sprite) {
            sprite = this.ctx.scene.add.sprite(x, y, CAFE_ATLAS.key, CAFE_STEAM_FRAMES[0]);
            playCafeLoop(this.ctx.scene, sprite, CAFE_STEAM_FRAMES, CAFE_STEAM_FPS, this.steamPool.length);
            this.steamPool.push(sprite);
        }
        this.steamUsed += 1;
        sprite.setPosition(x, y).setVisible(true);
        if (sprite.depth !== depth + 0.0004) sprite.setDepth(depth + 0.0004);
    }

    private drawPlate(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number): void {
        g.fillStyle(COLOURS.plate, 1).fillEllipse(x, y, w, w * 0.5);
        g.lineStyle(1, COLOURS.plateEdge, 1).strokeEllipse(x, y, w, w * 0.5);
    }

    private drawDirty(
        g: Phaser.GameObjects.Graphics,
        x: number,
        y: number,
        count: number,
        depth?: number,
    ): void {
        if (depth !== undefined && this.ctx.scene.textures.exists(CAFE_ATLAS.key)) {
            const art = CAFE_VESSEL_ART.plateDirty;
            for (let i = 0; i < Math.min(count, 4); i++) {
                this.images.takeSized(CAFE_ATLAS.key, x, y + 2 - i * 1.5, art.w, art.h, depth + 0.0001 + i * 0.00001, 0.5, 0.5, art.frame);
            }
            return;
        }
        for (let i = 0; i < Math.min(count, 4); i++) {
            const py = y + 2 - i * 1.5;
            g.fillStyle(COLOURS.dirty, 1).fillEllipse(x, py, 11, 5);
            g.lineStyle(1, COLOURS.plateEdge, 1).strokeEllipse(x, py, 11, 5);
        }
        const top = y + 2 - (Math.min(count, 4) - 1) * 1.5;
        g.fillStyle(COLOURS.grime, 1).fillCircle(x - 2, top, 1).fillCircle(x + 2, top - 0.5, 0.8);
    }

    private drawFlame(g: Phaser.GameObjects.Graphics, x: number, y: number, tick: number): void {
        const flicker = this.ctx.reducedMotion ? 0 : (tick % 3) - 1;
        g.fillStyle(COLOURS.flame, 1).fillTriangle(x - 5, y, x - 3, y - 4 - flicker, x - 1, y);
        g.fillTriangle(x + 1, y, x + 3, y - 4 + flicker, x + 5, y);
        g.fillStyle(COLOURS.flameCore, 1).fillTriangle(x - 4, y, x - 3, y - 2, x - 2, y).fillTriangle(x + 2, y, x + 3, y - 2, x + 4, y);
    }

    private drawSmoke(g: Phaser.GameObjects.Graphics, x: number, y: number, tick: number): void {
        const drift = this.ctx.reducedMotion ? 0 : (tick % 20) / 10;
        g.fillStyle(COLOURS.smoke, 0.85).fillCircle(x - 2, y - drift, 2.5).fillCircle(x + 2, y - 2 - drift, 2);
        g.fillStyle(COLOURS.smoke, 0.6).fillCircle(x, y - 4 - drift, 1.8);
    }

    // ─── UI bits ───

    /** A progress ring round a cell: a dark track, then `fraction` of it filled from the top. */
    private ring(x: number, y: number, fraction: number, colour: number): void {
        const f = Math.min(1, Math.max(0, fraction));
        const r = 7;
        this.ui.lineStyle(2, COLOURS.ringBack, 0.45).strokeCircle(x, y, r);
        if (f <= 0) return;
        const start = -Math.PI / 2;
        this.ui.lineStyle(2, colour, 1).beginPath().arc(x, y, r, start, start + f * Math.PI * 2).strokePath();
    }

    private glyph(text: string, x: number, y: number, colour: number): void {
        this.glyphs.take(text, x, y, UI_DEPTH + 1, `#${colour.toString(16).padStart(6, '0')}`);
    }

    private count(text: string, x: number, y: number): void {
        // The plates and the dirty stack still show; their "×4" at Glance's
        // zoom spread over the stations beside them.
        if (this.ctx.glance()) return;
        this.counts.take(text, x, y, UI_DEPTH + 1);
    }

    private corners(x: number, y: number): void {
        const l = 4;
        const x1 = x + PX;
        const y1 = y + PX;
        this.ui
            .lineBetween(x, y, x + l, y).lineBetween(x, y, x, y + l)
            .lineBetween(x1, y, x1 - l, y).lineBetween(x1, y, x1, y + l)
            .lineBetween(x, y1, x + l, y1).lineBetween(x, y1, x, y1 - l)
            .lineBetween(x1, y1, x1 - l, y1).lineBetween(x1, y1, x1, y1 - l);
    }

    // ─── geometry ───

    private centre(c: number): { x: number; y: number } {
        const w = this.ctx.grid.w;
        return { x: (c % w) * PX + PX / 2, y: Math.floor(c / w) * PX + PX / 2 };
    }

    /** The middle of a station block's TOP, where what it holds stands. */
    private surface(c: number): { x: number; y: number } {
        const { x, y } = this.centre(c);
        return { x, y: y - CAFE_SURFACE_LIFT };
    }

    /** A station's contents sort with the row it stands on — its bottom edge is its feet. */
    private rowDepth(c: number): number {
        return districtPropDepth((Math.floor(c / this.ctx.grid.w) + 1) * PX);
    }

    private rowGraphics(c: number): Phaser.GameObjects.Graphics {
        const row = Math.floor(c / this.ctx.grid.w);
        let g = this.rows.get(row);
        if (!g) {
            g = this.ctx.scene.add.graphics().setDepth(this.rowDepth(c) + ON_ROW * 0.5);
            this.rows.set(row, g);
        }
        return g;
    }

    destroy(): void {
        if (this.announced !== null) this.ctx.announceFacing(null);
        this.ui.destroy();
        this.nameLabel.destroy();
        for (const { text } of this.tags.values()) text.destroy();
        this.tags.clear();
        for (const icon of this.crateIcons.values()) icon.destroy();
        for (const { text } of this.crateTags.values()) text.destroy();
        this.crateTags.clear();
        this.crateTextures.clear();
        for (const g of this.rows.values()) g.destroy();
        for (const g of this.carried.values()) g.destroy();
        this.crateIcons.clear();
        this.rows.clear();
        this.carried.clear();
        this.images.destroy();
        this.counts.destroy();
        this.glyphs.destroy();
        for (const sprite of this.steamPool) sprite.destroy();
        this.steamPool.length = 0;
    }
}
