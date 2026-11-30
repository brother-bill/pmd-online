import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { DIRECTION_OFFSETS } from '../../../shared/lib/grid/grid-util';
import { accessoryDepth } from '../../../shared/lib/pokemon-sprite/pokemon-accessory-rig';
import { BodyJointReader, type BodyJoint, type JointBody } from '../../../shared/lib/sprites/body-joints';
import { clamp01 } from '../../../shared/lib/util/clamp';
import type { Direction8 } from '../../../shared/types/grid';

/**
 * Pecharunt's chains (doc 71 A4-5c; owner 2026-11-29: "our partner pokemon
 * can be any pokemon, so it should just be linked to their hands based on
 * the body joint points we have for all pokemon"). Thin chains of purple
 * light, drawn in code, from an anchor (Pecharunt's own hands, or a point
 * just out of sight in a direction: "a chain of light runs from Chime up
 * into the dark") to a body's hand points, or its neck for the Loyal Three.
 *
 * Nothing is drawn per species. The points are the body's joint dots
 * (`body-joints.ts`, SpriteCollab's `Offsets` per animation, direction and
 * frame), read off the sprite on screen every frame, so a chain follows its
 * body through a walk, a Hurt and all eight facings, and a species missing
 * a dot on some frame falls back to its body point (`sprite-joint-coverage.ts`).
 *
 * A chain has four states, and the scene's lines name them:
 * - `slack`: longer than the straight line by `slackShare`, sagging, its
 *   sag breathing (`sway`);
 * - `taut`: the bite, pulled straight and glowing brighter;
 * - `loosened`: slack by one more link (Pecharunt's hands opening, a little);
 * - `release`: the links fall and fade, and the chain is gone.
 * A new chain reaches out from its anchor link by link (`reachMs`).
 * Under Reduce motion every chain is still: it appears whole, changes state
 * at once with no sway, and a release only fades.
 *
 * Cost: one `Graphics` per chain, from a pool the rig keeps, redrawn on
 * the scene's `postupdate` (after tweens and the sprite's animation have
 * moved the body). Link positions live in typed arrays sized once
 * (`maxLinks`), and the joint dots are parsed only when the displayed frame
 * changes, so a frame allocates nothing.
 *
 * The geometry is pure (`chainExtraPx`, `chainSagPx`, `layoutChainLinks`,
 * `offViewAnchor`), so a spec pins it without a renderer.
 */

/** A chain's state. */
export type KeeperChainState = 'slack' | 'taut' | 'loosened' | 'release';

/** Where a chain comes from: another body's hands (Pecharunt's), or just out of sight in a direction. */
export type KeeperChainAnchor = { readonly body: JointBody } | { readonly offView: Direction8 };

const TUNE = BALANCE.keeperChains;

/** A state's two levers: how slack (0 taut, 1 slack) and how many extra links (0 or 1). */
function stateLevers(state: Exclude<KeeperChainState, 'release'>): { slack: number; link: number } {
    if (state === 'taut') return { slack: 0, link: 0 };
    if (state === 'loosened') return { slack: 1, link: 1 };
    return { slack: 1, link: 0 };
}

/**
 * How much longer than its straight line (`distance`, px) a chain is in
 * `state`: slack by `slackShare`, taut not at all, loosened by one link
 * more than slack.
 */
export function chainExtraPx(state: Exclude<KeeperChainState, 'release'>, distance: number): number {
    const { slack, link } = stateLevers(state);
    return extraFromLevers(distance, slack, link);
}

function extraFromLevers(distance: number, slack: number, link: number): number {
    return Math.max(0, distance) * TUNE.slackShare * slack + TUNE.linkPx * link;
}

/**
 * The sag (the drop at the middle) of a chain `extra` px longer than its
 * straight line `distance`: a shallow parabola's arc is d + 8s²/(3d).
 */
export function chainSagPx(distance: number, extra: number): number {
    if (distance <= 0 || extra <= 0) return 0;
    return Math.sqrt((3 * distance * extra) / 8);
}

/** One strand's links this frame: centers and unit tangents, in typed arrays sized once. */
export interface ChainLinks {
    count: number;
    readonly x: Float32Array;
    readonly y: Float32Array;
    readonly ux: Float32Array;
    readonly uy: Float32Array;
}

export function newChainLinks(capacity: number = TUNE.maxLinks): ChainLinks {
    return { count: 0, x: new Float32Array(capacity), y: new Float32Array(capacity), ux: new Float32Array(capacity), uy: new Float32Array(capacity) };
}

/**
 * Lay a strand's links from the anchor `a` to the body `b`, sagging `sag`
 * px at its middle, with `reveal` (0..1) of it drawn from the anchor's end
 * (a chain reaching out). The sag bows toward the bottom of the screen, and
 * less as the strand turns plumb (never under `minSagShare` of it). The
 * curve is a quadratic Bézier, whose middle drops half its control's
 * offset. Returns the links laid.
 */
export function layoutChainLinks(ax: number, ay: number, bx: number, by: number, sag: number, reveal: number, out: ChainLinks): number {
    const dx = bx - ax;
    const dy = by - ay;
    const distance = Math.hypot(dx, dy);
    out.count = 0;
    if (distance < 0.5) return 0;
    let nx = -dy / distance;
    let ny = dx / distance;
    if (ny < 0) {
        nx = -nx;
        ny = -ny;
    }
    const bow = Math.max(0, sag) * Math.max(TUNE.minSagShare, Math.abs(dx) / distance);
    const cx = (ax + bx) / 2 + nx * 2 * bow;
    const cy = (ay + by) / 2 + ny * 2 * bow;
    const length = distance + (8 * bow * bow) / (3 * distance);
    const capacity = out.x.length;
    const total = Math.min(capacity, Math.max(1, Math.round(length / TUNE.linkPx)));
    const shown = Math.max(0, Math.min(total, Math.ceil(total * clamp01(reveal) - 1e-9)));
    for (let i = 0; i < shown; i++) {
        const t = (i + 0.5) / total;
        const mt = 1 - t;
        out.x[i] = mt * mt * ax + 2 * mt * t * cx + t * t * bx;
        out.y[i] = mt * mt * ay + 2 * mt * t * cy + t * t * by;
        const tx = 2 * mt * (cx - ax) + 2 * t * (bx - cx);
        const ty = 2 * mt * (cy - ay) + 2 * t * (by - cy);
        const tl = Math.hypot(tx, ty) || 1;
        out.ux[i] = tx / tl;
        out.uy[i] = ty / tl;
    }
    out.count = shown;
    return shown;
}

/** A rectangle in world px (a camera's `worldView`). */
export interface ViewRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * Where an anchor "in a direction" sits for a body at `from`: along that
 * direction to the view's edge, then `margin` px past it, so the chain runs
 * off the screen. A body already outside the view gets `margin` from itself.
 */
export function offViewAnchor(view: ViewRect, from: { readonly x: number; readonly y: number }, direction: Direction8, margin: number, out: { x: number; y: number }): void {
    const step = DIRECTION_OFFSETS[direction];
    const length = Math.hypot(step.x, step.y) || 1;
    const ux = step.x / length;
    const uy = step.y / length;
    let t = Infinity;
    if (ux > 0) t = Math.min(t, (view.x + view.width - from.x) / ux);
    else if (ux < 0) t = Math.min(t, (view.x - from.x) / ux);
    if (uy > 0) t = Math.min(t, (view.y + view.height - from.y) / uy);
    else if (uy < 0) t = Math.min(t, (view.y - from.y) / uy);
    if (!Number.isFinite(t) || t < 0) t = 0;
    out.x = from.x + ux * (t + margin);
    out.y = from.y + uy * (t + margin);
}

const NO_VIEW: ViewRect = { x: 0, y: 0, width: 0, height: 0 };

/** Ease out: fast, then settling (a bite lands at once). */
function easeOut(p: number): number {
    const q = 1 - clamp01(p);
    return 1 - q * q;
}

/** One lever easing from one value to another on the scene's clock. */
class Lever {
    private from: number;
    private to: number;
    private start = 0;
    private ms = 0;

    constructor(value: number) {
        this.from = value;
        this.to = value;
    }

    set(to: number, now: number, ms: number): void {
        this.from = this.at(now);
        this.to = to;
        this.start = now;
        this.ms = ms;
    }

    at(now: number): number {
        if (this.ms <= 0) return this.to;
        return this.from + (this.to - this.from) * easeOut((now - this.start) / this.ms);
    }
}

/** What a scene lends the chains. */
export interface KeeperChainsScene {
    readonly add: Pick<Phaser.GameObjects.GameObjectFactory, 'graphics'>;
    readonly events: Pick<Phaser.Events.EventEmitter, 'on' | 'off' | 'once'>;
    readonly time: { readonly now: number };
    readonly cameras: { readonly main: { readonly worldView: ViewRect } };
}

export interface KeeperChainsOptions {
    /** Reduce motion, read live (the in-game setting can change mid-scene). */
    readonly reducedMotion: () => boolean;
}

export interface KeeperChainBindOptions {
    /** Which joint it binds: the hands (the default), or the neck (the Loyal Three's). */
    readonly joint?: BodyJoint;
    /** The state it binds in; `slack` by default. */
    readonly state?: Exclude<KeeperChainState, 'release'>;
    /** Reach out link by link (the default), or be there already (`false`). */
    readonly reach?: boolean;
}

/** A pseudo-random share 0..1 per link index: the same scatter on every client. */
function linkShare(i: number, salt: number): number {
    return (((i + 1) * 0.618034 + salt * 0.381966) % 1 + 1) % 1;
}

/** A link's x once let go: its own sideways drift as it falls (`fall`, seconds). */
function linkX(strand: ChainLinks, i: number, fall: number): number {
    return strand.x[i] + (fall > 0 ? (linkShare(i, 1) - 0.5) * 18 * fall : 0);
}

/** A link's y once let go: `drop` px, a little more or less per link. */
function linkY(strand: ChainLinks, i: number, drop: number): number {
    return strand.y[i] + (drop > 0 ? drop * (0.75 + 0.5 * linkShare(i, 2)) : 0);
}

/** One chain: a body, its anchor, up to two strands (a strand per hand), and the levers that shape them. */
class Chain {
    readonly target: BodyJointReader;
    readonly anchorReader: BodyJointReader | null;
    readonly offView: Direction8 | null;
    readonly strands: [ChainLinks, ChainLinks] = [newChainLinks(), newChainLinks()];
    readonly slack: Lever;
    readonly link: Lever;
    readonly reachStart: number;
    readonly phase: number;
    /** When it was let go (falling), else null. */
    released: number | null = null;
    /** The anchor point this frame, per strand. */
    private readonly anchorAt = { x: 0, y: 0 };

    constructor(
        readonly graphics: Phaser.GameObjects.Graphics | null,
        target: JointBody,
        anchor: KeeperChainAnchor,
        joint: BodyJoint,
        state: Exclude<KeeperChainState, 'release'>,
        now: number,
        reach: boolean,
        seed: number,
    ) {
        this.target = new BodyJointReader(target, joint);
        this.anchorReader = 'body' in anchor ? new BodyJointReader(anchor.body, 'hands') : null;
        this.offView = 'offView' in anchor ? anchor.offView : null;
        const levers = stateLevers(state);
        this.slack = new Lever(levers.slack);
        this.link = new Lever(levers.link);
        this.reachStart = reach ? now : now - TUNE.reachMs;
        this.phase = linkShare(seed, 3) * Math.PI * 2;
    }

    /** Ease to a state over `ms` (at once for 0). */
    setState(state: Exclude<KeeperChainState, 'release'>, now: number, ms: number): void {
        const levers = stateLevers(state);
        this.slack.set(levers.slack, now, ms);
        this.link.set(levers.link, now, ms);
    }

    /** The body's gone, or so is a body anchor: the chain has nothing to hold. */
    get broken(): boolean {
        return !this.target.body.sprite.active || (this.anchorReader !== null && !this.anchorReader.body.sprite.active);
    }

    /** Lay the strands for this frame (not once released: they fall as they were). */
    layout(now: number, view: ViewRect, reducedMotion: boolean): void {
        if (this.released !== null) return;
        this.strands[0].count = 0;
        this.strands[1].count = 0;
        if (!this.target.read()) return;
        if (this.anchorReader && !this.anchorReader.read()) return;
        const reveal = reducedMotion ? 1 : easeOut((now - this.reachStart) / TUNE.reachMs);
        const slack = this.slack.at(now);
        const link = this.link.at(now);
        const sway = reducedMotion ? 0 : TUNE.sway.share * slack * Math.sin((now / TUNE.sway.periodMs) * Math.PI * 2 + this.phase);
        for (let i = 0; i < this.target.count; i++) {
            const end = this.target.world[i];
            this.anchorFor(end, view);
            const distance = Math.hypot(end.x - this.anchorAt.x, end.y - this.anchorAt.y);
            const sag = chainSagPx(distance, extraFromLevers(distance, slack, link)) * (1 + sway);
            layoutChainLinks(this.anchorAt.x, this.anchorAt.y, end.x, end.y, sag, reveal, this.strands[i]);
        }
    }

    /** The anchor for a strand ending at `end`: the anchor body's nearer hand, or out of sight. */
    private anchorFor(end: { readonly x: number; readonly y: number }, view: ViewRect): void {
        const reader = this.anchorReader;
        if (!reader) {
            offViewAnchor(view, end, this.offView ?? 'up', TUNE.offViewMarginPx, this.anchorAt);
            return;
        }
        let best = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < reader.count; i++) {
            const d = Math.hypot(reader.world[i].x - end.x, reader.world[i].y - end.y);
            if (d < bestDistance) {
                bestDistance = d;
                best = i;
            }
        }
        this.anchorAt.x = reader.world[best].x;
        this.anchorAt.y = reader.world[best].y;
    }
}

/**
 * Every chain on a stage, by the id of the body it binds. A scene that
 * cannot draw (a spec's stand-in) keeps the states and draws nothing.
 */
export class KeeperChains {
    private readonly chains = new Map<string, Chain>();
    private readonly falling = new Set<Chain>();
    private readonly pool: Phaser.GameObjects.Graphics[] = [];
    private readonly drawable: boolean;
    private listening = false;
    private destroyed = false;
    private seed = 0;
    private readonly frame = () => this.update();
    private readonly dispose = () => this.destroy();

    constructor(
        private readonly scene: KeeperChainsScene,
        private readonly opts: KeeperChainsOptions,
    ) {
        this.drawable = typeof scene.add?.graphics === 'function' && typeof scene.events?.on === 'function';
    }

    /** Is `id` held by a chain (not one falling away)? */
    bound(id: string): boolean {
        return this.chains.has(id);
    }

    /** The ids held, in the order they were bound. */
    get ids(): readonly string[] {
        return [...this.chains.keys()];
    }

    /** The state a bound chain is easing to, for a spec and the dev panel; null when `id` is not bound. */
    stateOf(id: string): Exclude<KeeperChainState, 'release'> | null {
        const chain = this.chains.get(id);
        if (!chain) return null;
        const now = this.now();
        // Read the levers where they are going, not where they are.
        const slack = chain.slack.at(now + 1e9);
        const link = chain.link.at(now + 1e9);
        return slack < 0.5 ? 'taut' : link > 0.5 ? 'loosened' : 'slack';
    }

    /** Where `id`'s strands are this frame (a spec reads them). */
    strandsOf(id: string): readonly ChainLinks[] {
        const chain = this.chains.get(id);
        return chain ? chain.strands.filter(strand => strand.count > 0) : [];
    }

    /**
     * Bind `target` (under `id`) from `anchor`. One already bound under `id`
     * is taken off first. Returns how long the chain takes to reach (0
     * under Reduce motion, or with `reach: false`), for the scene to wait.
     */
    bind(id: string, target: JointBody, anchor: KeeperChainAnchor, opts: KeeperChainBindOptions = {}): number {
        if (this.destroyed) return 0;
        this.drop(this.chains.get(id));
        this.chains.delete(id);
        const reach = opts.reach !== false && !this.opts.reducedMotion();
        const graphics = this.drawable ? this.takeGraphics() : null;
        const chain = new Chain(graphics, target, anchor, opts.joint ?? 'hands', opts.state ?? 'slack', this.now(), reach, this.seed++);
        this.chains.set(id, chain);
        if (this.drawable) {
            this.listen();
            this.update();
        }
        return reach ? TUNE.reachMs : 0;
    }

    /**
     * Ease `id`'s chain (or every chain, `'all'`) to `state`; `release`
     * lets it fall. Returns how long that takes, for the scene to wait (0
     * when nothing is bound there).
     */
    set(id: string | 'all', state: KeeperChainState): number {
        const chains = id === 'all' ? [...this.chains.entries()] : this.chains.has(id) ? [[id, this.chains.get(id)!] as const] : [];
        if (chains.length === 0 || this.destroyed) return 0;
        const reduced = this.opts.reducedMotion();
        const now = this.now();
        if (state === 'release') {
            for (const [key, chain] of chains) {
                this.chains.delete(key);
                if (this.drawable) chain.layout(now, this.view(), reduced);
                chain.released = now;
                if (!this.drawable) continue;
                this.falling.add(chain);
            }
            return TUNE.release.ms;
        }
        const ms = reduced ? 0 : state === 'taut' ? TUNE.biteMs : TUNE.loosenMs;
        for (const [, chain] of chains) chain.setState(state, now, ms);
        return ms;
    }

    /** Take every chain down at once (the stage coming down). */
    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        if (this.listening) {
            this.scene.events.off('postupdate', this.frame);
            this.scene.events.off('shutdown', this.dispose);
        }
        for (const chain of [...this.chains.values(), ...this.falling]) chain.graphics?.destroy();
        for (const graphics of this.pool) graphics.destroy();
        this.chains.clear();
        this.falling.clear();
        this.pool.length = 0;
    }

    private now(): number {
        return this.scene.time?.now ?? 0;
    }

    /** The main camera's view this frame (an empty one on a scene without a camera). */
    private view(): ViewRect {
        return this.scene.cameras?.main?.worldView ?? NO_VIEW;
    }

    private listen(): void {
        if (this.listening) return;
        this.listening = true;
        // After tweens and the sprites' animations have moved the bodies this frame.
        this.scene.events.on('postupdate', this.frame);
        this.scene.events.once('shutdown', this.dispose);
    }

    private takeGraphics(): Phaser.GameObjects.Graphics {
        const pooled = this.pool.pop();
        if (pooled?.active) return pooled.setVisible(true);
        return this.scene.add.graphics();
    }

    /** A chain gone at once: its graphics back to the pool, cleared. */
    private drop(chain: Chain | undefined): void {
        if (!chain?.graphics) return;
        if (!chain.graphics.active) return;
        chain.graphics.clear().setVisible(false);
        this.pool.push(chain.graphics);
    }

    private update(): void {
        if (this.destroyed) return;
        this.frameNow = this.now();
        this.frameReduced = this.opts.reducedMotion();
        this.frameView = this.view();
        // forEach with bound callbacks: no iterator per frame.
        this.chains.forEach(this.updateChain);
        this.falling.forEach(this.updateFalling);
    }

    private frameNow = 0;
    private frameReduced = false;
    private frameView: ViewRect = NO_VIEW;

    private readonly updateChain = (chain: Chain, id: string): void => {
        if (chain.broken) {
            this.drop(chain);
            this.chains.delete(id);
            return;
        }
        chain.layout(this.frameNow, this.frameView, this.frameReduced);
        this.draw(chain, this.frameNow, 0);
    };

    private readonly updateFalling = (chain: Chain): void => {
        const elapsed = this.frameNow - (chain.released ?? this.frameNow);
        if (elapsed >= TUNE.release.ms) {
            this.drop(chain);
            this.falling.delete(chain);
            return;
        }
        this.draw(chain, this.frameNow, Math.max(1, elapsed));
    };

    /** Redraw one chain: its glow, then each link's edge, core and highlight. `fallMs` > 0 once let go. */
    private draw(chain: Chain, now: number, fallMs: number): void {
        const g = chain.graphics;
        if (!g?.active) return;
        g.clear();
        const sprite = chain.target.body.sprite;
        const visible = sprite.visible || fallMs > 0;
        if (!visible) return;
        const reduced = this.opts.reducedMotion();
        const fade = fallMs > 0 ? 1 - fallMs / TUNE.release.ms : 1;
        const alpha = clamp01(fade) * (sprite.active ? clamp01(sprite.alpha) : 1);
        if (alpha <= 0.01) return;
        const depth = accessoryDepth(sprite.depth, 'front');
        if (g.depth !== depth) g.setDepth(depth);
        const fall = fallMs > 0 && !reduced ? fallMs / 1000 : 0;
        const drop = 0.5 * TUNE.release.gravityPxPerSec2 * fall * fall;
        const slack = chain.slack.at(now);
        const glowAlpha = (TUNE.glow.tautAlpha + (TUNE.glow.alpha - TUNE.glow.tautAlpha) * slack) * alpha;
        const half = TUNE.linkPx * 0.6;
        const side = TUNE.linkWidthPx / 2;
        for (const strand of chain.strands) {
            const n = strand.count;
            if (n === 0) continue;
            // The glow: one soft stroke under the links.
            g.lineStyle(TUNE.glow.widthPx, TUNE.colors.core, glowAlpha);
            g.beginPath();
            g.moveTo(linkX(strand, 0, fall), linkY(strand, 0, drop));
            for (let i = 1; i < n; i++) g.lineTo(linkX(strand, i, fall), linkY(strand, i, drop));
            g.strokePath();
            // Edge, then core: face-on links an open oval, edge-on links a bar.
            for (let pass = 0; pass < 2; pass++) {
                g.lineStyle(pass === 0 ? 1.6 : 0.8, pass === 0 ? TUNE.colors.edge : TUNE.colors.core, alpha);
                for (let i = 0; i < n; i++) {
                    const x = linkX(strand, i, fall);
                    const y = linkY(strand, i, drop);
                    const ux = strand.ux[i];
                    const uy = strand.uy[i];
                    if (i % 2 === 1) {
                        g.lineBetween(x - ux * half, y - uy * half, x + ux * half, y + uy * half);
                        continue;
                    }
                    const vx = -uy * side;
                    const vy = ux * side;
                    g.beginPath();
                    g.moveTo(x + ux * half, y + uy * half);
                    g.lineTo(x + ux * half * 0.5 + vx, y + uy * half * 0.5 + vy);
                    g.lineTo(x - ux * half * 0.5 + vx, y - uy * half * 0.5 + vy);
                    g.lineTo(x - ux * half, y - uy * half);
                    g.lineTo(x - ux * half * 0.5 - vx, y - uy * half * 0.5 - vy);
                    g.lineTo(x + ux * half * 0.5 - vx, y + uy * half * 0.5 - vy);
                    g.closePath();
                    g.strokePath();
                }
            }
            // One pixel of highlight on each face-on link's upper rim.
            g.fillStyle(TUNE.colors.highlight, alpha);
            for (let i = 0; i < n; i += 2) {
                const up = strand.ux[i] >= 0 ? 1 : -1;
                g.fillRect(linkX(strand, i, fall) + strand.uy[i] * side * up - 0.5, linkY(strand, i, drop) - Math.abs(strand.ux[i]) * side - 0.5, 1, 1);
            }
        }
    }
}
