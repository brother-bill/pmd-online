import type Phaser from 'phaser';
import type { DistrictObject, MapPoint } from './district-map';
import { WALKER_FEET_DY, districtPropDepth } from './district-plumbing';

/**
 * Spinda's Café, from OUTSIDE (doc 45 §5.2) — the v1 facade.
 *
 * The `ClubMarquee` idiom: Phaser shapes and crisp world text, no image, so a
 * door on the Guild Grounds costs no art and no fetch. A two-storey café
 * front standing on the Spinda station's anchor — a roof with a chimney, a
 * cream-and-red striped awning, a hanging sign with the café's name and
 * Spinda's spiral painted on it, two windows either side of the door, a
 * spill of warm light onto the lawn — and a chalk menu board over the door
 * naming today's special.
 *
 * The doc drew that board as an A-frame on the grass. The grass here is PMDO's
 * picnic ground — a painted jar right of the door, townsfolk left of it, the
 * stump tables below — and an A-frame wide enough for "Lum Cure-All Soup" at
 * a legible size stood on one of them wherever it went, so the board went up
 * on the wall, between the awning and the door, where a café's menu is anyway.
 *
 * It is the painted facade's STAND-IN (doc 45 §5.4): the operator's
 * `feature/district/restaurant-facade.png` replaces the shapes here when it
 * lands, and nothing outside this file has to know which one is drawn.
 *
 * ## Open, shut and busy
 *
 * - **Shut** (the town has not remembered the café — doc 19's fiction): the
 *   windows are dark, the door is closed, there is no special on the board
 *   and no light on the grass. Spinda stands at the door tinted out
 *   (`forgottenAs: 'gray'`), so the place reads as closed rather than absent.
 * - **Open**: lit windows, an open door with light spilling out of it, and
 *   the menu board.
 * - **Busy** (any party member's presence is `restaurant`): the chimney
 *   smokes — a soft puff every few seconds, or one still wisp under reduced
 *   motion — and a banner over the roof says how many are inside, so friends
 *   in the grounds can see where everybody went (§1.1).
 *
 * ## Nothing here is solid
 *
 * For exactly the reason `club-marquee.ts` gives: the map's colliders stay
 * the map's, so `station-reach.ts` stays honest about what is solid outdoors.
 * The building backs into the tree line, so the only ground it overlaps is
 * the strip of lawn under its front — and a walker who wanders in behind it
 * is faded through (`standsBehindFacade`), never walled off.
 *
 * ## Depth
 *
 * One prop standing on `baseY` in the districts' y-sort (W8), like the
 * marquee: a player on the lawn draws in front of it, a player behind it
 * draws behind it.
 */

export const RESTAURANT_FACADE = {
    /** The front's ground line, px below the anchor (Spinda's post, in the doorway). */
    baseDy: 2,
    /** Half-width after doc 48 added a second door on the right. */
    halfWidth: 56,
    /** Ground floor: from the ground line up to the eaves (room for the menu board over the door). */
    wallHeight: 48,
    /** The roof, overhanging the wall a little either side. */
    roofHeight: 24,
    roofOverhang: 4,
    /** The chimney, on the roof's right shoulder (x offset from the anchor). */
    chimneyDx: 26,
    chimneyWidth: 8,
    chimneyHeight: 14,
    /** The awning over the whole frontage. */
    awningHeight: 7,
    awningStripes: 8,
    /** The original door, the 3D door to its right, and two windows. */
    doorWidth: 20,
    doorHeight: 26,
    cafe3dDoorDx: 24,
    windowLeftDx: -38,
    windowRightDx: 46,
    windowWidth: 16,
    windowHeight: 12,
    /** Window sill above the ground line. */
    windowDy: 12,
    /** The sign board hanging on the roof's face, over the awning. */
    signWidth: 70,
    signHeight: 12,
    signDy: 8,
    /** Sign text size in world px (the districts' crisp-text scale, as the marquee's). */
    signSizeWorldPx: 8,
    /**
     * The widest the name may letter, world px: the board right of the
     * spiral. A longer name (R18: the player's own, up to 24 characters) is
     * squeezed to it rather than painted past the board's edge.
     */
    signTextMaxWidth: 56,
    /** Spinda's spiral, painted on the sign's left end. */
    spiralRadius: 4,
    /** The chalk menu board on the wall, under the awning's lip and over the door. */
    boardInset: 4,
    boardGap: 3,
    boardHeight: 10,
    boardSizeWorldPx: 6,
    /** The warm pool on the grass in front of the open door. */
    poolDy: 8,
    poolWidth: 48,
    poolHeight: 14,
    poolAlpha: 0.22,
    /** The "N inside" banner over the roof while the kitchen is busy. */
    busyDy: 6,
    busySizeWorldPx: 6,
    /** Smoke: one puff per period, three in the air, each rising this far. */
    smokePeriodMs: 2400,
    smokePuffs: 3,
    smokeRise: 20,
    smokeRadius: 3.5,
    smokeAlpha: 0.45,

    wallColour: 0xefdcb6,
    wallShadeColour: 0xc9ad84,
    roofColour: 0x7b4a2d,
    roofEdgeColour: 0x4f2d1a,
    chimneyColour: 0x8b6a55,
    /** Spinda's two colours: the awning's stripes and the sign. */
    creamColour: 0xf6ead0,
    redColour: 0xc8423a,
    signColour: 0x5a3521,
    signTextColour: '#fff3d6',
    doorColour: 0x4a2c1c,
    doorwayLitColour: 0xffcf7a,
    windowLitColour: 0xffd98a,
    windowDarkColour: 0x2b3440,
    frameColour: 0x5a3521,
    boardColour: 0x3a2a1e,
    boardTextColour: '#fff3d6',
    busyTextColour: '#ffd54f',
    smokeColour: 0xe8e8ec,

    /** Opacity while the walker stands behind the building, and the step toward it. */
    occludedAlpha: 0.5,
    occludeStep: 0.08,
} as const;

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Every shape of the front, in world pixels. */
export interface FacadeLayout {
    /** The ground line the whole building sorts on. */
    baseY: number;
    wall: Rect;
    /** Roof trapezoid: the eaves (bottom) are wider than the ridge (top). */
    roof: { eavesY: number; ridgeY: number; eavesLeft: number; eavesRight: number; ridgeLeft: number; ridgeRight: number };
    chimney: Rect;
    /** Top of the chimney's flue, where smoke leaves. */
    flue: MapPoint;
    awning: Rect;
    door: Rect;
    cafe3dDoor: Rect;
    windows: [Rect, Rect];
    sign: Rect;
    signText: MapPoint;
    spiral: MapPoint;
    board: Rect;
    boardText: MapPoint;
    pool: Rect;
    busyText: MapPoint;
    /** The whole building's bounds, smoke included — what the cull and the fade test. */
    bounds: Rect;
}

export function facadeLayout(anchor: MapPoint, def = RESTAURANT_FACADE): FacadeLayout {
    const baseY = anchor.y + def.baseDy;
    const eavesY = baseY - def.wallHeight;
    const ridgeY = eavesY - def.roofHeight;
    const left = anchor.x - def.halfWidth;
    const wall = { x: left, y: eavesY, w: def.halfWidth * 2, h: def.wallHeight };
    const roof = {
        eavesY,
        ridgeY,
        eavesLeft: left - def.roofOverhang,
        eavesRight: anchor.x + def.halfWidth + def.roofOverhang,
        ridgeLeft: left + def.roofOverhang * 2,
        ridgeRight: anchor.x + def.halfWidth - def.roofOverhang * 2,
    };
    const chimney = {
        x: anchor.x + def.chimneyDx - def.chimneyWidth / 2,
        y: ridgeY - def.chimneyHeight + 6,
        w: def.chimneyWidth,
        h: def.chimneyHeight,
    };
    const awning = { x: left - 2, y: eavesY, w: def.halfWidth * 2 + 4, h: def.awningHeight };
    const door = {
        x: anchor.x - def.doorWidth / 2,
        y: baseY - def.doorHeight,
        w: def.doorWidth,
        h: def.doorHeight,
    };
    const cafe3dDoor = { ...door, x: door.x + def.cafe3dDoorDx };
    const windowAt = (dx: number): Rect => ({
        x: anchor.x + dx - def.windowWidth / 2,
        y: baseY - def.windowDy - def.windowHeight,
        w: def.windowWidth,
        h: def.windowHeight,
    });
    const sign = {
        x: anchor.x - def.signWidth / 2,
        y: eavesY - def.signDy - def.signHeight / 2,
        w: def.signWidth,
        h: def.signHeight,
    };
    const board = {
        x: left + def.boardInset,
        y: eavesY + def.awningHeight + def.boardGap,
        w: def.halfWidth * 2 - def.boardInset * 2,
        h: def.boardHeight,
    };
    const pool = {
        x: anchor.x - def.poolWidth / 2,
        y: baseY + def.poolDy - def.poolHeight / 2,
        w: def.poolWidth,
        h: def.poolHeight,
    };
    const flue = { x: chimney.x + chimney.w / 2, y: chimney.y };
    const busyText = { x: anchor.x, y: Math.min(ridgeY, flue.y) - def.busyDy };
    // The highest a puff reaches: it leaves 2px over the flue, rises
    // `smokeRise`, and has doubled its radius by then (`smokePuffs`).
    const smokeTop = flue.y - 2 - def.smokeRise - def.smokeRadius * 2;
    const top = Math.min(busyText.y - def.busySizeWorldPx, smokeTop);
    const bottom = Math.max(board.y + board.h, pool.y + pool.h);
    const boundsLeft = Math.min(roof.eavesLeft, awning.x);
    const boundsRight = roof.eavesRight;
    return {
        baseY,
        wall,
        roof,
        chimney,
        flue,
        awning,
        door,
        cafe3dDoor,
        windows: [windowAt(def.windowLeftDx), windowAt(def.windowRightDx)],
        sign,
        signText: { x: anchor.x + def.spiralRadius, y: sign.y + sign.h / 2 },
        spiral: { x: sign.x + def.spiralRadius + 3, y: sign.y + sign.h / 2 },
        board,
        boardText: { x: board.x + board.w / 2, y: board.y + board.h / 2 },
        pool,
        busyText,
        bounds: { x: boundsLeft, y: top, w: boundsRight - boundsLeft, h: bottom - top },
    };
}

/**
 * Is a walker standing BEHIND the building — feet above its ground line and
 * inside its width — so the y-sort (correctly) draws the front over them?
 * The front then fades rather than hide them (the marquee's answer).
 */
export function standsBehindFacade(
    body: MapPoint | null | undefined,
    layout: FacadeLayout,
    feetDy: number,
): boolean {
    if (!body) return false;
    return (
        body.y + feetDy < layout.baseY &&
        body.x > layout.roof.eavesLeft &&
        body.x < layout.roof.eavesRight
    );
}

/**
 * Where each smoke puff is at `timeMs`: `phase` 0 leaves the flue, 1 has
 * risen `smokeRise` and faded out. Staggered evenly so one leaves every
 * `smokePeriodMs / smokePuffs`. Pure, so the puffs are the same on every
 * client that shares a clock and a spec can read them.
 */
export function smokePuffs(
    flue: MapPoint,
    timeMs: number,
    def = RESTAURANT_FACADE,
): { x: number; y: number; r: number; alpha: number }[] {
    const out: { x: number; y: number; r: number; alpha: number }[] = [];
    for (let i = 0; i < def.smokePuffs; i++) {
        const t = (timeMs + (i * def.smokePeriodMs) / def.smokePuffs) % def.smokePeriodMs;
        const phase = t / def.smokePeriodMs;
        // A drift to the right as it rises — the wind off the sea, and a
        // straight column reads as a pipe, not a fire.
        out.push({
            x: flue.x + phase * 6,
            y: flue.y - 2 - phase * def.smokeRise,
            r: def.smokeRadius * (1 + phase),
            alpha: def.smokeAlpha * (1 - phase),
        });
    }
    return out;
}

/** The one wisp reduced motion draws instead: parked, never moving. */
export function stillWisp(flue: MapPoint, def = RESTAURANT_FACADE): { x: number; y: number; r: number; alpha: number }[] {
    return [
        { x: flue.x, y: flue.y - 3, r: def.smokeRadius, alpha: def.smokeAlpha * 0.8 },
        { x: flue.x + 2, y: flue.y - 9, r: def.smokeRadius * 1.3, alpha: def.smokeAlpha * 0.5 },
    ];
}

/**
 * The café's outdoor seating: PMDO's own picnic ground in front of the door
 * has two stump tables (`north.json`'s `stump_table` points), and a berry
 * basket on each makes them the café's lawn tables (doc 45 §5.2) with no
 * new placement at all. Real `objects/` sprites, mounted by the scene with
 * its other decorations.
 */
export function picnicBaskets(tables: readonly MapPoint[]): DistrictObject[] {
    const names = ['Berry_Basket_Red', 'Berry_Basket_Blue'];
    return tables.map((table, i) => ({
        name: names[i % names.length],
        x: table.x + (i % 2 === 0 ? -6 : 6),
        // The table's top, not its feet: a basket stands ON the stump.
        y: table.y - 8,
        props: {},
    }));
}

/** What the facade needs of a scene, and nothing more. */
export interface FacadeHost {
    add: Pick<Phaser.GameObjects.GameObjectFactory, 'graphics'>;
    cameras: { main?: { worldView: { x: number; y: number; width: number; height: number } } };
}

/**
 * The café's cosmetics as the facade wears them (doc 45 §16.4): the awning's
 * two stripe colours and the sign's board and lettering. Absent = Spinda's
 * own cream-and-red with the painted sign.
 */
export interface FacadeStyle {
    awning: readonly [number, number];
    sign: readonly [number, number];
}

export interface FacadeOptions {
    /** The town has remembered the café (doc 19): lit, open, a special on the board. */
    open: boolean;
    reducedMotion: boolean;
    /** Crisp world text at the scene's zoom; may decline. */
    addText?: (
        at: MapPoint,
        text: string,
        sizeWorldPx: number,
        colour: string,
    ) => Phaser.GameObjects.Text | undefined;
    /** The café's name for the sign — `rename` changes it (R18). */
    name: string;
    /** Today's special, already worded for the board (empty = no board). */
    special: string;
    /** The local walker, for the walk-behind fade. */
    walkerAt?: () => MapPoint | null | undefined;
    /** Party members inside right now, and the banner's wording for it. */
    inside?: () => number;
    busyLabel?: (count: number) => string;
}

export class RestaurantFacade {
    readonly layout: FacadeLayout;
    private readonly front: Phaser.GameObjects.Graphics;
    private readonly smoke: Phaser.GameObjects.Graphics;
    private readonly texts: Phaser.GameObjects.Text[] = [];
    private readonly busyText?: Phaser.GameObjects.Text;
    private readonly signText?: Phaser.GameObjects.Text;
    /** The sign lettering's crisp-text scale before any squeeze. */
    private readonly signScale: number = 1;
    private style?: FacadeStyle;
    private frontAlpha = 1;
    private lastInside = -1;
    /** Reduced motion draws its wisp once; the redraw is skipped until `inside` changes. */
    private smokeParked = false;

    constructor(
        private readonly scene: FacadeHost,
        anchor: MapPoint,
        private readonly opts: FacadeOptions,
        private readonly def = RESTAURANT_FACADE,
    ) {
        this.layout = facadeLayout(anchor, def);
        const depth = districtPropDepth(this.layout.baseY);
        this.front = scene.add.graphics().setDepth(depth);
        this.drawFront();

        const text = (at: MapPoint, value: string, size: number, colour: string) => {
            const made = value ? opts.addText?.(at, value, size, colour) : undefined;
            if (made) {
                made.setDepth(depth + 0.0003);
                this.texts.push(made);
            }
            return made;
        };
        this.signText = text(this.layout.signText, opts.name, def.signSizeWorldPx, def.signTextColour);
        if (this.signText) {
            this.signScale = this.signText.scaleX;
            this.fitSign();
        }
        if (opts.open) {
            text(this.layout.boardText, opts.special, def.boardSizeWorldPx, def.boardTextColour);
        }
        this.busyText = text(this.layout.busyText, ' ', def.busySizeWorldPx, def.busyTextColour);
        this.busyText?.setVisible(false);

        this.smoke = scene.add.graphics().setDepth(depth + 0.0002);
    }

    /** Once a frame: the walk-behind fade, and the chimney while anyone is inside. */
    update(timeMs: number): void {
        this.updateOcclusion();
        const inside = this.opts.inside?.() ?? 0;
        if (inside !== this.lastInside) {
            this.lastInside = inside;
            this.smokeParked = false;
            if (this.busyText) {
                this.busyText.setVisible(inside > 0);
                if (inside > 0) this.busyText.setText(this.opts.busyLabel?.(inside) ?? String(inside));
            }
        }
        if (this.smokeParked || !this.onCamera()) return;
        this.smoke.clear();
        if (inside <= 0) {
            this.smokeParked = true;
            return;
        }
        const puffs = this.opts.reducedMotion
            ? stillWisp(this.layout.flue, this.def)
            : smokePuffs(this.layout.flue, timeMs, this.def);
        for (const puff of puffs) {
            this.smoke.fillStyle(this.def.smokeColour, puff.alpha).fillCircle(puff.x, puff.y, puff.r);
        }
        if (this.opts.reducedMotion) this.smokeParked = true;
    }

    /** Wear the café's cosmetics (§16.4): the front is redrawn once, and the sign's lettering recoloured. */
    restyle(style: FacadeStyle): void {
        this.style = style;
        this.front.clear();
        this.drawFront();
        this.signText?.setColor('#' + style.sign[1].toString(16).padStart(6, '0'));
    }

    /** Hang a new name on the sign (R18) — the player's own café, or Spinda's. */
    rename(name: string): void {
        if (!this.signText || this.signText.text === name) return;
        this.signText.setText(name);
        this.fitSign();
    }

    /** Squeeze the lettering to the board: its own scale, or narrower for a long name. */
    private fitSign(): void {
        const sign = this.signText;
        if (!sign) return;
        sign.setScale(this.signScale);
        const max = this.def.signTextMaxWidth;
        if (sign.displayWidth > max) sign.setScale(this.signScale * (max / sign.displayWidth));
    }

    destroy(): void {
        this.front.destroy();
        this.smoke.destroy();
        for (const text of this.texts) text.destroy();
    }

    private onCamera(): boolean {
        const view = this.scene.cameras.main?.worldView;
        if (!view) return true;
        const b = this.layout.bounds;
        return (
            b.x < view.x + view.width &&
            b.x + b.w > view.x &&
            b.y < view.y + view.height &&
            b.y + b.h > view.y
        );
    }

    private updateOcclusion(): void {
        if (!this.opts.walkerAt) return;
        const target = standsBehindFacade(this.opts.walkerAt(), this.layout, WALKER_FEET_DY)
            ? this.def.occludedAlpha
            : 1;
        const gap = target - this.frontAlpha;
        if (gap === 0) return;
        // Snap the last step (the marquee's reason: an eased value that
        // overshoots its target flickers forever).
        this.frontAlpha =
            this.opts.reducedMotion || Math.abs(gap) <= this.def.occludeStep
                ? target
                : this.frontAlpha + Math.sign(gap) * this.def.occludeStep;
        this.front.setAlpha(this.frontAlpha);
        this.smoke.setAlpha(this.frontAlpha);
        for (const text of this.texts) text.setAlpha(this.frontAlpha);
    }

    /** The building, drawn ONCE. Everything per-frame is on `smoke`. */
    private drawFront(): void {
        const { wall, roof, chimney, awning, door, cafe3dDoor, windows, sign, spiral, board, pool } = this.layout;
        const def = this.def;
        const g = this.front;
        const open = this.opts.open;

        // Light on the grass first, so the building stands in it.
        if (open) {
            g.fillStyle(def.doorwayLitColour, def.poolAlpha).fillEllipse(
                pool.x + pool.w / 2,
                pool.y + pool.h / 2,
                pool.w,
                pool.h,
            );
        }

        // Chimney behind the roof, the roof over the wall's top.
        g.fillStyle(def.chimneyColour, 1).fillRect(chimney.x, chimney.y, chimney.w, chimney.h);
        g.fillStyle(def.roofEdgeColour, 1).fillRect(chimney.x - 1, chimney.y - 2, chimney.w + 2, 3);
        g.fillStyle(def.wallColour, 1).fillRect(wall.x, wall.y, wall.w, wall.h);
        g.fillStyle(def.wallShadeColour, 1).fillRect(wall.x, wall.y + wall.h - 3, wall.w, 3);
        // Phaser 4 types `fillPoints` as `Vector2[]`; it reads only x/y.
        g.fillStyle(def.roofColour, 1).fillPoints(
            [
                { x: roof.eavesLeft, y: roof.eavesY },
                { x: roof.ridgeLeft, y: roof.ridgeY },
                { x: roof.ridgeRight, y: roof.ridgeY },
                { x: roof.eavesRight, y: roof.eavesY },
            ] as Phaser.Math.Vector2[],
            true,
        );
        g.lineStyle(1, def.roofEdgeColour, 1).lineBetween(
            roof.eavesLeft,
            roof.eavesY,
            roof.eavesRight,
            roof.eavesY,
        );

        // The awning: Spinda's cream and red (or the stripes bought from her), with a scalloped lip.
        const [stripeA, stripeB] = this.style?.awning ?? [def.redColour, def.creamColour];
        const stripe = awning.w / def.awningStripes;
        for (let i = 0; i < def.awningStripes; i++) {
            g.fillStyle(i % 2 === 0 ? stripeA : stripeB, 1);
            g.fillRect(awning.x + i * stripe, awning.y, stripe, awning.h);
            g.fillCircle(awning.x + i * stripe + stripe / 2, awning.y + awning.h, stripe / 2);
        }

        // Windows and the door, framed.
        for (const pane of windows) {
            g.fillStyle(def.frameColour, 1).fillRect(pane.x - 1, pane.y - 1, pane.w + 2, pane.h + 2);
            g.fillStyle(open ? def.windowLitColour : def.windowDarkColour, 1).fillRect(
                pane.x,
                pane.y,
                pane.w,
                pane.h,
            );
            g.fillStyle(def.frameColour, 1).fillRect(pane.x + pane.w / 2 - 0.5, pane.y, 1, pane.h);
        }
        for (const entry of [door, cafe3dDoor]) {
            g.fillStyle(def.frameColour, 1).fillRect(entry.x - 2, entry.y - 2, entry.w + 4, entry.h + 2);
            g.fillStyle(open ? def.doorwayLitColour : def.doorColour, 1).fillRect(entry.x, entry.y, entry.w, entry.h);
        }

        // The sign, hung on the roof's face, with the spiral at its end.
        g.fillStyle(this.style?.sign[0] ?? def.signColour, 1).fillRoundedRect(sign.x, sign.y, sign.w, sign.h, 2);
        g.lineStyle(1, def.creamColour, 1).strokeRoundedRect(sign.x, sign.y, sign.w, sign.h, 2);
        g.fillStyle(def.creamColour, 1).fillCircle(spiral.x, spiral.y, def.spiralRadius);
        g.lineStyle(1, def.redColour, 1)
            .strokeCircle(spiral.x, spiral.y, def.spiralRadius - 1)
            .strokeCircle(spiral.x + 1, spiral.y, def.spiralRadius / 2);

        // The menu board, only when there is a special to chalk on it.
        if (open && this.opts.special) {
            g.fillStyle(def.boardColour, 1).fillRect(board.x, board.y, board.w, board.h);
            g.lineStyle(1, def.frameColour, 1).strokeRect(board.x, board.y, board.w, board.h);
        }
    }
}
