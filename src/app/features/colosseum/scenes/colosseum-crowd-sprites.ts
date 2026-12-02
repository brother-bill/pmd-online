import type Phaser from 'phaser';

/**
 * A Colosseum stand drawn with plain sprites: the crowd on Phaser's Canvas
 * renderer ("Play with simple graphics", `shared/lib/rendering/canvas-renderer.ts`).
 *
 * The WebGL crowd puts every body of a stand in one `SpriteGPULayer`, whose
 * shader moves them. That layer cannot exist on Canvas: building one reads
 * `renderer.renderNodes`, which the Canvas renderer does not have, so the
 * arena threw on entry. This takes the SAME members the layer takes (the
 * crowd writes them once, for either), and does the layer's work on the CPU:
 *
 * - `y` as a number, or as the layer's looping curve (`base`, `amplitude`,
 *   `duration`, `ease`, `yoyo`), so the bob, the hop, a cheer and a gasp
 *   move as they do on the GPU (`animatedValue`, the shader's `animate`);
 * - `frame`, or `animation` (a loop by name at its own `duration`), from the
 *   crowd's packed texture, whose frames carry the pivot the layer reads;
 * - `scaleX` / `scaleY` and `x`, and the top-left tint (the row shade),
 *   which the Canvas renderer draws through `canvas-tint.ts`.
 *
 * Its clock (`timeElapsed`) advances on `tick`, which the crowd calls every
 * frame, and stands still while the scene's clock is frozen (the bout's
 * pause, `colosseum-pause.ts`), as the layer's elapse timer does.
 */

/** The layer's animated property (Phaser's `MemberAnimation`, the fields read here). */
export interface AnimatedValue {
    base?: number;
    amplitude?: number;
    duration?: number;
    ease?: number | string;
    yoyo?: boolean;
}

type Animated = number | AnimatedValue;

/**
 * A layer member: the fields the crowd writes (the rest of Phaser's
 * `SpriteGPULayer.Member`, tint among them, is ignored here). `animation`
 * is a loop's name, or `{ base, duration }` for a loop at its own speed.
 */
export interface SpriteCrowdMember {
    x?: Animated;
    y?: Animated;
    scaleX?: Animated;
    scaleY?: Animated;
    frame?: string | number | object;
    animation?: string | number | { base: string; duration: number };
    creationTime?: number;
    /** The row shade (the crowd sets all four corners alike). */
    tintTopLeft?: number;
}

/** A loop as `SpriteGPULayer.setAnimations` takes it. */
export interface SpriteCrowdAnimation {
    name: string;
    frames: readonly string[];
    duration: number;
}

/** The shader's eases, by Phaser's names; an unknown one is linear on 0..1. */
const EASES: Record<string, (t: number) => number> = {
    Linear: t => t,
    'Quad.easeOut': t => t * (2 - t),
    'Quad.easeIn': t => t * t,
    'Sine.easeInOut': t => 0.5 * (1 - Math.cos(Math.PI * t)),
    'Sine.easeOut': t => Math.sin((t * Math.PI) / 2),
    'Sine.easeIn': t => 1 - Math.cos((t * Math.PI) / 2),
};

/**
 * One animated property at `elapsedMs` on the layer's clock, as the layer's
 * vertex shader works it out: a looping phase from the member's own
 * `creationTime`, run backward on every second lap when it yoyos (Phaser's
 * default), eased, and scaled by the amplitude.
 */
export function animatedValue(value: Animated | undefined, elapsedMs: number, creationTime = 0, fallback = 0): number {
    if (value === undefined) return fallback;
    if (typeof value === 'number') return value;
    const { base = 0, amplitude = 0, duration = 0 } = value;
    if (!amplitude || !duration) return base;
    const raw = (elapsedMs - creationTime) / duration;
    let t = raw - Math.floor(raw);
    const yoyo = value.yoyo ?? true;
    if (yoyo && raw - 2 * Math.floor(raw / 2) >= 1) t = 1 - t;
    const ease = (typeof value.ease === 'string' ? EASES[value.ease] : undefined) ?? EASES['Linear']!;
    return base + amplitude * ease(t);
}

/** Which frame of a loop shows at `elapsedMs` (the layer steps its frames evenly over the loop's duration). */
export function loopFrame(frames: readonly string[], durationMs: number, elapsedMs: number, creationTime = 0): string | undefined {
    if (frames.length === 0) return undefined;
    if (frames.length === 1 || durationMs <= 0) return frames[0];
    const raw = (elapsedMs - creationTime) / durationMs;
    const lap = raw - Math.floor(raw);
    return frames[Math.min(frames.length - 1, Math.floor(lap * frames.length))];
}

/** The slice of a scene the stand builds with. */
export interface SpriteCrowdScene {
    add: { container(x: number, y: number): Phaser.GameObjects.Container };
    make: { image(config: { key: string; frame?: string | number; add?: boolean }, addToScene?: boolean): Phaser.GameObjects.Image };
    time: { paused: boolean };
}

interface Seat {
    image: Phaser.GameObjects.Image;
    member: SpriteCrowdMember;
    shown: string | number | undefined;
    tint: number;
}

/** Phaser's frame by name or index; a frame OBJECT (the layer takes one) is not read here. */
const frameKey = (frame: SpriteCrowdMember['frame']): string | number | undefined =>
    typeof frame === 'string' || typeof frame === 'number' ? frame : undefined;

export class SpriteCrowdLayer {
    /** The stand's clock (ms), as the layer's `timeElapsed`. */
    timeElapsed = 0;
    private readonly container: Phaser.GameObjects.Container;
    private readonly seats: Seat[] = [];
    private readonly loops = new Map<string, SpriteCrowdAnimation>();
    private last: number | null = null;

    constructor(
        private readonly scene: SpriteCrowdScene,
        private readonly textureKey: string,
    ) {
        this.container = scene.add.container(0, 0);
    }

    /** The objects on the display list (for a spec). */
    get object(): Phaser.GameObjects.Container {
        return this.container;
    }

    get memberCount(): number {
        return this.seats.length;
    }

    setDepth(depth: number): this {
        this.container.setDepth(depth);
        return this;
    }

    setVisible(visible: boolean): this {
        this.container.setVisible(visible);
        return this;
    }

    setAnimations(animations: readonly SpriteCrowdAnimation[]): this {
        for (const anim of animations) this.loops.set(anim.name, anim);
        return this;
    }

    /** Members draw in the order they were added (the crowd adds them back to front). */
    addMember(member: SpriteCrowdMember): this {
        const image = this.scene.make.image({ key: this.textureKey, add: false }, false);
        const seat: Seat = { image, member: { creationTime: this.timeElapsed, ...member }, shown: undefined, tint: 0xffffff };
        this.seats.push(seat);
        this.container.add(image);
        this.place(seat);
        return this;
    }

    editMember(index: number, member: SpriteCrowdMember): this {
        const seat = this.seats[index];
        if (!seat) return this;
        seat.member = { creationTime: this.timeElapsed, ...member };
        this.place(seat);
        return this;
    }

    /** Advance the clock to the scene's `time` (ms) and move every body to it. */
    tick(time: number): void {
        const delta = this.last === null ? 0 : Math.max(0, time - this.last);
        this.last = time;
        if (this.scene.time.paused) return;
        this.timeElapsed += delta;
        for (const seat of this.seats) this.place(seat);
    }

    destroy(): void {
        this.container.destroy();
        this.seats.length = 0;
    }

    private place(seat: Seat): void {
        const { member, image } = seat;
        const born = member.creationTime ?? 0;
        const frame = this.frameOf(member, born);
        if (frame !== undefined && frame !== seat.shown) {
            // A packed frame carries its pivot, and `setFrame` takes it as the origin.
            image.setFrame(frame);
            seat.shown = frame;
        }
        const tint = member.tintTopLeft ?? 0xffffff;
        if (tint !== seat.tint) {
            image.setTint(tint);
            seat.tint = tint;
        }
        const at = this.timeElapsed;
        image.setPosition(animatedValue(member.x, at, born), Math.round(animatedValue(member.y, at, born)));
        const sx = animatedValue(member.scaleX, at, born, 1);
        image.setScale(sx, animatedValue(member.scaleY, at, born, sx));
    }

    private frameOf(member: SpriteCrowdMember, born: number): string | number | undefined {
        const anim = member.animation;
        const held = frameKey(member.frame);
        if (anim === undefined || typeof anim === 'number') return held;
        const name = typeof anim === 'string' ? anim : anim.base;
        const loop = this.loops.get(name);
        if (!loop) return held;
        const duration = typeof anim === 'string' ? loop.duration : anim.duration;
        return loopFrame(loop.frames, duration, this.timeElapsed, born);
    }
}
