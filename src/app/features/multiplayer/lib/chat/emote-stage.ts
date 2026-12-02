import { BALANCE } from '../../../../shared/config/balance.config';
import { PORTRAIT_FALLBACK_EMOTION, resolveEmoteAnimation } from '../../../../shared/config/emotes/emote-registry';
import type { EmoteDef } from '../../../../shared/config/emotes/emote-registry';

/**
 * Performing an emote in a Phaser scene (doc 23 §11.3).
 *
 * This exists so the hub and the dungeon cannot spell the three kinds
 * differently. Both scenes already own a `ChatBubbleManager`, a ghost map
 * and a particle loader; what they do NOT own between them is one answer to
 * "what does `anim.dance` look like", and two answers is how a feature ends
 * up half-working on one map.
 *
 * Everything the scene supplies is a callback, so the whole class is
 * testable against a stub: no Phaser import, no scene type, no sprite.
 *
 * ## The three kinds, and what each one degrades to
 *
 * - `anim` — resolve the row's chain against the speaker's own manifest and
 *   play the first name it holds, then return to idle after
 *   `BALANCE.emoteAnimHoldMs`. A speaker with no driver (a peer whose ghost
 *   is not on this floor) gets the bubble instead.
 * - `portrait` — ask the scene to load the 40×40 portrait, then bubble it.
 *   A species with no portrait manifest, a load that fails, or one that has
 *   not landed within `BALANCE.emotePortraitGraceMs` falls back to the glyph
 *   bubble; `PortraitLoaderService` returns null rather than throwing, so
 *   this path is reached, not crashed into. ONE bubble either way, never the
 *   glyph and then the face.
 * - `emoji` — a PMD row bubbles its glyph AND plays its `Emote_*` particle;
 *   a plain row just bubbles the glyph. The particle is never the only
 *   channel, which is what makes a surface with no particle layer still show
 *   the emote. The two go up TOGETHER, and the scene draws the particle
 *   clear of the bubble — above it, or beside it when above would leave the
 *   screen (owner 2026-09-29, `placeEmoteParticle`). The glyph goes first so
 *   the bubble the particle has to clear already exists.
 *
 * Every path ends in something visible. That is the one invariant worth
 * holding onto here: an emote that resolves to nothing is indistinguishable
 * from a dropped message, and the player just pressed a button.
 */

/** What a scene must hand over to perform an emote for one speaker. */
export interface EmoteStageHooks {
    /**
     * The speaker's animation driver, or null when the scene has no sprite
     * for them (a peer mid-dungeon while we are in the square). Null is the
     * normal case, not an error — it degrades to the bubble.
     */
    driver(speakerId: string): EmoteDriverLike | null;
    /** True when the speaker's sprite holds this animation IN ITS MANIFEST. */
    hasAnimation(speakerId: string, animName: string): boolean;
    /** Bubble text/glyph over the speaker — the scene's ChatBubbleManager. */
    bubble(speakerId: string, text: string, iconTextureKey?: string): void;
    /** Load a portrait texture; resolves to its key, or null if unavailable. */
    loadPortrait?(speakerId: string, emotion: string): Promise<string | null>;
    /** Play a PMD `Emote_*` particle over the speaker. Best-effort. */
    playParticle?(speakerId: string, sheetKey: string): void;
    /** Schedule `cb` in `ms` — the scene's own timer, so shutdown cancels it. */
    delay(ms: number, cb: () => void): void;
    /** App reduced-motion opt-out: shorten the hold (doc 23 §11.2). */
    reducedMotion?: boolean;
}

/**
 * The slice of `PMDAnimationDriver` an emote needs. Narrow on purpose —
 * a stub in a spec is three lines, and nothing here can reach for a method
 * that would make an emote a gameplay action.
 */
export interface EmoteDriverLike {
    playNamed(animName: string, direction: string): void;
    setIdle(direction: string): void;
    /** Which way the speaker is facing right now. */
    direction?: string;
}

export class EmoteStage {
    /**
     * Each speaker's portrait emote still waiting on its load, by a token of
     * its own. A newer emote from the same speaker takes the slot, so the
     * older one's late answer cannot bubble over it.
     */
    private readonly waiting = new Map<string, object>();

    constructor(private readonly hooks: EmoteStageHooks) {}

    /**
     * Perform `def` for `speakerId`. Never throws — a scene calls this from
     * an event handler, and an emote is the least important thing on screen.
     */
    perform(speakerId: string, def: EmoteDef, name: string): void {
        this.waiting.delete(speakerId);
        try {
            switch (def.kind) {
                case 'anim':
                    this.performAnim(speakerId, def, name);
                    return;
                case 'portrait':
                    this.performPortrait(speakerId, def, name);
                    return;
                default:
                    this.performEmoji(speakerId, def);
            }
        } catch {
            // Nothing may still be waiting to bubble over this one.
            this.waiting.delete(speakerId);
            // Last resort: the name in a bubble still tells the party who
            // did what, which is the whole point of the gesture.
            this.hooks.bubble(speakerId, name);
        }
    }

    /**
     * The body animation. The chain is resolved against the MANIFEST, not
     * against what has loaded: a narrowed sprite load is repaired on demand
     * by `PMDAnimationDriver`, so degrading on "not loaded yet" would
     * downgrade an emote the species really does have.
     */
    private performAnim(speakerId: string, def: EmoteDef, name: string): void {
        const driver = this.hooks.driver(speakerId);
        if (!driver) {
            // Not mirrored in this scene — the log already has the line, and
            // the bubble is what a reader of THIS map can still see.
            this.hooks.bubble(speakerId, name);
            return;
        }
        const animName = resolveEmoteAnimation(def, n => this.hooks.hasAnimation(speakerId, n));
        if (!animName) {
            // Unreachable for a real sprite (every chain ends universal) —
            // but a fake/placeholder sprite is a real thing in this codebase.
            this.hooks.bubble(speakerId, def.glyph);
            return;
        }
        const direction = driver.direction ?? 'down';
        driver.playNamed(animName, direction);
        const hold = this.hooks.reducedMotion
            ? BALANCE.emoteAnimReducedMs
            : BALANCE.emoteAnimHoldMs;
        this.hooks.delay(hold, () => {
            // Re-read the driver: the speaker may have walked off, left the
            // party or had their ghost destroyed while the emote played, and
            // idling a destroyed sprite is the classic scene-teardown crash.
            const still = this.hooks.driver(speakerId);
            if (still) still.setIdle(still.direction ?? direction);
        });
    }

    /**
     * The portrait reaction. Asynchronous by nature (a CDN fetch the first
     * time a species shows that face), so it bubbles ONCE, whichever comes
     * first: the portrait, or the glyph after `BALANCE.emotePortraitGraceMs`.
     *
     * It used to put the glyph up at once and swap the portrait in when it
     * landed, and that swap was what a player saw on every first use (owner
     * 2026-12-02: "the emoji first, then the portrait over it"). A cached
     * portrait resolves in microtasks, before the next frame, so it never
     * waits on the grace at all. A portrait that lands AFTER the glyph went
     * up does not replace it: the glyph is this emote's bubble, and the
     * texture the load left in the scene is what the next use shows at once.
     * The wait is a timer, not an animation, so reduced motion has nothing
     * to change here.
     */
    private performPortrait(speakerId: string, def: EmoteDef, name: string): void {
        const load = this.hooks.loadPortrait;
        if (!load) {
            this.hooks.bubble(speakerId, def.glyph);
            return;
        }
        const token = {};
        this.waiting.set(speakerId, token);
        const settle = (text: string, iconTextureKey?: string): void => {
            // Only the speaker's latest emote, and only once: the grace
            // timer and the load both call this, and the later one is a no-op.
            if (this.waiting.get(speakerId) !== token) return;
            this.waiting.delete(speakerId);
            this.hooks.bubble(speakerId, text, iconTextureKey);
        };
        const emotion = def.portrait?.emotion ?? PORTRAIT_FALLBACK_EMOTION;
        this.hooks.delay(BALANCE.emotePortraitGraceMs, () => settle(def.glyph));
        void load(speakerId, emotion)
            .then(key => (key ? settle(name, key) : settle(def.glyph)))
            .catch(() => settle(def.glyph));
    }

    /**
     * The glyph, plus the PMD particle where there is one. Both, never one
     * or the other: the particle is the PMD-native flourish and the glyph is
     * what a log reader, a particle-less surface and a 404 all still get.
     * Glyph FIRST: the scene places the particle clear of that bubble.
     */
    private performEmoji(speakerId: string, def: EmoteDef): void {
        this.hooks.bubble(speakerId, def.glyph);
        if (def.sheet) this.hooks.playParticle?.(speakerId, def.sheet);
    }
}

/** Bubble lifetime for an emote — shorter than a sentence (doc 23 §11). */
export const EMOTE_BUBBLE_MS = BALANCE.emoteBubbleMs;
