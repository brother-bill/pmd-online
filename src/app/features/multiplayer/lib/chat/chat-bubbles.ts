import type { OverheadPoint } from './bubble-anchor';
import type { OverheadStack } from './overhead-stack';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Per-scene chat bubble bookkeeping (doc 23 §2): one bubble per speaker,
 * a second message replaces the first, every bubble dies on a timer, and
 * destroyAll() is the scene-shutdown guarantee (bubbles must never leak
 * across scene visits — asserted by chat-bubbles.spec with a stub scene).
 *
 * The Phaser drawing lives in speech-bubble.ts; this class only needs a
 * factory and a timer source, so the spec can stub both.
 */
export interface BubbleLike {
    /** `rotation` only under a turned view (`OverheadPoint`). */
    setPosition(x: number, y: number, rotation?: number): void;
    destroy(): void;
    /** Crispness/geometry readout for `__pmdTestApi.chatBubbles()` (optional
     *  so a spec's stub bubble stays two lines). */
    metrics?(): unknown;
    /** Frame size above the tail tip, world px (the anchor is the tip). */
    extent?(): { width: number; height: number };
}

export interface BubbleTimerScene {
    time: { delayedCall(ms: number, cb: () => void): unknown };
}

/** A stale speaker lookup must not break the scene's per-frame follow hook. */
export function resolveBubbleAnchor(
    getAnchor: () => OverheadPoint | null,
): OverheadPoint | null {
    try {
        const anchor = getAnchor();
        return anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) ? anchor : null;
    } catch {
        return null;
    }
}

/**
 * How long a chat line stays up: a floor plus reading time per character,
 * capped (`BALANCE.chatBubbleMinMs` / `PerCharMs` / `MaxMs`).
 */
export function chatBubbleLifetimeMs(text: string): number {
    return Math.min(
        BALANCE.chatBubbleMaxMs,
        BALANCE.chatBubbleMinMs + text.length * BALANCE.chatBubblePerCharMs,
    );
}

export class ChatBubbleManager {
    private bubbles = new Map<string, { bubble: BubbleLike; text: string; token: object; stack?: OverheadStack; offset?: () => { x: number; y: number } }>();

    constructor(
        private readonly scene: BubbleTimerScene,
        /** `iconKey` draws a loaded texture instead of the text (doc 23 §11). */
        private readonly createBubble: (text: string, iconKey?: string, maxWidthPx?: number) => BubbleLike,
        private readonly stackFor?: (key: string) => OverheadStack | null,
    ) {}

    /**
     * Show (or replace) the bubble for a speaker key ('self' or a peer id).
     *
     * `iconKey` is the portrait-reaction seam (doc 23 §11.1): hand it a
     * loaded texture and the frame holds the portrait (`emotePortraitWorldPx`) instead of text.
     * The text is still passed, and is still what the bubble falls back to
     * when the texture is not in the scene.
     *
     * `lifetimeMs` overrides the per-character reading time, because an
     * emote is not read — it is seen. A glyph would otherwise get the
     * shortest possible bubble on a formula meant for sentences.
     *
     * `offset` moves the bubble off its anchor, asked every frame in world px
     * (a shouted line's shake), and `maxWidthPx` is a wrap width of its own.
     */
    show(
        key: string,
        text: string,
        options?: { iconKey?: string; lifetimeMs?: number; offset?: () => { x: number; y: number }; maxWidthPx?: number },
    ): void {
        this.destroyOne(key);
        const bubble = options?.maxWidthPx === undefined
            ? this.createBubble(text, options?.iconKey)
            : this.createBubble(text, options.iconKey, options.maxWidthPx);
        const token = {};
        const stack = this.stackFor?.(key) ?? undefined;
        stack?.show(token, bubble.extent?.().height ?? 0);
        this.bubbles.set(key, { bubble, text, token, stack, offset: options?.offset });
        const lifetime =
            options?.lifetimeMs ??
            chatBubbleLifetimeMs(text);
        this.scene.time.delayedCall(lifetime, () => {
            // A replacement message re-keyed this slot — only expire our own
            if (this.bubbles.get(key)?.token === token) this.destroyOne(key);
        });
    }

    /**
     * Glue bubbles to their (moving) speakers — call from `postupdate`, the
     * same hook the hub interact prompt uses (update() lags a physics step).
     * `getAnchor` returns null when the speaker has no sprite this frame;
     * the bubble is dropped rather than left floating at a stale spot.
     */
    updatePositions(getAnchor: (key: string) => OverheadPoint | null): void {
        for (const [key, entry] of this.bubbles) {
            const { bubble, token } = entry;
            const at = resolveBubbleAnchor(() => {
                const anchor = getAnchor(key);
                if (!anchor) return null;
                const stack = this.stackFor?.(key) ?? undefined;
                if (entry.stack !== stack) entry.stack?.remove(token);
                entry.stack = stack;
                stack?.show(token, bubble.extent?.().height ?? 0);
                return stack?.position(token) ?? anchor;
            });
            const off = at && entry.offset?.();
            if (at?.rotation) bubble.setPosition(at.x + (off?.x ?? 0), at.y + (off?.y ?? 0), at.rotation);
            else if (at) bubble.setPosition(at.x + (off?.x ?? 0), at.y + (off?.y ?? 0));
            else this.destroyOne(key);
        }
    }

    /**
     * The speaker's live bubble as a size above its anchor (the tail tip),
     * or null if they have none. Relative on purpose: a bubble created this
     * frame has not been positioned yet, and the caller knows the anchor.
     */
    extentOf(key: string): { width: number; height: number } | null {
        return this.bubbles.get(key)?.bubble.extent?.() ?? null;
    }

    count(): number {
        return this.bubbles.size;
    }

    /**
     * Who is bubbling what, with each bubble's own crispness readout — canvas
     * text is unreachable from the DOM, so this is what `chatBubbles()` in
     * `__pmdTestApi` hands a Playwright probe (W7a).
     */
    describe(): { speakerId: string; text: string; metrics: unknown }[] {
        return [...this.bubbles].map(([speakerId, { bubble, text }]) => ({
            speakerId,
            text,
            metrics: bubble.metrics?.() ?? null,
        }));
    }

    destroyOne(key: string): void {
        const existing = this.bubbles.get(key);
        if (!existing) return;
        this.bubbles.delete(key);
        existing.stack?.remove(existing.token);
        existing.bubble.destroy();
    }

    /** Scene shutdown / floor teardown — nothing may survive this. */
    destroyAll(): void {
        for (const key of this.bubbles.keys()) this.destroyOne(key);
    }
}
