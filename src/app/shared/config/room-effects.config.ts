/**
 * What a room DOES, on top of what it looks like (design doc 31 §2.2, D3).
 *
 * A wallpaper, a floor or a carpet may carry a small bundle of room-scoped
 * effects: particles drifting through the air, a track playing while you are
 * inside, a tag the residents read, a tint over the whole picture. The doc's
 * one hard rule is repeated here because it is the rule somebody will be
 * tempted to break: **effects are cosmetic-plus, never a combat or economy
 * stat**. Nothing in this file may ever be read by the turn system, the
 * market, the dojo or a mission reward — a room that made you stronger would
 * turn a decorating choice into a build choice, and the whole catalogue would
 * have to be balanced instead of drawn.
 *
 * The vocabulary is CLOSED (four unions), and every member resolves through a
 * table in this file, so "what does `light: 'candle'` mean" has exactly one
 * answer and a row cannot invent a colour of its own.
 *
 * The declarations live on rows — `SwatchDef.effects` and
 * `FurnitureDef.effects` — and on the furniture sets table
 * (`furniture-sets.config.ts`, doc 58 §4.2.1: a completed set fills only what
 * the surfaces leave empty), and `features/home/lib/room-effects.ts` resolves
 * the room's single set of effects from them. This file is types and tables
 * only, with no imports at all, because every one of those tables imports it.
 */

/**
 * A particle overlay drifting through the room — ONE per room (doc 31 §2.2).
 *
 * The values are `particle/manifest.json` SHORT keys, resolved through
 * `ParticleLoaderService.resolveParticleKey` at mount time rather than
 * spelled with a `.None`/`.Dir8` suffix here: the suffix is a fact about how
 * the dump cut that sheet, and a wrong guess would be an ambience that
 * silently never plays.
 */
export type RoomAmbience = 'petals' | 'fireflies' | 'sparkles' | 'snow' | 'music';

/** Short particle key per ambience — doc 31 §2.2 names all five. */
export const AMBIENCE_PARTICLE: Record<RoomAmbience, string> = {
    petals: 'Petal_Dance_Flower_Pink',
    fireflies: 'Light_Ball_Yellow',
    sparkles: 'Event_Gather_Sparkle',
    snow: 'Snow',
    music: 'Music_Notes',
};

/**
 * How big one emitter draws, relative to the sheet's own frame.
 *
 * `Light_Ball_Yellow` is a combat orb and a firefly is a speck, so the doc
 * says "Light_Ball_Yellow scaled as fireflies" — this is that scale, and it
 * is per-ambience because a petal at 0.35 would be invisible.
 */
export const AMBIENCE_SCALE: Record<RoomAmbience, number> = {
    petals: 0.7,
    fireflies: 0.35,
    sparkles: 0.6,
    snow: 0.8,
    music: 0.6,
};

/**
 * How many emitters a room gets. Small on purpose: this is ambience behind
 * the furniture, not a weather system, and every one of them is a looping
 * sprite on a scene that is already drawing a room, its residents and a
 * walker.
 */
export const AMBIENCE_EMITTERS = 5;

/**
 * A tag the residents read for their idle set (doc 31 §2.2's `residentMood`).
 *
 * Named for the ROOM's character rather than for an animation, so a mood can
 * grow a second behaviour (the wander cadence below) without its name going
 * stale.
 */
export type RoomMood = 'cosy' | 'lively' | 'restful' | 'solemn';

/** What a mood does to the residents standing in the room. */
export interface MoodBehaviour {
    /**
     * Animation the residents hold between steps. `PMDAnimationDriver` falls
     * back to a loaded animation and repairs the real one on demand, so a
     * species whose dump has no `Sleep` degrades to its idle rather than
     * rendering nothing.
     */
    idleAnim: string;
    /** Milliseconds between wander steps (the scene's own default is 4200). */
    wanderMs: number;
    /**
     * Sprite animation set to load for a resident in this room. Named sets
     * only (CLAUDE.md: never a FULL variant), and never a guessed narrow one
     * — this is `HUB_NPC_ANIMATIONS` plus at most the one name the mood
     * actually plays.
     */
    animations: readonly string[];
}

/** The base every mood extends: what a resident did before D3. */
const BASE_ANIMATIONS: readonly string[] = ['Idle', 'Walk'];

export const MOOD_BEHAVIOUR: Record<RoomMood, MoodBehaviour> = {
    // A warm room: the residents settle and drift a little slower than the
    // scene's default, which reads as "at home" rather than "idle".
    cosy: { idleAnim: 'Idle', wanderMs: 5200, animations: BASE_ANIMATIONS },
    // Music, sparkles, a party: they move about twice as often.
    lively: { idleAnim: 'Idle', wanderMs: 2400, animations: BASE_ANIMATIONS },
    // A bedroom: they sleep where they stand and almost never move.
    restful: { idleAnim: 'Sleep', wanderMs: 12_000, animations: [...BASE_ANIMATIONS, 'Sleep'] },
    // A shrine, a vault, a moonlit hall: still, but awake.
    solemn: { idleAnim: 'Idle', wanderMs: 9000, animations: BASE_ANIMATIONS },
};

/** An ambient tint over the room (doc 31 §2.2: "dawn / candle / moonlit"). */
export type RoomLight = 'dawn' | 'candle' | 'moonlit' | 'gloom';

/**
 * The tint, as a colour and the alpha it is laid over the room at.
 *
 * Alphas are deliberately low. This draws OVER the room, including the text
 * on a placeholder's label and a resident's sprite, so anything heavy enough
 * to read as "lighting" is also heavy enough to fail WCAG 1.4.3 on the
 * labels underneath it. A tint is a suggestion of light, not a filter.
 */
export interface RoomLightTint {
    colour: number;
    alpha: number;
}

export const LIGHT_TINT: Record<RoomLight, RoomLightTint> = {
    dawn: { colour: 0xffd2a1, alpha: 0.14 },
    candle: { colour: 0xffb861, alpha: 0.16 },
    moonlit: { colour: 0x8fa8ff, alpha: 0.16 },
    gloom: { colour: 0x4a4668, alpha: 0.18 },
};

/**
 * What a swatch or a rug row declares (doc 31 §2.2).
 *
 * Every field is optional and every field resolves independently: a floor
 * that names only `bgm` does not stop a carpet's `ambience` from winning the
 * room, which is what makes two rows compose instead of one shadowing the
 * other. `bgm` is a `sound/manifest.json` track id — the same strings
 * `music-registry.ts` holds — and is played through `MusicService` (HTMLAudio),
 * never through Phaser's sound manager.
 */
export interface RoomEffects {
    ambience?: RoomAmbience;
    bgm?: string;
    mood?: RoomMood;
    light?: RoomLight;
}

/** The fields, in one place, so a resolver cannot forget one. */
export const ROOM_EFFECT_FIELDS = ['ambience', 'bgm', 'mood', 'light'] as const;

/** Behaviour for a room's mood — the scene's defaults when there is none. */
export function moodBehaviour(mood: RoomMood | undefined): MoodBehaviour | undefined {
    return mood ? MOOD_BEHAVIOUR[mood] : undefined;
}
