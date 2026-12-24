import { BALANCE } from '../balance.config';
import { DOJO_BELTS } from '../dojo/dojo.config';
import type { DojoBelt } from '../dojo/dojo.config';
import { FLOWER_SPECIES } from '../flower-genetics';
import type { FlowerSpecies } from '../flower-genetics';

/**
 * The emote catalogue (doc 23 §11, W7b).
 *
 * An emote is a CHAT ENTRY — kind `'e'` on the same payload Quick Chat and
 * Team Talk ride. Everything here is data: the wire only ever carries an
 * `id` out of this file, so a peer can no more mint an emote than it can
 * mint a Quick Chat phrase, and a row this build does not know is dropped
 * on receive rather than rendered.
 *
 * ## The three kinds, and why each one needs a degrade
 *
 * `anim` — the sender's own Pokemon plays a SpriteCollab animation in
 * place. The owner's ask named "Pose, Sleep, Laugh, Cry, Dance, Nod,
 * Shake"; the dump does not have that shelf. Sampling 55 species'
 * `sprites/<dex>/manifest.json` against the live CDN (2026-09-15):
 *
 * - 55/55 — Idle, Walk, Hop, Sleep, Hurt, Swing, Rotate, Attack, Charge,
 *   Double. These are `UNIVERSAL_ANIMATIONS` below.
 * - 37-40/55 — Pose, Nod, Sit, Eat, Laying, Wake, Cringe, LookUp,
 *   DeepBreath, Faint, Trip, Pain, Head, Float, LeapForth, LostBalance,
 *   Pull, Sink, HitGround, Tumble, TumbleBack, EventSleep. (These are the
 *   species with a "full" sheet; the ~15 that lack them are the small
 *   sprite sets.)
 * - 1-11/55 — Strike, Withdraw, QuickStrike, SpAttack, Shake, RearUp,
 *   Appeal, Shock, Dance, MultiStrike, Twirl, Kick, Slam, Lick...
 * - **Laugh and Cry do not exist for any species.**
 *
 * So a row names a chain, not an animation: `Dance -> Twirl -> Rotate ->
 * Idle` means a Bellossom really dances and a Geodude really spins, and
 * neither renders nothing. `PMDAnimationDriver` already degrades and
 * self-repairs (the sprite-load rule in CLAUDE.md) — the chain is a choice
 * about WHAT it degrades to, not a second safety net, and
 * `emote-registry.spec.ts` holds every chain's last entry to
 * `UNIVERSAL_ANIMATIONS`.
 *
 * `portrait` — the species' 40x40 portrait pops in the bubble frame. The
 * same 55-species sample over `portraits/<dex>/manifest.json`: the sixteen
 * standard emotions are 53-55/55 (`Normal` 55, Happy/Inspired/Pain/
 * Surprised 54, the rest 53) and `Special0-3` are 5-11/55 and unused here.
 * Every portrait row degrades to `Normal`; a species with no portrait
 * manifest at all falls back to the row's glyph, which is why a portrait
 * row carries one.
 *
 * `emoji` — two flavours of one thing, because they are one thing to the
 * player. A curated set of text glyphs, and the NINE `Emote_*` particle
 * sheets the dump actually carries (probed on the CDN 2026-09-15:
 * Angry, Exclaim, Glowing, Happy, Notice, Question, Shock, Sweatdrop,
 * Sweating). A PMD row carries a sheet key AND a glyph — the sheet plays
 * over the speaker's head where a particle layer exists, the glyph is what
 * the log line, the wheel slot and a particle-less surface read. An emote
 * is never mute.
 *
 * ## Where they come from (doc 23 §11.4)
 *
 * `source` is the single source of truth and the prize tables read IT,
 * never the other way round — one place to add a row, and no chance of a
 * shop price and a dojo belt claiming the same emote. Ownership is DERIVED
 * from records already on disk (belts, bought prizes, the Garden Ledger)
 * and unioned with the stored purchases, which is `ChatService`'s proven
 * shape: idempotent, reload-safe, and no new record anywhere. A `story` row
 * is the story's own record: the beat it names has played on this save.
 *
 * ## Choreography
 *
 * One row is more than one animation: the little dance (doc 71 §15 item 9,
 * `little-dance.ts`) is two held frames of the Walk cycle and a Hop, the
 * choreography the hero's cutscenes play. Its row names it
 * (`anim.choreography`) AND a chain like any other (`Hop -> Idle`), and the
 * chain is what a surface that cannot play a choreography shows instead:
 * a body whose driver cannot hold a frame, the club, the Wares preview.
 */

export type EmoteKind = 'anim' | 'portrait' | 'emoji';

/** Animations every sprite in the dump has — the floor a chain must reach. */
export const UNIVERSAL_ANIMATIONS: readonly string[] = [
    'Attack',
    'Charge',
    'Double',
    'Hop',
    'Hurt',
    'Idle',
    'Rotate',
    'Sleep',
    'Swing',
    'Walk',
];

/**
 * Every animation name observed across the 55-species sample, universal or
 * not. The spec checks chain members against this, so a typo ('Poose') is
 * caught here rather than becoming a silent degrade in play.
 */
export const KNOWN_ANIMATIONS: readonly string[] = [
    ...UNIVERSAL_ANIMATIONS,
    'Appeal',
    'Bite',
    'Cringe',
    'Dance',
    'DeepBreath',
    'Eat',
    'Emit',
    'EventSleep',
    'Faint',
    'Float',
    'Head',
    'HitGround',
    'Hover',
    'Kick',
    'Laying',
    'LeapForth',
    'Lick',
    'LookUp',
    'LostBalance',
    'MultiScratch',
    'MultiStrike',
    'Nod',
    'Pain',
    'Pose',
    'Pull',
    'Punch',
    'QuickStrike',
    'RearUp',
    'Rumble',
    'Shake',
    'Shock',
    'Shoot',
    'Sink',
    'Sit',
    'Slam',
    'SpAttack',
    'Stomp',
    'Strike',
    'Swell',
    'TailWhip',
    'Trip',
    'Tumble',
    'TumbleBack',
    'Twirl',
    'Wake',
    'Withdraw',
];

/** The portrait emotion every species has — the degrade floor for `portrait`. */
export const PORTRAIT_FALLBACK_EMOTION = 'Normal';

/**
 * The sixteen standard SpriteCollab emotions (53-55/55 in the sample).
 * `Special0-3` are deliberately absent: at 5-11/55 they would be a shelf of
 * rows most of the roster degrades out of.
 */
export const KNOWN_PORTRAIT_EMOTIONS: readonly string[] = [
    'Angry',
    'Crying',
    'Determined',
    'Dizzy',
    'Happy',
    'Inspired',
    'Joyous',
    PORTRAIT_FALLBACK_EMOTION,
    'Pain',
    'Sad',
    'Shouting',
    'Sigh',
    'Stunned',
    'Surprised',
    'Teary-Eyed',
    'Worried',
];

/**
 * The nine `Emote_*` particle sheets on the CDN, spelled as
 * `particle/manifest.json` keys (probed 2026-09-15). A row may only name
 * one of these — a key the manifest does not list simply never loads
 * (`ParticleLoaderService` requests nothing it has no entry for), so a typo
 * would be an emote that silently shows only its glyph.
 */
export const EMOTE_PARTICLE_SHEETS: readonly string[] = [
    'Emote_Angry.None',
    'Emote_Exclaim.None',
    'Emote_Glowing.None',
    'Emote_Happy.None',
    'Emote_Notice.Flip',
    'Emote_Question.None',
    'Emote_Shock.Flip',
    'Emote_Sweatdrop.None',
    'Emote_Sweating.None',
];

/** One `Emote_*` strip's geometry: one row of `frames` square-ish frames. */
export interface EmoteParticleFrames {
    readonly frameW: number;
    readonly frameH: number;
    readonly frames: number;
}

/**
 * The nine strips' frame geometry, as `particle/manifest.json` lists it
 * (probed on the CDN 2026-11-22: every one is a single row). Phaser reads
 * the manifest itself; this copy is for a surface with no Phaser loader,
 * the Wares counter's emote preview, so a shop dialog never fetches a
 * 280 KB manifest to draw nine strips. `emote-registry.spec.ts` holds its
 * keys to `EMOTE_PARTICLE_SHEETS`.
 */
export const EMOTE_PARTICLE_FRAMES: Readonly<Record<string, EmoteParticleFrames>> = {
    'Emote_Angry.None': { frameW: 32, frameH: 32, frames: 9 },
    'Emote_Exclaim.None': { frameW: 24, frameH: 24, frames: 24 },
    'Emote_Glowing.None': { frameW: 48, frameH: 48, frames: 11 },
    'Emote_Happy.None': { frameW: 40, frameH: 40, frames: 2 },
    'Emote_Notice.Flip': { frameW: 32, frameH: 32, frames: 19 },
    'Emote_Question.None': { frameW: 24, frameH: 24, frames: 10 },
    'Emote_Shock.Flip': { frameW: 48, frameH: 48, frames: 20 },
    'Emote_Sweatdrop.None': { frameW: 24, frameH: 24, frames: 7 },
    'Emote_Sweating.None': { frameW: 64, frameH: 64, frames: 13 },
};

/** The particle layer's frame rate (`ParticleLoaderService` plays at 30). */
export const EMOTE_PARTICLE_FPS = 30;

/**
 * Three price tiers, because an animation is a bigger thing than a glyph
 * and one flat price would say otherwise. Magnitudes live in BALANCE.
 */
export type EmotePriceTier = 'glyph' | 'reaction' | 'performance';

/** How an emote is obtained. The prize tables read this, not vice versa. */
export type EmoteSource =
    /** Free with chat itself — the six the wheel starts holding. */
    | { readonly kind: 'starter' }
    /** A Wares row (doc 23 §11.4). Price comes off `BALANCE.emotePrice`. */
    | { readonly kind: 'shop'; readonly tier: EmotePriceTier }
    /** Earned with a dojo belt — derived from `pmdTownRecords.dojo.belts`. */
    | { readonly kind: 'dojo'; readonly belt: DojoBelt }
    /** A pond prize; the id is its `FISHING_PRIZES` row. */
    | { readonly kind: 'fishing'; readonly costTickets: number }
    /** A Garden Ledger first: this species' colours have all bloomed. */
    | { readonly kind: 'ledger'; readonly species: FlowerSpecies }
    /**
     * Earned in the story: this save has played `beat` (no `spine.` prefix),
     * read through `PLAYED_BEATS`. Never sold.
     */
    | { readonly kind: 'story'; readonly beat: string };

/**
 * A row that plays a choreography rather than one animation (see the file
 * header). The one there is: the little dance (`little-dance.ts`).
 */
export type EmoteChoreography = 'little-dance';

export interface EmoteDef {
    /** `<kind>.<slug>` — this is what travels on the wire. */
    readonly id: string;
    readonly kind: EmoteKind;
    /** `story.emote.<id>` — the slot's accessible name, in three locales. */
    readonly nameKey: string;
    /**
     * Fallback glyph. Required on EVERY row, not just `emoji` ones: the log
     * line, the wheel slot and any surface with no sprite or particle layer
     * render this, so an emote is never a blank.
     */
    readonly glyph: string;
    readonly source: EmoteSource;
    /** `anim` rows, and the plain glyphs: the animation to try, then what to try instead. */
    readonly anim?: {
        readonly animation: string;
        /** Tried in order; the last entry must be universal. */
        readonly degradeTo: readonly string[];
        /**
         * The body keeps doing it, on repeat, until the player moves or acts
         * (a nap, a dance, a spin: owner 2026-12-06). Absent, the row is a
         * one-off gesture (a nod, a flinch) that plays once and rests after
         * `BALANCE.emoteAnimHoldMs`. Whatever the chain degrades to loops or
         * not with the row: a Geodude's stand-in Rotate for Dance keeps
         * spinning.
         */
        readonly loop?: boolean;
        /**
         * Play this choreography instead, where the body can (see the file
         * header); the chain above is what it degrades to where it cannot.
         */
        readonly choreography?: EmoteChoreography;
    };
    /** `portrait` rows: the SpriteCollab emotion (a manifest "trait"). */
    readonly portrait?: { readonly emotion: string };
    /** `emoji` rows: an optional PMD particle sheet over the head. */
    readonly sheet?: string;
}

/** i18n key for an emote id — `story.emote.<id>`. Spelled once. */
export function emoteNameKey(emoteId: string): string {
    return `story.emote.${emoteId}`;
}

const starter: EmoteSource = { kind: 'starter' };
const shop = (tier: EmotePriceTier): EmoteSource => ({ kind: 'shop', tier });
const dojo = (belt: DojoBelt): EmoteSource => ({ kind: 'dojo', belt });
const pond = (costTickets: number): EmoteSource => ({ kind: 'fishing', costTickets });
const ledger = (species: FlowerSpecies): EmoteSource => ({ kind: 'ledger', species });
const story = (beat: string): EmoteSource => ({ kind: 'story', beat });

/** `emoji` row. `sheet` present = one of the nine PMD reactions; the rest name what the body does under the glyph. */
function emoji(slug: string, glyph: string, source: EmoteSource, sheet?: string, gesture?: EmoteDef['anim']): EmoteDef {
    const id = `emoji.${slug}`;
    return {
        id,
        kind: 'emoji',
        nameKey: emoteNameKey(id),
        glyph,
        source,
        ...(sheet ? { sheet } : {}),
        ...(gesture ? { anim: gesture } : {}),
    };
}

/** What a plain glyph's sender does: the dump has no picture that moves for one, but every body can hop. */
const HOP: EmoteDef['anim'] = { animation: 'Hop', degradeTo: ['Idle'] };

/**
 * `anim` row. The chain's last entry must be in `UNIVERSAL_ANIMATIONS`.
 * `loop` for a row the body keeps doing until the player moves or acts.
 */
function anim(
    slug: string,
    animation: string,
    degradeTo: readonly string[],
    glyph: string,
    source: EmoteSource,
    opts: { readonly loop?: boolean; readonly choreography?: EmoteChoreography } = {},
): EmoteDef {
    const id = `anim.${slug}`;
    return {
        id,
        kind: 'anim',
        nameKey: emoteNameKey(id),
        glyph,
        source,
        anim: {
            animation,
            degradeTo,
            ...(opts.loop ? { loop: true } : {}),
            ...(opts.choreography ? { choreography: opts.choreography } : {}),
        },
    };
}

/** For `anim()`: the body keeps doing it until the player moves or acts. */
const LOOP = { loop: true } as const;

/** `portrait` row. Degrades to `Normal`, then to the glyph. */
function portrait(slug: string, emotion: string, glyph: string, source: EmoteSource): EmoteDef {
    const id = `portrait.${slug}`;
    return {
        id,
        kind: 'portrait',
        nameKey: emoteNameKey(id),
        glyph,
        source,
        portrait: { emotion },
    };
}

/**
 * The catalogue.
 *
 * Read the SOURCE column as the design: six starters (three plain glyphs,
 * the two PMD reactions the owner named, and your own species' Pose), the
 * bulk of the shelf behind Poke at the Wares counter, and rewards on each
 * of the three ladders that already exist — belts, pond tickets and the
 * Garden Ledger — so a player who never opens a shop still collects.
 */
export const EMOTE_REGISTRY: readonly EmoteDef[] = [
    // ─── the starter six (doc 23 §11.4) ───
    emoji('heart', '❤', starter, undefined, HOP),
    emoji('sparkle', '✨', starter, undefined, HOP),
    emoji('note', '♪', starter, undefined, HOP),
    emoji('happy', '😊', starter, 'Emote_Happy.None'),
    emoji('question', '❓', starter, 'Emote_Question.None'),
    // Every sprite that has Pose does it; the rest strike their Swing. The
    // ask's "your species' own Pose" is exactly this row.
    anim('pose', 'Pose', ['Swing', 'Idle'], '✌', starter),

    // ─── the PMD reactions: the rest of the nine sheets ───
    emoji('exclaim', '❗', shop('glyph'), 'Emote_Exclaim.None'),
    emoji('angry', '💢', shop('glyph'), 'Emote_Angry.None'),
    emoji('sweatdrop', '💦', shop('glyph'), 'Emote_Sweatdrop.None'),
    emoji('notice', '❕', shop('glyph'), 'Emote_Notice.Flip'),
    emoji('sweating', '😓', pond(20), 'Emote_Sweating.None'),
    emoji('shock', '⚡', dojo('yellow'), 'Emote_Shock.Flip'),
    emoji('glowing', '🌟', dojo('black'), 'Emote_Glowing.None'),

    // ─── plain glyphs ───
    emoji('star', '⭐', shop('glyph'), undefined, HOP),
    emoji('gift', '🎁', shop('glyph'), undefined, HOP),
    emoji('zzz', '💤', shop('glyph'), undefined, { animation: 'Sleep', degradeTo: ['Idle'] }),
    emoji('thumbsup', '👍', shop('glyph'), undefined, { animation: 'Nod', degradeTo: ['Hop', 'Idle'] }),
    emoji('fish', '🐟', pond(10), undefined, HOP),
    emoji('flower', '🌸', ledger('daisy'), undefined, HOP),

    // ─── portraits: the reaction bubble (doc 23 §11.1) ───
    portrait('happy', 'Happy', '😀', shop('reaction')),
    portrait('sad', 'Sad', '😢', shop('reaction')),
    portrait('angry', 'Angry', '😠', shop('reaction')),
    portrait('surprised', 'Surprised', '😮', shop('reaction')),
    portrait('crying', 'Crying', '😭', shop('reaction')),
    portrait('determined', 'Determined', '😤', shop('reaction')),
    portrait('dizzy', 'Dizzy', '😵', shop('reaction')),
    portrait('inspired', 'Inspired', '💡', shop('reaction')),
    portrait('worried', 'Worried', '😟', shop('reaction')),
    portrait('joyous', 'Joyous', '🥳', ledger('tulip')),
    portrait('sigh', 'Sigh', '😔', pond(30)),
    portrait('teary-eyed', 'Teary-Eyed', '🥹', ledger('pansy')),
    portrait('shouting', 'Shouting', '📣', dojo('orange')),
    portrait('stunned', 'Stunned', '😲', dojo('blue')),

    // ─── animations: the whole-body ones (doc 23 §11.1) ───
    // Sleep, Hop and Rotate are 55/55, so their chains are one deep.
    //
    // LOOP marks what the body keeps DOING until the player moves or acts —
    // a nap, a bounce, a spin, a sit, a stargaze, a snack, a dance — and the
    // rest are gestures, played once (owner 2026-12-06). Play dead is a
    // gesture on purpose: Faint is a fall, and a fall on repeat is a body
    // collapsing again and again, not one lying still.
    anim('nap', 'Sleep', ['Laying', 'Idle'], '😴', shop('performance'), LOOP),
    anim('bounce', 'Hop', ['Idle'], '🦘', shop('performance'), LOOP),
    anim('spin', 'Rotate', ['Idle'], '🌀', shop('performance'), LOOP),
    anim('nod', 'Nod', ['Idle'], '🙂', shop('performance')),
    anim('sigh', 'DeepBreath', ['Idle'], '😮‍💨', shop('performance')),
    anim('sit', 'Sit', ['Laying', 'Idle'], '🪑', shop('performance'), LOOP),
    anim('flinch', 'Cringe', ['Hurt', 'Idle'], '😬', shop('performance')),
    anim('stumble', 'Trip', ['LostBalance', 'Hurt', 'Idle'], '🤸', shop('performance')),
    anim('stargaze', 'LookUp', ['Idle'], '🔭', pond(45), LOOP),
    anim('snack', 'Eat', ['Idle'], '🍎', ledger('hibiscus'), LOOP),
    anim('playdead', 'Faint', ['Laying', 'Hurt', 'Idle'], '💀', ledger('lily')),
    // The rare shelf. Dance is 3/55 and Shake 4/55 — the chain is the whole
    // reason these are shippable rows rather than a shelf of blanks.
    anim('showoff', 'Appeal', ['Pose', 'Swing', 'Idle'], '🎭', dojo('white')),
    anim('shake', 'Shake', ['Rotate', 'Idle'], '🙅', dojo('green')),
    anim('dance', 'Dance', ['Twirl', 'Rotate', 'Idle'], '💃', dojo('brown'), LOOP),

    // ─── the story's own ───
    // The little dance (doc 71 §15 item 9): the hero's two-step wiggle and a
    // hop, any species. Earned the night of the second Lantern Festival, the
    // night the Partner learns it. Played once, like the cutscenes play it.
    // Where the body cannot hold a Walk frame it hops (the chain).
    anim('little-dance', 'Hop', ['Idle'], '🕺', story('act4.festival'), { choreography: 'little-dance' }),
];

const BY_ID = new Map<string, EmoteDef>(EMOTE_REGISTRY.map(def => [def.id, def]));

/** The row for an id, or undefined for one this build does not know. */
export function getEmoteDef(emoteId: string): EmoteDef | undefined {
    return BY_ID.get(emoteId);
}

/** The whole wire validation: an id is legal iff the registry has it. */
export function isEmoteId(value: unknown): value is string {
    return typeof value === 'string' && BY_ID.has(value);
}

/** Free with chat itself — what a brand-new save's wheel holds. */
export function starterEmoteIds(): string[] {
    return EMOTE_REGISTRY.filter(def => def.source.kind === 'starter').map(def => def.id);
}

/** The Wares shelf's catalogue, in a stable order (doc 23 §11.4). */
export function shopEmotes(): EmoteDef[] {
    return EMOTE_REGISTRY.filter(def => def.source.kind === 'shop').sort((a, b) =>
        a.id.localeCompare(b.id),
    );
}

/** What one Wares row costs — the tier's `BALANCE.emotePrice` entry. */
export function emotePrice(def: EmoteDef): number {
    return def.source.kind === 'shop' ? BALANCE.emotePrice[def.source.tier] : 0;
}

/** Pond-ticket rows, for `FISHING_PRIZES` to append (doc 27 §7). */
export function fishingEmotes(): (EmoteDef & { costTickets: number })[] {
    return EMOTE_REGISTRY.filter(def => def.source.kind === 'fishing')
        .map(def => ({
            ...def,
            costTickets: def.source.kind === 'fishing' ? def.source.costTickets : 0,
        }))
        .sort((a, b) => a.costTickets - b.costTickets || a.id.localeCompare(b.id));
}

/** Emotes a set of held belts has earned. */
export function beltEmoteIds(belts: readonly string[]): string[] {
    const held = new Set(belts);
    return EMOTE_REGISTRY.filter(
        def => def.source.kind === 'dojo' && held.has(def.source.belt),
    ).map(def => def.id);
}

/** Emotes the Garden Ledger's completed species have earned. */
export function ledgerEmoteIds(completedSpecies: readonly string[]): string[] {
    const done = new Set(completedSpecies);
    return EMOTE_REGISTRY.filter(
        def => def.source.kind === 'ledger' && done.has(def.source.species),
    ).map(def => def.id);
}

/** The beats story rows are earned at, so a reader asks only about those. */
export function storyEmoteBeats(): string[] {
    return [...new Set(EMOTE_REGISTRY.flatMap(def => (def.source.kind === 'story' ? [def.source.beat] : [])))];
}

/** Emotes a set of played story beats has earned. */
export function storyEmoteIds(playedBeats: readonly string[]): string[] {
    const played = new Set(playedBeats);
    return EMOTE_REGISTRY.filter(
        def => def.source.kind === 'story' && played.has(def.source.beat),
    ).map(def => def.id);
}

/**
 * The prize id a fishing emote is bought under. Kept as a function rather
 * than a second field so the two can never disagree: the `FISHING_PRIZES`
 * row, the purchase record and the ownership derivation all spell it here.
 */
export function emotePrizeId(emoteId: string): string {
    return `emote-${emoteId.replace('.', '-')}`;
}

/** ...and back again, for the ownership union. Null for a non-emote prize. */
export function emoteIdForPrize(prizeId: string): string | null {
    const found = EMOTE_REGISTRY.find(def => emotePrizeId(def.id) === prizeId);
    return found?.id ?? null;
}

/**
 * Resolve an `anim` row against what a sprite actually holds — the degrade
 * rule, in one place so the hub and the dungeon cannot spell it differently.
 *
 * `has` is the MANIFEST test (`PokemonSpriteManager.hasAnimationInManifest`),
 * not the loaded test: a narrowed load is repaired on demand by
 * `PMDAnimationDriver`, so degrading because an atlas has not landed yet
 * would downgrade an emote the species really does have.
 *
 * Returns null only when the sprite has none of the chain, which the
 * `UNIVERSAL_ANIMATIONS` invariant makes unreachable for a real sprite — a
 * caller that gets null shows the glyph bubble instead.
 */
export function resolveEmoteAnimation(
    def: EmoteDef,
    has: (animName: string) => boolean,
): string | null {
    if (!def.anim) return null;
    for (const name of [def.anim.animation, ...def.anim.degradeTo]) {
        if (has(name)) return name;
    }
    return null;
}

/** The choreography an `anim` row plays where the body can, or null for one animation. */
export function emoteChoreography(def: EmoteDef): EmoteChoreography | null {
    return def.anim?.choreography ?? null;
}

/** Does this `anim` row keep the body doing it until the player moves or acts? */
export function emoteLoops(def: EmoteDef): boolean {
    return def.anim?.loop === true;
}

/** Belts and species, re-exported so a spec can hold the sources to them. */
export const EMOTE_SOURCE_BELTS: readonly string[] = DOJO_BELTS;
export const EMOTE_SOURCE_SPECIES: readonly string[] = FLOWER_SPECIES;
