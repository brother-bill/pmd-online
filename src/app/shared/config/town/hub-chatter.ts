import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { PARTY_POST_HANDOVER_BEAT, PARTY_POST_RETURN_BEAT } from '../../lib/party-post-keeper/party-post-keeper';

/**
 * Ambient hub chatter (design doc 20 §5) — the town talking without being
 * asked. Station NPCs exist today only to open a dialog; this is the layer
 * that makes them neighbours: idle lines, two of them bickering in earshot,
 * and remarks about your team that change as the town's opinion of it does.
 *
 * This module is DATA plus PURE FUNCTIONS, the same shape as
 * `board-notices.ts`: the config declares entries, the predicates below say
 * which are eligible right now, and `pickChatter` draws one deterministically.
 * The scene-side timers, bubbles and i18n live in `HubChatterService` /
 * `hub-world.scene.ts` — nothing here touches Angular, Phaser or the clock.
 *
 * **Offline (doc 21 §6).** Every input is local: story beats and choices from
 * the RxDB profile, rank tier from `rankForRp`, the party from the roster,
 * and the day key from the device clock. There is no server read anywhere in
 * the ambient layer and no fallback to author, because there is nothing to
 * fall back FROM. An offline player hears the identical town.
 *
 * **i18n.** Lines hang off `keyBase` as `${keyBase}.1 … .${lines}` under
 * `story.chatter.*`; cast display names are `story.cast.<id>.name`.
 * `scripts/validate-story-keys.ts` scrapes this module, so an entry added
 * without its lines fails CI rather than putting a raw key in Kecleon's mouth.
 */

// ─── the cast ───────────────────────────────────────────────────────────────

/**
 * Who can speak. These ARE the town's station keys (`square-stations.ts` and
 * the two district tables), on purpose: the station key is the only NPC
 * identity the town already has, and it is what the presentation anchors a
 * bubble to (`studio` is Smeargle's Look Studio on the Guild Grounds'
 * stall row). A cast member with no sprite standing on the map you are on (a
 * forgotten place, a station behind a gate, a keeper who moved districts in
 * doc 32 §3) is simply never eligible — see `ChatterState.present`.
 */
export type HubCastId =
    | 'shop'
    | 'tmshop'
    | 'megashop'
    | 'wareshop'
    | 'storage'
    | 'team'
    | 'bank'
    | 'quiz'
    | 'party'
    | 'yard'
    | 'spring'
    | 'guild'
    | 'post'
    | 'dojo'
    | 'pond'
    | 'studio';

export interface HubCastDef {
    id: HubCastId;
    /** Species, for the portrait/sprite the station already loads. */
    species: string;
    /** i18n subtree; `${keyBase}.name` is the label the Team Log shows. */
    keyBase: string;
}

/**
 * The twelve-plus recurring faces of Pokémon Square (doc 20 §4), each one a
 * species ALREADY placed in the hub — this layer costs no new art.
 *
 * Doc 20 §4.4 is a review gate: **no NPC enters the game without a want and a
 * grudge.** Here that rule is enforced where it can actually be checked — in
 * the lines: `hub-chatter.spec.ts` fails if a cast member has no chatter entry
 * at all, and the wants/grudges are the content of those entries (Kecleon's
 * eighty Poké, Ampharos's lamp list, Manaphy's one indignity).
 */
export const HUB_CAST: readonly HubCastDef[] = [
    { id: 'shop', species: 'Kecleon', keyBase: 'story.cast.shop' },
    { id: 'tmshop', species: 'Kecleon', keyBase: 'story.cast.tmshop' },
    { id: 'megashop', species: 'Kecleon', keyBase: 'story.cast.megashop' },
    // The Wares counter's keeper since the owner's 2026-10-13 call: the
    // furniture shop left Kecleon's stall on the base for Sudowoodo on the
    // square. Want: to be taken for a real tree. Grudge: anybody who tries
    // to water him. Same cast id, because it is the same counter. His stall
    // moved to the player's base on 2026-11-21, a map with no chatter layer,
    // so his lines below are not eligible anywhere today (`district-chatter.ts`:
    // a speaker who is not on the map drops the entry), kept for when the
    // base talks.
    { id: 'wareshop', species: 'Sudowoodo', keyBase: 'story.cast.wareshop' },
    { id: 'storage', species: 'Kangaskhan', keyBase: 'story.cast.storage' },
    { id: 'team', species: 'Chansey', keyBase: 'story.cast.team' },
    { id: 'bank', species: 'Persian', keyBase: 'story.cast.bank' },
    { id: 'quiz', species: 'Wobbuffet', keyBase: 'story.cast.quiz' },
    // The square's party post. Munchlax until the owner's 2026-09-20 report —
    // he fronted this, the Play Yard notice and the hand game at once, and
    // this was the ONLY one of the three with a cast id, so every ambient
    // line written for the Munchlax who plays games came out of the
    // multiplayer lobby keeper's mouth (`munchlax-tell` below literally asks
    // which table you were going to sit at, in a square with no tables).
    { id: 'party', species: 'Chimecho', keyBase: 'story.cast.party' },
    // …and the Munchlax who actually plays games, on the Guild Grounds. Added
    // with the re-cast so his lines have a mouth to come out of on the map he
    // is standing on; the station key `yard` already was his identity
    // everywhere else, so nothing else had to move.
    { id: 'yard', species: 'Munchlax', keyBase: 'story.cast.yard' },
    { id: 'spring', species: 'Manaphy', keyBase: 'story.cast.spring' },
    { id: 'guild', species: 'Ampharos', keyBase: 'story.cast.guild' },
    { id: 'post', species: 'Pelipper', keyBase: 'story.cast.post' },
    { id: 'dojo', species: 'Marowak', keyBase: 'story.cast.dojo' },
    { id: 'pond', species: 'Whiscash', keyBase: 'story.cast.pond' },
    // Smeargle the painter, at his look studio (owner playtest 2026-11-21),
    // on the Guild Grounds' stall row since 2026-11-22. Want: to paint dusk
    // before it ends. Grudge: Xatu, who stares back while being painted
    // (doc 60's character bible).
    { id: 'studio', species: 'Smeargle', keyBase: 'story.cast.studio' },
];

export function hubCast(id: HubCastId): HubCastDef | undefined {
    return HUB_CAST.find(member => member.id === id);
}

// ─── the content model ──────────────────────────────────────────────────────

/**
 * Conditions, all evaluated against local state. Every field is AND-ed; an
 * entry with no `requires` is always eligible (the town's baseline mood).
 */
export interface ChatterRequires {
    /** Team-rank tier band, RANK_TIERS' own numbering (Normal 1 … Guildmaster 10). */
    minRankTier?: number;
    maxRankTier?: number;
    /** Story beats WITHOUT the `spine.` prefix, exactly as StoryStateService takes them. */
    beats?: readonly string[];
    notBeats?: readonly string[];
    /**
     * Away between two beats: false once `from` has played, true again once
     * `until` has (Chime leaves the party post at Act 3's empty post and
     * comes back at Act 4's `epilogue.post`, doc 70 A3-3a, doc 71 A4-7b).
     */
    away?: { from: string; until: string };
    /** A recorded choice (doc 13 §8), by bare choice id. */
    choice?: { id: string; is: string };
    /**
     * NPC standing (doc 20 §7 class 2). Supported here so the content model is
     * complete; nothing WRITES standing yet, so a reader sees 0 for everyone
     * and only `atMost`-style conditions can currently match. Ships unused on
     * purpose — the standing ticket adds entries, not plumbing.
     */
    standing?: { npc: HubCastId; atLeast?: number; atMost?: number };
    /** The game day's weekday, 0 = Sunday — the same day boundary as the daily board. */
    weekday?: number;
    /**
     * Today's hub visitor: a species name, or `true` for "any visitor".
     * Computed locally from `hubVisitorForDayKey` (pmd-contracts) — the same
     * table api-time uses, so this is deterministic offline and needs no
     * server read. No shipped entry uses it yet: the daily-visitor ticket
     * (doc 20 §8) has not placed a visitor sprite in the square, and a line
     * about somebody nobody can see is a bug in the fiction, not flavour.
     */
    visitor?: string | true;
    /** Party composition — the team standing in the square with you. */
    minPartySize?: number;
    maxPartySize?: number;
    partyHasSpecies?: readonly string[];
    /**
     * The line interpolates `{{player}}` / `{{partner}}`, so it waits until
     * the story cast resolves (doc 13 §13). Pre-quiz the speaker stays quiet
     * rather than saying a name the game does not know yet.
     */
    needsCast?: boolean;
}

/** Chime's absence from the party post (`party-post-keeper.ts`): the empty post to its return. */
const CHIME_AWAY = { from: PARTY_POST_HANDOVER_BEAT, until: PARTY_POST_RETURN_BEAT } as const;

/**
 * Zangoose behind the party post: the same window, the other way round. Its
 * keeper lines end when Chime comes back at `epilogue.post` (in-game report
 * on 2026.12.19: the counting line still played after Chime's return).
 */
const ZANGOOSE_KEEPS: ChatterRequires = { beats: [PARTY_POST_HANDOVER_BEAT], notBeats: [PARTY_POST_RETURN_BEAT] };

export interface ChatterDef {
    id: string;
    /**
     * One speaker = an overhead line. Two = a staged exchange: lines
     * ALTERNATE, starting with `speakers[0]` (line 1 → [0], line 2 → [1], …).
     */
    speakers: readonly [HubCastId] | readonly [HubCastId, HubCastId];
    /** i18n subtree root; lines are `${keyBase}.1 … .${lines}`. */
    keyBase: string;
    lines: number;
    requires?: ChatterRequires;
    /** Relative draw weight (default 1) — the running jokes get heard more. */
    weight?: number;
}

/** Everything the predicates read, snapshotted once per hub entry. */
export interface ChatterState {
    rankTier: number;
    /** Beat ids without the `spine.` prefix. */
    beats: ReadonlySet<string>;
    /** Choice id (no `spine.` prefix) → recorded option key. */
    choices: Readonly<Record<string, string>>;
    /** NPC standing, -2..2; absent = 0 (doc 20 §7 class 2). */
    standing: Readonly<Record<string, number>>;
    /** The game day's weekday, 0 = Sunday (-1 when the day key is unreadable). */
    weekday: number;
    /** Today's visitor species, or null when there is none / it is unknown. */
    visitor: string | null;
    partySize: number;
    partySpecies: ReadonlySet<string>;
    /** The hero + Partner have been resolved, so name params are safe. */
    hasCast: boolean;
    /** Cast whose sprite is actually standing in the square this visit. */
    present: ReadonlySet<HubCastId>;
}

/**
 * Everything a `ChatterRequires` is judged against: the state minus who is
 * standing in the square. Presence is the chatter's own rule (a line nobody
 * is there to say); a townsfolk's line set (`square-pois.ts`) has its speaker
 * by construction, and reads only this.
 */
export type ChatterConditions = Omit<ChatterState, 'present'>;

/** Does this entry's condition set hold right now? Pure. */
export function chatterMatches(def: ChatterDef, state: ChatterState): boolean {
    // A line nobody is there to say is not a line. This check is what makes
    // forgotten places, gated stations and a missing sprite all behave the
    // same way without a single special case in the content.
    if (def.speakers.some(speaker => !state.present.has(speaker))) return false;
    return requiresMet(def.requires, state);
}

/**
 * Does this condition set hold? THE one matcher for a `ChatterRequires`,
 * wherever the set hangs — an ambient line here, a townsfolk's line set in
 * `square-pois.ts`. No `requires` always holds. Pure.
 */
export function requiresMet(req: ChatterRequires | undefined, state: ChatterConditions): boolean {
    if (!req) return true;

    if (req.minRankTier !== undefined && state.rankTier < req.minRankTier) return false;
    if (req.maxRankTier !== undefined && state.rankTier > req.maxRankTier) return false;
    if (req.beats?.some(beat => !state.beats.has(beat))) return false;
    if (req.notBeats?.some(beat => state.beats.has(beat))) return false;
    if (req.away && state.beats.has(req.away.from) && !state.beats.has(req.away.until)) return false;
    if (req.choice && state.choices[req.choice.id] !== req.choice.is) return false;
    if (req.standing) {
        const value = state.standing[req.standing.npc] ?? 0;
        if (req.standing.atLeast !== undefined && value < req.standing.atLeast) return false;
        if (req.standing.atMost !== undefined && value > req.standing.atMost) return false;
    }
    if (req.weekday !== undefined && state.weekday !== req.weekday) return false;
    if (req.visitor !== undefined) {
        if (state.visitor === null) return false;
        if (req.visitor !== true && req.visitor !== state.visitor) return false;
    }
    if (req.minPartySize !== undefined && state.partySize < req.minPartySize) return false;
    if (req.maxPartySize !== undefined && state.partySize > req.maxPartySize) return false;
    if (req.partyHasSpecies && !req.partyHasSpecies.some(s => state.partySpecies.has(s))) {
        return false;
    }
    if (req.needsCast && !state.hasCast) return false;
    return true;
}

/** Everything sayable right now, in registry order (the draw needs stability). */
export function eligibleChatter(
    state: ChatterState,
    pool: readonly ChatterDef[] = HUB_CHATTER,
): ChatterDef[] {
    return pool.filter(def => chatterMatches(def, state));
}

// ─── selection ──────────────────────────────────────────────────────────────

/** One remembered utterance — what `suppressedChatterIds` chews on. */
export interface ChatterHistoryEntry {
    id: string;
    /** ms timestamp; the caller owns the clock so this module stays pure. */
    at: number;
}

/**
 * The no-repeat rule. A villager who says the same thing twice in a minute is
 * worse than a silent one, so an entry is suppressed while EITHER holds:
 *
 * - it was said within `windowMs` (the short window the player would notice), or
 * - it is one of the last `memory` things the town said at all.
 *
 * The second clause is what stops a two-entry pool from ping-ponging: with a
 * small eligible pool the window alone would let A/B/A/B run forever.
 */
export function suppressedChatterIds(
    history: readonly ChatterHistoryEntry[],
    now: number,
    windowMs: number,
    memory: number,
): Set<string> {
    const suppressed = new Set<string>();
    for (const entry of history) {
        if (now - entry.at < windowMs) suppressed.add(entry.id);
    }
    // `slice(-0)` is `slice(0)` — the WHOLE array — so a zero memory has to
    // be checked, not arithmetic'd away, or it suppresses all of history.
    if (memory > 0) for (const entry of history.slice(-memory)) suppressed.add(entry.id);
    return suppressed;
}

/**
 * Draw one entry, deterministically and by weight.
 *
 * Determinism is not decoration: the caller seeds with `${dayKey}:${round}`,
 * so two party members who walk into the same square on the same day hear the
 * same first argument with no sync at all (doc 20 §5, multiplayer bucket 1).
 * They drift apart after that — `round` counts what each client has already
 * overheard — which is the honest limit of a sync-free design and costs
 * nothing, because chatter is scenery.
 *
 * Returns null when everything eligible is suppressed: silence beats a repeat.
 */
export function pickChatter(
    pool: readonly ChatterDef[],
    options: { seed: string; suppressed?: ReadonlySet<string> },
): ChatterDef | null {
    const suppressed = options.suppressed ?? new Set<string>();
    const candidates = pool.filter(def => !suppressed.has(def.id));
    if (candidates.length === 0) return null;

    const total = candidates.reduce((sum, def) => sum + weightOf(def), 0);
    // Exactly one draw, like every other seeded pick in the codebase.
    let roll = mulberry32(hashString(options.seed))() * total;
    for (const def of candidates) {
        roll -= weightOf(def);
        if (roll < 0) return def;
    }
    return candidates[candidates.length - 1];
}

function weightOf(def: ChatterDef): number {
    return def.weight !== undefined && def.weight > 0 ? def.weight : 1;
}

/** The i18n keys of an entry's lines, in order. */
export function chatterLineKeys(def: ChatterDef): string[] {
    return Array.from({ length: def.lines }, (_, i) => `${def.keyBase}.${i + 1}`);
}

/** Who says line `index` (0-based): solo entries are all one speaker. */
export function chatterSpeakerAt(def: ChatterDef, index: number): HubCastId {
    return def.speakers[index % def.speakers.length];
}

// ─── the content ────────────────────────────────────────────────────────────

/**
 * Seed content (doc 20 §5's three axes), in the register doc 20 §3/§4 sets:
 * everyone wants something small and specific, everyone dislikes somebody,
 * verbs not weather, and at most one aphorism per character — Persian's is
 * gated behind Silver so the player has heard him complain about filing first.
 *
 * This is the SYSTEM's seed, not the finished cast: the full line tables come
 * with the story-production content pass. Adding an entry is a config row plus
 * its i18n lines; nothing below is referenced by id anywhere else.
 */
export const HUB_CHATTER: readonly ChatterDef[] = [
    // ── (a) villagers about each other — the grudges, mined ──
    // Smeargle at his look studio on the Guild Grounds' stall row: the
    // three lines he used to say when spoken to (owner playtest 2026-11-21:
    // "he just stands there and says random things"; his greetings are
    // `STUDIO_GREETINGS` now), said to nobody while he waits behind the
    // counter, and one that says what the counter is for. They moved maps
    // with him on 2026-11-22, so they talk about the Grounds, not the square.
    {
        id: 'smeargle-brushstrokes',
        speakers: ['studio'],
        keyBase: 'story.chatter.smeargle-brushstrokes',
        lines: 1,
    },
    {
        id: 'smeargle-xatu',
        speakers: ['studio'],
        keyBase: 'story.chatter.smeargle-xatu',
        lines: 1,
    },
    {
        id: 'smeargle-dusk',
        speakers: ['studio'],
        keyBase: 'story.chatter.smeargle-dusk',
        lines: 1,
    },
    {
        id: 'smeargle-studio',
        speakers: ['studio'],
        keyBase: 'story.chatter.smeargle-studio',
        lines: 1,
    },
    {
        id: 'kecleon-eighty',
        speakers: ['shop', 'tmshop'],
        keyBase: 'story.chatter.kecleon-eighty',
        lines: 4,
        weight: 3,
    },
    {
        id: 'kecleon-market-day',
        speakers: ['shop', 'tmshop'],
        keyBase: 'story.chatter.kecleon-market-day',
        lines: 3,
        // Market day, when the feud peaks (doc 20 §8's weekday regulars).
        requires: { weekday: 3 },
        weight: 2,
    },
    /**
     * Sudowoodo's want and grudge (owner 2026-10-13), with Chansey: her
     * register was the one cast member near enough to his hedge (~103 px) to
     * stage a two-hander from the east road, until his stall moved to the
     * base (2026-11-21). `kecleon-rugs` was the Wares
     * keeper's line while he was the Kecleon cousin, and went with him.
     */
    {
        id: 'sudowoodo-watering',
        speakers: ['team', 'wareshop'],
        keyBase: 'story.chatter.sudowoodo-watering',
        lines: 3,
    },
    {
        id: 'sudowoodo-tree',
        speakers: ['wareshop'],
        keyBase: 'story.chatter.sudowoodo-tree',
        lines: 3,
    },
    {
        id: 'kecleon-stones',
        speakers: ['megashop'],
        keyBase: 'story.chatter.kecleon-stones',
        lines: 3,
    },
    {
        id: 'persian-chansey-filing',
        speakers: ['bank', 'team'],
        keyBase: 'story.chatter.persian-chansey-filing',
        lines: 4,
        weight: 2,
    },
    {
        id: 'ampharos-pelipper-lamps',
        speakers: ['guild', 'post'],
        keyBase: 'story.chatter.ampharos-pelipper-lamps',
        lines: 3,
    },
    {
        id: 'manaphy-whiscash-lifted',
        speakers: ['spring', 'pond'],
        keyBase: 'story.chatter.manaphy-whiscash-lifted',
        lines: 3,
    },
    /**
     * Doc 20 §4's one register line for Munchlax, said as three beats — he
     * raises the objection himself and then overrules himself, which is the
     * joke.
     *
     * SOLO on purpose, and `yard` rather than `party` since 2026-09-20. It
     * was an exchange with Kecleon in the square, which is how the Play Yard
     * host's signature line ended up in the multiplayer lobby's mouth. The
     * Guild Grounds has no cast member close enough to take the straight line
     * back: `hubChatterRadiusPx` is 96, so a two-hander needs its speakers
     * under ~192 px apart with walkable ground in the lens between them, and
     * the nearest candidates (quiz 148 px, dojo 154 px) only just clear that.
     * A one-speaker entry always fires; a two-hander staged on that margin
     * mostly would not, and content that never plays is content that was
     * deleted quietly.
     */
    {
        id: 'munchlax-rematch',
        speakers: ['yard'],
        keyBase: 'story.chatter.munchlax-rematch',
        lines: 3,
    },
    /**
     * Chimecho's want (doc 20 §4.4), written for the re-cast: the Assembly
     * keeps the roll and she wants it handed back. Paired with the purple
     * Kecleon because he is the cast member she is actually standing next to
     * — 88 px, comfortably inside `hubChatterRadiusPx` from one spot.
     */
    {
        id: 'chimecho-roll-call',
        speakers: ['party', 'tmshop'],
        keyBase: 'story.chatter.chimecho-roll-call',
        lines: 3,
        // Chime is gone from the post from Act 3's empty post (doc 70 A3-3a)
        // until it comes back at Act 4's `epilogue.post` (doc 71 A4-7b).
        requires: { away: CHIME_AWAY },
    },
    {
        id: 'kangaskhan-ledger',
        speakers: ['storage'],
        keyBase: 'story.chatter.kangaskhan-ledger',
        lines: 2,
        requires: { notBeats: ['square.charter'] },
    },
    {
        id: 'charter-third-shelf',
        speakers: ['guild', 'storage'],
        keyBase: 'story.chatter.charter-third-shelf',
        lines: 4,
        requires: { beats: ['square.charter'] },
    },

    // ── idle wants: one small, specific, unrelated-to-the-plot thing each ──
    {
        id: 'ampharos-slow',
        speakers: ['guild'],
        keyBase: 'story.chatter.ampharos-slow',
        lines: 2,
    },
    {
        id: 'persian-solvent',
        speakers: ['bank'],
        keyBase: 'story.chatter.persian-solvent',
        lines: 2,
    },
    {
        // The one aphorism Persian is allowed (doc 20 §3 rule 9), and it waits
        // until Silver so it is never the first thing the player hears him say.
        id: 'persian-interest',
        speakers: ['bank'],
        keyBase: 'story.chatter.persian-interest',
        lines: 2,
        requires: { minRankTier: 3 },
    },
    {
        id: 'chansey-4b',
        speakers: ['team'],
        keyBase: 'story.chatter.chansey-4b',
        lines: 2,
    },
    {
        id: 'chansey-renumber',
        speakers: ['team'],
        keyBase: 'story.chatter.chansey-renumber',
        lines: 1,
        requires: { minPartySize: 3 },
    },
    {
        id: 'kangaskhan-shelf',
        speakers: ['storage'],
        keyBase: 'story.chatter.kangaskhan-shelf',
        lines: 2,
    },
    {
        id: 'kangaskhan-alone',
        speakers: ['storage'],
        keyBase: 'story.chatter.kangaskhan-alone',
        lines: 2,
        requires: { maxPartySize: 1 },
    },
    {
        id: 'kangaskhan-partner',
        speakers: ['storage'],
        keyBase: 'story.chatter.kangaskhan-partner',
        lines: 2,
        requires: { needsCast: true },
    },
    {
        id: 'wobbuffet-job',
        speakers: ['quiz'],
        keyBase: 'story.chatter.wobbuffet-job',
        lines: 2,
    },
    {
        id: 'wobbuffet-unasked',
        speakers: ['quiz'],
        keyBase: 'story.chatter.wobbuffet-unasked',
        lines: 2,
    },
    // Also `yard` since 2026-09-20: line 2 asks which TABLE you were going to
    // sit at, and there are no tables in the square. This is the line the
    // owner heard coming out of the multiplayer lobby.
    {
        id: 'munchlax-tell',
        speakers: ['yard'],
        keyBase: 'story.chatter.munchlax-tell',
        lines: 2,
    },
    // Munchlax's grudge stand-in (doc 60 §4): nobody, so the fence, which
    // "cheats". Doc 20 §4.1 is the joke of having no real grudge at all.
    {
        id: 'munchlax-fence',
        speakers: ['yard'],
        keyBase: 'story.chatter.munchlax-fence',
        lines: 1,
    },
    // Chimecho's grudge (doc 20 §4.4): Persian files everything twice and
    // still cannot tell you where anybody is. She has one slip of paper.
    {
        id: 'chimecho-unlisted',
        speakers: ['party'],
        keyBase: 'story.chatter.chimecho-unlisted',
        lines: 2,
        requires: { away: CHIME_AWAY },
    },

    // ── Act 3 (doc 70 §10.2): the square through Movements 0 to 3 ──
    // The brothers, back at their own counters after the skip swapped them (A3-0a).
    {
        id: 'act3-kecleon-seventy-five',
        speakers: ['shop'],
        keyBase: 'story.chatter.act3-kecleon-seventy-five',
        lines: 1,
        requires: { beats: ['act3.square-skips'] },
    },
    // Zangoose keeps the party post from A3-3a until Act 4's epilogue gives
    // it back to Chime; the 'party' speaker is Zangoose only in that window
    // (`partyPostKeeper`).
    {
        id: 'act3-zangoose-post-count',
        speakers: ['party'],
        keyBase: 'story.chatter.act3-zangoose-post-count',
        lines: 2,
        requires: ZANGOOSE_KEEPS,
    },
    {
        id: 'act3-zangoose-post-slips',
        speakers: ['party', 'team'],
        keyBase: 'story.chatter.act3-zangoose-post-slips',
        lines: 2,
        requires: ZANGOOSE_KEEPS,
    },
    // The town guards the stash in turns once the gang joins openly (A3-4a).
    {
        id: 'act3-kangaskhan-stash-shelf',
        speakers: ['storage'],
        keyBase: 'story.chatter.act3-kangaskhan-stash-shelf',
        lines: 2,
        requires: { beats: ['act3.nib'] },
    },
    {
        id: 'act3-persian-stash-storage',
        speakers: ['bank'],
        keyBase: 'story.chatter.act3-persian-stash-storage',
        lines: 2,
        requires: { beats: ['act3.nib'] },
    },
    // After the map (A3-7e, doc 70 §10.2): the square says it in its own registers.
    {
        id: 'act3-chansey-form-1d',
        speakers: ['team'],
        keyBase: 'story.chatter.act3-chansey-form-1d',
        lines: 1,
        requires: { beats: ['act3.map'] },
    },
    {
        id: 'act3-ampharos-lamp',
        speakers: ['guild'],
        keyBase: 'story.chatter.act3-ampharos-lamp',
        lines: 1,
        requires: { beats: ['act3.map'] },
    },
    // The M shell, back with Whiscash (A3-4b).
    {
        id: 'act3-whiscash-half-a-name',
        speakers: ['pond'],
        keyBase: 'story.chatter.act3-whiscash-half-a-name',
        lines: 1,
        requires: { beats: ['act3.return-to-sender'] },
    },

    // ── Act 4 (doc 71 §3): Tyranitar on the crossroads stone, Starly on his head ──
    {
        id: 'act4-kangaskhan-stone',
        speakers: ['storage'],
        keyBase: 'story.chatter.act4-kangaskhan-stone',
        lines: 1,
        requires: { beats: ['act4.two-seats'] },
    },
    {
        id: 'act4-persian-stone',
        speakers: ['bank'],
        keyBase: 'story.chatter.act4-persian-stone',
        lines: 1,
        requires: { beats: ['act4.two-seats'] },
    },
    // A4-7e (doc 71 §10, #6497): after the epilogue the brothers settle
    // the walk's "Eighty. When you're back. Eighty." (`act4.walk.kecleon`,
    // the green brother at `shop`). Every save hears that line, so the
    // bargain waits on nothing else (no Kecleon dinner gate).
    {
        id: 'act4-kecleon-bargain',
        speakers: ['shop', 'tmshop'],
        keyBase: 'story.chatter.act4-kecleon-bargain',
        lines: 4,
        requires: { beats: ['act4.epilogue.complete'] },
    },
    {
        id: 'manaphy-approach',
        speakers: ['spring'],
        keyBase: 'story.chatter.manaphy-approach',
        lines: 2,
    },
    {
        id: 'pelipper-leaf',
        speakers: ['post'],
        keyBase: 'story.chatter.pelipper-leaf',
        lines: 2,
    },
    {
        id: 'marowak-bow',
        speakers: ['dojo'],
        keyBase: 'story.chatter.marowak-bow',
        lines: 2,
    },
    {
        id: 'whiscash-water',
        speakers: ['pond'],
        keyBase: 'story.chatter.whiscash-water',
        lines: 2,
    },

    // ── (b) villagers about your team — the ambient progression readout ──
    {
        id: 'rank-who-are-they',
        // Chansey asks, the tree answers. The Kecleon cousin and his brother
        // said it while the Wares were on the base, where the pair were never
        // in one place to say anything.
        speakers: ['team', 'wareshop'],
        keyBase: 'story.chatter.rank-who-are-they',
        lines: 2,
        requires: { maxRankTier: 1 },
        weight: 2,
    },
    {
        id: 'rank-bronze-lot',
        speakers: ['bank', 'team'],
        keyBase: 'story.chatter.rank-bronze-lot',
        lines: 3,
        requires: { minRankTier: 2, maxRankTier: 2 },
        weight: 2,
    },
    {
        id: 'rank-torchic',
        speakers: ['shop', 'tmshop'],
        keyBase: 'story.chatter.rank-torchic',
        lines: 2,
        requires: { minRankTier: 3, maxRankTier: 4 },
        weight: 2,
    },
    {
        id: 'rank-deference',
        speakers: ['party', 'shop'],
        keyBase: 'story.chatter.rank-deference',
        lines: 3,
        requires: { minRankTier: 5, maxRankTier: 7 },
        weight: 2,
    },
    {
        id: 'rank-legend',
        speakers: ['pond', 'spring'],
        keyBase: 'story.chatter.rank-legend',
        lines: 3,
        requires: { minRankTier: 9, beats: ['act1.lugia'] },
        weight: 2,
    },

    // ── (c) villagers about your choices — recorded ripples, said out loud ──
    // `bidoof-savings` (the Tiny Woods outro): on `refuse` the Bidoof keeps its
    // savings and INVESTS them, naming you its business associate, so the
    // partner, the fund and the jar belong to that branch (doc 60 §7 R1). On
    // `take` the town notices you robbed a Bidoof.
    {
        id: 'bidoof-business-partner',
        speakers: ['party', 'shop'],
        keyBase: 'story.chatter.bidoof-business-partner',
        lines: 3,
        requires: { choice: { id: 'bidoof-savings', is: 'refuse' } },
        weight: 2,
    },
    {
        id: 'bidoof-handed-back',
        speakers: ['team', 'bank'],
        keyBase: 'story.chatter.bidoof-handed-back',
        lines: 3,
        requires: { choice: { id: 'bidoof-savings', is: 'refuse' } },
        weight: 2,
    },
    {
        id: 'bidoof-savings-taken',
        speakers: ['bank', 'shop'],
        keyBase: 'story.chatter.bidoof-savings-taken',
        lines: 2,
        requires: { choice: { id: 'bidoof-savings', is: 'take' } },
        weight: 2,
    },
];
