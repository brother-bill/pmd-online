import { BALANCE } from '../../config/balance.config';
import { PORTRAIT_FALLBACK_EMOTION, resolveEmoteAnimation } from '../../config/emote-registry';
import type { EmoteDef } from '../../config/emote-registry';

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
 *   A species with no portrait manifest, or a load that fails, falls back to
 *   the glyph bubble; `PortraitLoaderService` returns null rather than
 *   throwing, so this path is reached, not crashed into.
 * - `emoji` — a PMD row plays its `Emote_*` particle over the head, THEN
 *   bubbles its glyph; a plain row just bubbles the glyph. The particle is
 *   never the only channel, which is what makes a surface with no particle
 *   layer still show the emote. "Then", not "and": the sheet and the bubble
 *   are both drawn over the head, and together they overlap (owner
 *   2026-09-29 chose to sequence them). The glyph goes up the moment the
 *   particle ends, fails to load, or is not played at all — and at the
 *   latest `BALANCE.emoteParticleBubbleMaxWaitMs` after the press.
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
    /**
     * Play a PMD `Emote_*` particle over the speaker. Best-effort: resolves
     * (or rejects) when it is over, and returns null when nothing played —
     * no sprite for the speaker here — so the glyph need not wait.
     */
    playParticle?(speakerId: string, sheetKey: string): Promise<unknown> | null;
    /**
     * A count that moves every time a bubble goes up over this speaker. A
     * glyph that waited out a particle is dropped if it moved: the speaker
     * said something since, and that line is the newer one.
     */
    bubbleRevision?(speakerId: string): number;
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
     * The glyph each speaker's newest particle is holding back. A second
     * emote replaces the token, so a slow first sheet cannot land its glyph
     * over the second emote.
     */
    private readonly pendingGlyph = new Map<string, object>();

    constructor(private readonly hooks: EmoteStageHooks) {}

    /**
     * Perform `def` for `speakerId`. Never throws — a scene calls this from
     * an event handler, and an emote is the least important thing on screen.
     */
    perform(speakerId: string, def: EmoteDef, name: string): void {
        this.pendingGlyph.delete(speakerId);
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
     * The portrait reaction. Asynchronous by nature (it is a CDN fetch), so
     * the glyph bubble goes up FIRST and the portrait replaces it when it
     * lands — an emote that appears half a second after the button reads as
     * lag, and one that never appears reads as broken.
     */
    private performPortrait(speakerId: string, def: EmoteDef, name: string): void {
        this.hooks.bubble(speakerId, def.glyph);
        const load = this.hooks.loadPortrait;
        if (!load) return;
        const emotion = def.portrait?.emotion ?? PORTRAIT_FALLBACK_EMOTION;
        void load(speakerId, emotion)
            .then(key => {
                if (key) this.hooks.bubble(speakerId, name, key);
            })
            .catch(() => {
                /* the glyph bubble is already up — that IS the fallback */
            });
    }

    /**
     * The PMD particle where there is one, then the glyph. Both, never one
     * or the other: the particle is the PMD-native flourish and the glyph is
     * what a log reader, a particle-less surface and a 404 all still get.
     */
    private performEmoji(speakerId: string, def: EmoteDef): void {
        const playing = def.sheet ? this.hooks.playParticle?.(speakerId, def.sheet) : null;
        if (!playing) {
            this.hooks.bubble(speakerId, def.glyph);
            return;
        }
        const token = {};
        this.pendingGlyph.set(speakerId, token);
        const revision = this.hooks.bubbleRevision?.(speakerId);
        const showGlyph = (): void => {
            if (this.pendingGlyph.get(speakerId) !== token) return;
            this.pendingGlyph.delete(speakerId);
            if (this.hooks.bubbleRevision?.(speakerId) !== revision) return;
            this.hooks.bubble(speakerId, def.glyph);
        };
        playing.then(showGlyph, showGlyph);
        // A sheet still on the wire, or one whose sprite a teardown took
        // before it could report its end, must not keep the glyph forever.
        this.hooks.delay(BALANCE.emoteParticleBubbleMaxWaitMs, showGlyph);
    }
}

/** Bubble lifetime for an emote — shorter than a sentence (doc 23 §11). */
export const EMOTE_BUBBLE_MS = BALANCE.emoteBubbleMs;
