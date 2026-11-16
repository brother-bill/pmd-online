import { BALANCE } from '../../../../shared/config/balance.config';
import { chatBubbleAnchor, type BubbleAnchorSprite } from './bubble-anchor';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';

/** One entity's visible items, in arrival order. Coordinates are bottom anchors. */
export class OverheadStack {
    private readonly slots = new Map<object, { height: number; rise: number }>();
    private lastTime: number;

    constructor(
        private readonly anchor: () => { x: number; y: number },
        private readonly reducedMotion = prefersReducedMotion(),
        private readonly clock: () => number = () => performance.now(),
    ) {
        this.lastTime = clock();
    }

    /** Hidden items leave the order entirely; showing again is a new arrival. */
    show(key: object, height: number, visible = true): void {
        if (!visible) {
            this.remove(key);
            return;
        }
        this.advance();
        const existing = this.slots.get(key);
        if (existing) existing.height = Math.max(0, height);
        else {
            let rise = 0;
            for (const slot of this.slots.values()) {
                rise = Math.max(rise, slot.rise + slot.height + BALANCE.overheadStackGapPx);
            }
            this.slots.set(key, { height: Math.max(0, height), rise });
        }
    }

    remove(key: object): void {
        this.advance();
        this.slots.delete(key);
    }

    position(key: object): { x: number; y: number } {
        this.advance();
        const anchor = this.anchor();
        return { x: anchor.x, y: anchor.y - Math.round(this.slots.get(key)?.rise ?? 0) };
    }

    private advance(): void {
        const now = this.clock();
        const amount = this.reducedMotion ? 1 : Math.min(1, Math.max(0, now - this.lastTime) / BALANCE.overheadStackSettleMs);
        this.lastTime = now;
        let target = 0;
        for (const slot of this.slots.values()) {
            // Growth must clear the item below immediately. Only closing a gap eases.
            slot.rise = target >= slot.rise ? target : slot.rise + (target - slot.rise) * amount;
            if (slot.rise - target < 0.5) slot.rise = target;
            target = slot.rise + slot.height + BALANCE.overheadStackGapPx;
        }
    }
}

/** Sprite identity scopes state to an entity and its game, never a speaker id. */
const stacks = new WeakMap<BubbleAnchorSprite, OverheadStack>();

export function overheadStackFor(sprite: BubbleAnchorSprite): OverheadStack {
    let stack = stacks.get(sprite);
    if (!stack) {
        stack = new OverheadStack(() => chatBubbleAnchor(sprite));
        stacks.set(sprite, stack);
    }
    return stack;
}
