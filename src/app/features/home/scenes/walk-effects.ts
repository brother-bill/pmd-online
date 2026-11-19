import type { WalkEffectFrame, WalkEffectKind } from '../services/walk-frame';

/**
 * The one-shot effects a plot or room scene is playing, as its 3D frame
 * lists them (`WalkEffectFrame`). Pure: the scene starts one where the 2D
 * effect starts and ends it on its own scene clock when the 2D effect's
 * span is over, and the frame builders read `active()`.
 *
 * Ids rise across EVERY log in the page, not per scene: the camp's view
 * changes source between the outdoor plot and a slot's room scene, and a
 * restaged plot keeps its scene object, so a per-log count starting again
 * at 1 would hand a view an id it has already played and the effect would
 * never start. Nothing reads the count's value, only that it rises.
 */
let lastEffectId = 0;

/** No effects: one shared empty list, so a frame with nothing playing allocates nothing. */
const NONE: readonly WalkEffectFrame[] = [];

export interface WalkEffectStart {
    readonly kind: WalkEffectKind;
    readonly instanceId?: string;
    /** Where it plays, in the scene's world px. */
    readonly x: number;
    readonly y: number;
    /** An emote's particle sheet, and how far over the feet it plays (`WalkEffectFrame`). */
    readonly sheet?: string;
    readonly lift?: number;
}

export class WalkEffectLog {
    private effects: readonly WalkEffectFrame[] = NONE;

    /** `now` is the clock `startedMs` is stamped on: a view's animation-frame clock. */
    constructor(private readonly now: () => number = () => performance.now()) {}

    /** List an effect from now until `end(id)`; returns its id. */
    start(effect: WalkEffectStart): number {
        const id = ++lastEffectId;
        const frame: WalkEffectFrame = {
            id,
            kind: effect.kind,
            ...(effect.instanceId !== undefined ? { instanceId: effect.instanceId } : {}),
            x: effect.x,
            y: effect.y,
            startedMs: this.now(),
            ...(effect.sheet !== undefined ? { sheet: effect.sheet } : {}),
            ...(effect.lift !== undefined ? { lift: effect.lift } : {}),
        };
        this.effects = [...this.effects, frame];
        return id;
    }

    /** Stop listing one effect; nothing when it already ended. */
    end(id: number): void {
        if (!this.effects.some(effect => effect.id === id)) return;
        const left = this.effects.filter(effect => effect.id !== id);
        this.effects = left.length ? left : NONE;
    }

    /**
     * Stop listing every `kind` effect on one piece: a bell rung again while
     * it still rocks starts its rock over in 2D, so the view gets one ring
     * per bell, the new one.
     */
    endOn(kind: WalkEffectKind, instanceId: string): void {
        for (const effect of this.effects) {
            if (effect.kind === kind && effect.instanceId === instanceId) this.end(effect.id);
        }
    }

    /** Everything ends: a restaging, a scene shutting down. Ids keep rising. */
    clear(): void {
        this.effects = NONE;
    }

    /** What plays right now, oldest first; the same empty list while nothing does. */
    active(): readonly WalkEffectFrame[] {
        return this.effects;
    }
}
