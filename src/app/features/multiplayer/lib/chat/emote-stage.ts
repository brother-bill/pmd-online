import { BALANCE } from '../../../../shared/config/balance.config';
import { PORTRAIT_FALLBACK_EMOTION, emoteChoreography, emoteLoops, resolveEmoteAnimation } from '../../../../shared/config/emotes/emote-registry';
import type { EmoteDef } from '../../../../shared/config/emotes/emote-registry';
import {
    LITTLE_DANCE_HOP,
    LITTLE_DANCE_WALK,
    littleDance,
    type LittleDanceDriver,
} from '../../../../shared/lib/cutscene-stage/little-dance';
import type { EmoteHold } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';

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
 * - `anim` — resolve the row's chain against the speaker's own manifest,
 *   fetch that animation if the body's narrowed load does not hold it yet,
 *   then play it HELD (`playEmote`, so a walker idling every frame cannot
 *   cut it off). A gesture (a nod) returns to idle after
 *   `BALANCE.emoteAnimHoldMs`; a row that loops (`EmoteDef.anim.loop`: a
 *   nap, a dance) plays on repeat with no timer at all, until the speaker
 *   moves or acts, which is the body's own walk or next play ending the
 *   hold (owner 2026-12-06: "stay asleep until you move"). Under reduced
 *   motion every row holds `BALANCE.emoteAnimReducedMs` and no longer: an
 *   endless dance or spin is exactly the motion that setting opts out of,
 *   on this screen, whoever performs it. A
 *   chain that only reaches Idle, a sheet that never landed, or a speaker
 *   with no driver (a peer whose ghost is not on this floor) gets a bubble
 *   instead: a body standing at rest shows nothing.
 * - `anim` with a choreography (the little dance, doc 71 §15 item 9) —
 *   `littleDance`, the one the cutscenes play: two held Walk frames and a
 *   Hop, once, each step held as an emote so the walker's own `setIdle`
 *   cannot stand the body up mid-step. A walk or a newer emote ends it where
 *   it is. A body whose driver cannot hold a frame as an emote, or whose
 *   manifest has no Walk, plays the row's chain instead (`Hop -> Idle`).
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
    /**
     * A sound that rings with this speaker's emotes, or null for none: a
     * small cosmetic the scene decides (the town's held bell, doc 71 §15
     * item 15). Asked once per `perform`, so it rings when the emote starts
     * and never on a looping row's repeats, which are the body's own.
     */
    accentSfx?(speakerId: string): string | null;
    /** Play a one-shot sound by key, best-effort; what `accentSfx` names goes here. */
    playSfx?(key: string): void;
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
    /** The way the body faces now (`PMDAnimationDriver.facing`), read when `direction` is absent. */
    readonly facing?: string;
    /**
     * `playNamed`, held against the body's own `setIdle` until `endEmote`
     * (`PMDAnimationDriver.playEmote`), or, for `'until-moved'`, on repeat
     * until the body walks or plays something else. Without it the stage
     * plays `playNamed`, which a body that re-idles every frame cuts off at
     * once.
     */
    playEmote?(animName: string, direction: string, hold: EmoteHold): void;
    /** End the held emote and rest (`PMDAnimationDriver.endEmote`). */
    endEmote?(direction: string): void;
    /** Can the body play this animation NOW: its sheet loaded (`PMDAnimationDriver.hasAnimation`)? */
    hasAnimation?(animName: string, direction: string): boolean;
    /** Fetch animations the body's narrowed load lacks (`PMDAnimationDriver.preloadAnimations`). */
    preloadAnimations?(names: readonly string[]): Promise<void>;
    /**
     * Show one frame of an animation and hold it, as an emote for
     * `emoteHoldMs` (`PMDAnimationDriver.holdFrame`): the little dance's steps.
     */
    holdFrame?(animName: string, direction: string, frame: number, emoteHoldMs?: number): boolean;
    /** Is an emote still holding the body (`PMDAnimationDriver.emoteHolding`)? */
    readonly emoteHolding?: boolean;
    /** Frames in one Walk cycle (`PMDAnimationDriver.getWalkFrameCount`). */
    getWalkFrameCount?(): number;
    /** Length in ms of one play of an animation; 0 with no timing (`PMDAnimationDriver.getAnimDurationMs`). */
    getAnimDurationMs?(animName: string): number;
}

/** The animations the little dance plays, both in every sprite (`UNIVERSAL_ANIMATIONS`). */
const LITTLE_DANCE_NAMES: readonly string[] = [LITTLE_DANCE_WALK, LITTLE_DANCE_HOP];

export class EmoteStage {
    /**
     * Each speaker's portrait emote still waiting on its load, by a token of
     * its own. A newer emote from the same speaker takes the slot, so the
     * older one's late answer cannot bubble over it.
     */
    private readonly waiting = new Map<string, object>();
    /**
     * Each speaker's timed animation emote on the body now, by a token of
     * its own: an older emote's hold timer must not end a newer one early
     * (a looping one included, which has no timer and so no entry).
     */
    private readonly holding = new Map<string, object>();

    constructor(private readonly hooks: EmoteStageHooks) {}

    /**
     * Perform `def` for `speakerId`. Never throws — a scene calls this from
     * an event handler, and an emote is the least important thing on screen.
     */
    perform(speakerId: string, def: EmoteDef, name: string): void {
        this.waiting.delete(speakerId);
        this.playAccent(speakerId);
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
     * The speaker's accent sound, once, as the emote starts. Kept out of the
     * emote's own try: a sound that fails must not turn the emote into its
     * last-resort name bubble, and the emote must not lose its sound to a
     * bubble that fails.
     */
    private playAccent(speakerId: string): void {
        const play = this.hooks.playSfx;
        if (!play) return;
        try {
            const key = this.hooks.accentSfx?.(speakerId);
            if (key) play(key);
        } catch {
            // A cosmetic: the emote goes on without it.
        }
    }

    /**
     * The body animation. The chain is resolved against the MANIFEST, not
     * against what has loaded: a narrowed sprite load is repaired on demand
     * by `PMDAnimationDriver`, so degrading on "not loaded yet" would
     * downgrade an emote the species really does have.
     *
     * The repair is waited for here rather than left to the driver. A town
     * walker loads `HUB_PLAYER_ANIMATIONS` (Idle, Walk and three swings), so
     * the first Nap of a session asked for a Sleep sheet that was not there,
     * and the driver played its stand-in, Idle, while the sheet loaded: the
     * body never moved (owner 2026-12-03). Waiting a CDN round trip is the
     * price of the first use of each animation; a cached sheet plays at once.
     */
    private performAnim(speakerId: string, def: EmoteDef, name: string): void {
        const driver = this.hooks.driver(speakerId);
        if (!driver) {
            // Not mirrored in this scene: the bubble is what a reader of THIS
            // map can still see.
            this.hooks.bubble(speakerId, name);
            return;
        }
        if (emoteChoreography(def) === 'little-dance' && this.canDance(speakerId, driver)) {
            this.performLittleDance(speakerId, def, driver);
            return;
        }
        const animName = resolveEmoteAnimation(def, n => this.hooks.hasAnimation(speakerId, n));
        if (!animName || animName === 'Idle') {
            // Nothing in the chain but the body's own rest (or, for a fake or
            // placeholder sprite, nothing at all): a body standing still is
            // not an emote anyone can see, so the glyph says it instead.
            this.hooks.bubble(speakerId, def.glyph);
            return;
        }
        const direction = driver.direction ?? driver.facing ?? 'down';
        if (driver.preloadAnimations && driver.hasAnimation && !driver.hasAnimation(animName, direction)) {
            const token = {};
            this.waiting.set(speakerId, token);
            void driver
                .preloadAnimations([animName])
                .catch(() => undefined)
                .then(() => {
                    // A newer emote from this speaker took the slot meanwhile.
                    if (this.waiting.get(speakerId) !== token) return;
                    this.waiting.delete(speakerId);
                    this.playAnim(speakerId, def, animName, direction);
                })
                .catch(() => this.hooks.bubble(speakerId, def.glyph));
            return;
        }
        this.playAnim(speakerId, def, animName, direction);
    }

    /**
     * Play the resolved animation, held, and end it after the hold; a
     * looping row is never ended here (see the file header).
     */
    private playAnim(speakerId: string, def: EmoteDef, animName: string, direction: string): void {
        // Re-read: the speaker may have left while the sheet loaded.
        const driver = this.hooks.driver(speakerId);
        if (!driver) return;
        if (driver.hasAnimation && !driver.hasAnimation(animName, direction)) {
            // The sheet never landed (a 404, a timeout): the driver's
            // stand-in is the body at rest, which shows nothing.
            this.hooks.bubble(speakerId, def.glyph);
            return;
        }
        // A body with no `playEmote` cannot repeat or hold anything, so a
        // looping row there is timed like a gesture rather than left to end
        // on whatever frame its one play stops on.
        const hold: EmoteHold = this.hooks.reducedMotion
            ? BALANCE.emoteAnimReducedMs
            : emoteLoops(def) && driver.playEmote
              ? 'until-moved'
              : BALANCE.emoteAnimHoldMs;
        if (driver.playEmote) driver.playEmote(animName, direction, hold);
        else driver.playNamed(animName, direction);
        if (hold === 'until-moved') {
            // Nothing to end on a timer, and an older gesture's timer must
            // not stand this one up.
            this.holding.delete(speakerId);
            return;
        }
        const token = {};
        this.holding.set(speakerId, token);
        this.hooks.delay(hold, () => {
            if (this.holding.get(speakerId) !== token) return;
            this.holding.delete(speakerId);
            // Re-read the driver: the speaker may have walked off, left the
            // party or had their ghost destroyed while the emote played, and
            // idling a destroyed sprite is the classic scene-teardown crash.
            const still = this.hooks.driver(speakerId);
            if (!still) return;
            const facing = still.direction ?? direction;
            if (still.endEmote) still.endEmote(facing);
            else still.setIdle(facing);
        });
    }

    /**
     * Can this body play the little dance as an emote: hold a frame against
     * its own rest, say when that hold has been let go, and play a held Hop?
     * A body that cannot (a test double, a driver from before the dance)
     * plays the row's chain instead.
     */
    private canDance(speakerId: string, driver: EmoteDriverLike): boolean {
        return (
            !!driver.holdFrame &&
            !!driver.playEmote &&
            typeof driver.emoteHolding === 'boolean' &&
            this.hooks.hasAnimation(speakerId, LITTLE_DANCE_WALK)
        );
    }

    /**
     * The little dance, as an emote: the Walk and Hop sheets first (a town
     * walker's narrowed load has no Hop), then `littleDance` on the body,
     * once. As `performAnim`, the first use of a session waits a CDN round
     * trip for the sheets rather than dancing the driver's stand-in.
     */
    private performLittleDance(speakerId: string, def: EmoteDef, driver: EmoteDriverLike): void {
        const direction = driver.direction ?? driver.facing ?? 'down';
        const missing = LITTLE_DANCE_NAMES.filter(
            anim => this.hooks.hasAnimation(speakerId, anim) && driver.hasAnimation?.(anim, direction) === false,
        );
        if (!driver.preloadAnimations || missing.length === 0) {
            this.danceOn(speakerId, def, driver, direction);
            return;
        }
        const token = {};
        this.waiting.set(speakerId, token);
        void driver
            .preloadAnimations(missing)
            .catch(() => undefined)
            .then(() => {
                if (this.waiting.get(speakerId) !== token) return;
                this.waiting.delete(speakerId);
                // Re-read: the speaker may have left while the sheets loaded.
                const still = this.hooks.driver(speakerId);
                if (still) this.danceOn(speakerId, def, still, direction);
            })
            .catch(() => this.hooks.bubble(speakerId, def.glyph));
    }

    /**
     * One little dance on `driver`. It stops where it is once the speaker
     * moves or acts (the held step or Hop let go), emotes again, or leaves
     * the scene: `alive` is the dance's own check before each step.
     */
    private danceOn(speakerId: string, def: EmoteDef, driver: EmoteDriverLike, direction: string): void {
        const token = {};
        this.holding.set(speakerId, token);
        const tuning = BALANCE.littleDance;
        // Has the dance a hold on the body now? Then a hold let go is the
        // player walking off (or playing something else), not the dance.
        let held = false;
        const ours = () => this.holding.get(speakerId) === token && this.hooks.driver(speakerId) === driver;
        const alive = () => ours() && !(held && driver.emoteHolding === false);
        const body: LittleDanceDriver = {
            holdFrame: (anim, dir, frame) => {
                held = driver.holdFrame?.(anim, dir, frame, tuning.stepMs) === true;
                return held;
            },
            playNamed: (anim, dir) => {
                driver.playEmote?.(anim, dir, tuning.hopMaxMs);
                held = true;
            },
            setIdle: dir => {
                held = false;
                driver.endEmote?.(dir);
                driver.setIdle(dir);
            },
            hasAnimationInManifest: anim => this.hooks.hasAnimation(speakerId, anim),
            getAnimDurationMs: anim => driver.getAnimDurationMs?.(anim) ?? 0,
            getWalkFrameCount: () => driver.getWalkFrameCount?.() ?? 4,
            ...(driver.preloadAnimations ? { preloadAnimations: (names: readonly string[]) => driver.preloadAnimations!(names) } : {}),
        };
        void littleDance(body, {
            facing: direction as Direction8,
            reducedMotion: this.hooks.reducedMotion === true,
            wait: ms => new Promise<void>(resolve => this.hooks.delay(ms, resolve)),
            alive,
        })
            .catch(() => {
                if (ours()) this.hooks.bubble(speakerId, def.glyph);
            })
            .finally(() => {
                if (this.holding.get(speakerId) === token) this.holding.delete(speakerId);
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
        // A plain glyph's body gesture goes with the bubble; one with no body here to do it is the bubble alone.
        const gesture = this.hooks.driver(speakerId) && resolveEmoteAnimation(def, name => this.hooks.hasAnimation(speakerId, name));
        if (gesture && gesture !== 'Idle') this.performAnim(speakerId, def, def.glyph);
    }
}

/** Bubble lifetime for an emote — shorter than a sentence (doc 23 §11). */
export const EMOTE_BUBBLE_MS = BALANCE.emoteBubbleMs;
