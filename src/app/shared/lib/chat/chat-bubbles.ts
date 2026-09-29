import { BALANCE } from '../../config/balance.config';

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
    setPosition(x: number, y: number): void;
    destroy(): void;
    /** Crispness/geometry readout for `__pmdTestApi.chatBubbles()` (optional
     *  so a spec's stub bubble stays two lines). */
    metrics?(): unknown;
    /** World y of the frame's top edge, where it was last positioned. */
    topY?(): number;
}

export interface BubbleTimerScene {
    time: { delayedCall(ms: number, cb: () => void): unknown };
}

export class ChatBubbleManager {
    private bubbles = new Map<string, { bubble: BubbleLike; text: string; token: object }>();
    /** Bubbles ever shown per speaker — see `revision()`. */
    private shown = new Map<string, number>();

    constructor(
        private readonly scene: BubbleTimerScene,
        /** `iconKey` draws a loaded texture instead of the text (doc 23 §11). */
        private readonly createBubble: (text: string, iconKey?: string) => BubbleLike,
    ) {}

    /**
     * Show (or replace) the bubble for a speaker key ('self' or a peer id).
     *
     * `iconKey` is the portrait-reaction seam (doc 23 §11.1): hand it a
     * loaded texture and the frame holds a 40x40 portrait instead of text.
     * The text is still passed, and is still what the bubble falls back to
     * when the texture is not in the scene.
     *
     * `lifetimeMs` overrides the per-character reading time, because an
     * emote is not read — it is seen. A glyph would otherwise get the
     * shortest possible bubble on a formula meant for sentences.
     */
    show(key: string, text: string, options?: { iconKey?: string; lifetimeMs?: number }): void {
        this.destroyOne(key);
        this.shown.set(key, this.revision(key) + 1);
        const bubble = this.createBubble(text, options?.iconKey);
        const token = {};
        this.bubbles.set(key, { bubble, text, token });
        const lifetime =
            options?.lifetimeMs ??
            BALANCE.chatBubbleMinMs + text.length * BALANCE.chatBubblePerCharMs;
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
    updatePositions(getAnchor: (key: string) => { x: number; y: number } | null): void {
        for (const [key, { bubble }] of this.bubbles) {
            const anchor = getAnchor(key);
            if (anchor) bubble.setPosition(anchor.x, anchor.y);
            else this.destroyOne(key);
        }
    }

    /**
     * How many bubbles this speaker has had. Something that means to bubble
     * LATER (an emote glyph waiting out its particle) reads it first and
     * stands down if it moved, rather than covering a newer line.
     */
    revision(key: string): number {
        return this.shown.get(key) ?? 0;
    }

    /** Top edge of the speaker's live bubble in world px, or null if none. */
    topOf(key: string): number | null {
        return this.bubbles.get(key)?.bubble.topY?.() ?? null;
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
        existing.bubble.destroy();
    }

    /** Scene shutdown / floor teardown — nothing may survive this. */
    destroyAll(): void {
        for (const { bubble } of this.bubbles.values()) bubble.destroy();
        this.bubbles.clear();
    }
}
