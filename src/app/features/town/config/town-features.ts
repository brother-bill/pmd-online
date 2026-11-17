import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import type { Gate, GateSnapshot } from '../../../shared/lib/progression-gate/gate';

/**
 * Town-feature registry (doc 19 umbrella; unlock grammar doc 21 §2.1):
 * every comeable-back place in Pokémon Square, declared as data. The hub
 * scene, the Team Log's Charter page, the board notices and the story-key
 * validator all read THIS table — adding a town feature is a config row,
 * an i18n subtree and a station point, not a code change.
 *
 * The fiction (doc 20 §4): things the town forgot went gray; recovering
 * the guild's founding ledger (`square.charter`) shows the player the list.
 * A feature is REMEMBERED once its beat (`square.<id>`) is set or its
 * `unlock`/`slowPath` gate passes, and the beat then grandfathers it
 * forever even if the gate would no longer pass (doc 21 §3.5's
 * no-relocking rule, applied to features).
 *
 * The beat has exactly ONE writer: the feature's own unlock scene, which
 * also reads it as its "already played" guard. FeatureGateService reads
 * this table and never writes it — it used to stamp the beat on the first
 * passing evaluation, which ate the scene that was supposed to stamp it
 * (audit 2026-09-11 §F1/§F2). Nothing is lost: every gate input here is
 * monotonic, so a gate that has passed cannot later fail.
 *
 * A row is also its station's DOOR: every station that enforces a gate
 * (the pond, the dojo, the café, the square's feature stations) asks
 * `FeatureGateService.isRemembered()`, the same read the Charter page
 * renders, so the place and the ledger cannot tell the player two things
 * (audit 2026-09-11 §F3/§F4). The pond and dojo rows used to disagree with
 * their doors; they now carry the doors' own predicates, which is also
 * what doc 19 §3.1 asks for.
 *
 * ── The ladder (anchors are RECOMMENDATIONS — the story team moves them
 *    by editing this table; nothing else changes) ─────────────────────────
 *
 * | feature | opens on (unlock)                          | slow path (§4.1) |
 * |---------|--------------------------------------------|------------------|
 * | chat    | guild induction (`act1.guild-induction`)   | Bronze rank      |
 * | pond    | first graypatch + Tiny Woods cleared       | Bronze rank      |
 * | yard    | charter + Mt. Thunder cleared              | Silver rank      |
 * | dojo    | Act 1 finished (`act1.lugia`)              | Silver rank      |
 * | plot    | charter + Silver rank                      | Western Cave     |
 * | post    | charter + Gold rank                        | Buried Relic     |
 * | restaurant | charter + Tiny Woods cleared            | Bronze rank      |
 *
 * Every feature keeps a non-daily slow path (doc 21 §4.1's chore-lock
 * rule); no gate here reads the network (doc 21 §6 OFF-1).
 *
 * i18n: `keyBase` roots the feature's subtree — `.name`, `.hint` (the
 * keeper's Charter line while forgotten), `.open` (the standing Charter
 * line once remembered), `.notice` (board notice on remembering), and for
 * stationed features `.closed` (walk-up line while forgotten) and `.soon`
 * (the placeholder dialog body once remembered). `validate-story-keys`
 * reads this module and requires the whole family in en/es/ja.
 */
export type TownFeatureId =
    | 'chat'
    | 'pond'
    | 'plot'
    | 'yard'
    | 'dojo'
    | 'post'
    | 'restaurant'
    | 'oldwell';

/**
 * Town station keys owned by features (chat has no station).
 *
 * "Town", not "hub": doc 32 §3 moved `yard` and `dojo` onto the Guild
 * Grounds and `pond` and `post` onto the Landing, so a station key now names
 * a place in the TOWN and the map it stands on is the district scene's
 * business, not this table's. The keys themselves did not change — the
 * districts' stations are the square's own, carried over — which is exactly
 * why nothing else here had to.
 */
export type TownStationKey = Exclude<TownFeatureId, 'chat' | 'oldwell'>;

export interface TownFeatureDef {
    id: TownFeatureId;
    /** Station key rendering the place (absent = no physical station). */
    station?: TownStationKey;
    /** The recommended anchor that remembers the feature. */
    unlock: Gate;
    /**
     * The beat the feature's unlock scene writes, permanent once played:
     * `isFeatureRemembered` reads it first, so a door once opened stays open
     * when a rank slow path later falls. It MUST have a writer —
     * `town-beat-writers.spec.ts` fails on one that nothing writes. Usually
     * `square.<id>`; chat and the Post use the beat their shipped first
     * scene already writes (the Quick Chat badge, Pelipper's introduction),
     * so saves that played those scenes before 2026-10-26 keep them.
     */
    beat: string;
    /** i18n subtree root, e.g. `story.square.pond`. */
    keyBase: string;
    /** Species of the NPC whose register the hint line is written in. */
    keeper: string;
    /** Non-daily alternate route (doc 21 §4.1) — evaluated alongside unlock. */
    slowPath: Gate;
    /**
     * When the row appears on the Charter at all. Absent = always. The Old
     * Well is not on the founding ledger the team recovered: it is written
     * in from Act 2 on (doc 68 §2.2, A2-0b), so before that there is no row.
     */
    visible?: Gate;
}

const CHARTER: Gate = { kind: 'beat', beat: 'square.charter' };

export const TOWN_FEATURES: readonly TownFeatureDef[] = [
    {
        id: 'chat',
        unlock: { kind: 'beat', beat: 'act1.guild-induction' },
        // The Quick Chat badge at the guild desk (square.campaign.ts),
        // which plays only after the induction that opens chat.
        beat: 'square.chat-intro',
        keyBase: 'story.square.chat',
        keeper: 'Pelipper',
        slowPath: { kind: 'rank', tier: 2 },
    },
    {
        // The pond's door (doc 19 §3.1 row 2, doc 27 §1): the first graypatch
        // plus Tiny Woods, or Bronze rank. Doc 19 wants Tiny Woods cleared
        // TWICE (the second visit finds the Old Rod), which clear counts
        // cannot say until doc 21 M-E persists them — so it is once, here and
        // in the unlock scene alike, because the scene reads this row.
        // The Bronze road is a fresh rank read and rank can fall (thievery),
        // so it is `square.pond` — the unlock scene's beat, read first by
        // `isFeatureRemembered` — that keeps a pier once seen open, open.
        id: 'pond',
        station: 'pond',
        unlock: {
            kind: 'all',
            of: [
                { kind: 'beat', beat: 'act1.first-graypatch' },
                { kind: 'cleared', dungeonId: 'tiny-woods' },
            ],
        },
        beat: 'square.pond',
        keyBase: 'story.square.pond',
        keeper: 'Manaphy',
        slowPath: { kind: 'rank', tier: 2 },
    },
    {
        id: 'yard',
        station: 'yard',
        unlock: {
            kind: 'all',
            of: [CHARTER, { kind: 'cleared', dungeonId: 'mt-thunder' }],
        },
        beat: 'square.yard',
        keyBase: 'story.square.yard',
        keeper: 'Munchlax',
        slowPath: { kind: 'rank', tier: 3 },
    },
    {
        // The dojo's door (doc 19 §3.1 row 5, owner 2026-09-28): Act 1
        // finished, or Silver rank for a player who never finished it but
        // has clearly earned the invitation. Tier numbers are RANK_TIERS'
        // own (Normal 1 … Guildmaster 10).
        id: 'dojo',
        station: 'dojo',
        unlock: { kind: 'beat', beat: 'act1.lugia' },
        // Written by the dojo's first opening (GuildGroundsScene's
        // openDojoStation), Marowak's first line: the unlock scene doc 25 §7
        // budgets, as shipped.
        beat: 'square.dojo',
        keyBase: 'story.square.dojo',
        keeper: 'Ampharos',
        slowPath: { kind: 'rank', tier: 3 },
    },
    {
        id: 'plot',
        station: 'plot',
        unlock: { kind: 'all', of: [CHARTER, { kind: 'rank', tier: 3 }] },
        beat: 'square.plot',
        keyBase: 'story.square.plot',
        keeper: 'Chansey',
        slowPath: { kind: 'cleared', dungeonId: 'western-cave' },
    },
    {
        id: 'post',
        station: 'post',
        unlock: { kind: 'all', of: [CHARTER, { kind: 'rank', tier: 4 }] },
        // Pelipper's introduction (LandingScene's openTradePost), read only
        // once the station's own `feature: 'post'` gate has let you in.
        beat: 'square.post-intro',
        keyBase: 'story.square.post',
        keeper: 'Kecleon',
        slowPath: { kind: 'cleared', dungeonId: 'buried-relic' },
    },
    // Spinda's Café (doc 45 §5.3, D3). The EARLIEST of the town's games on
    // purpose — a new party should be able to cook together on its first
    // evening — so it opens on the first dungeon anybody clears, not beside
    // the Play Yard. Its beat's one writer is Spinda's tutorial shift
    // (`features/restaurant/scenes/tutorial/`): the gate opens the door, the
    // shift opens the kitchen.
    {
        id: 'restaurant',
        station: 'restaurant',
        unlock: {
            kind: 'all',
            of: [CHARTER, { kind: 'cleared', dungeonId: 'tiny-woods' }],
        },
        beat: 'square.restaurant',
        keyBase: 'story.square.restaurant',
        keeper: 'Spinda',
        slowPath: { kind: 'rank', tier: 2 },
    },
    // The Old Well (doc 68 §2.2, §2.6, §3.2 item 7): Team Alakazam's map
    // adds the row in A2-0b, gray; it turns to Remembered the night Jirachi
    // goes to sleep (day 7), without anyone visiting it. Nothing but the
    // story opens it, so the slow path is the same beat. The well itself has
    // no art yet (a TODO in doc 68 §3.2): the old-well scene draws it, and
    // writes `square.oldwell`, its first visit.
    {
        id: 'oldwell',
        unlock: { kind: 'beat', beat: 'act2.jirachi-day-7' },
        beat: 'square.oldwell',
        keyBase: 'story.square.oldwell',
        keeper: 'Persian',
        slowPath: { kind: 'beat', beat: 'act2.jirachi-day-7' },
        visible: { kind: 'beat', beat: 'act2.team-alakazam' },
    },
];

/** Is the row on the Charter at all for this save? */
export function isFeatureListed(def: TownFeatureDef, snapshot: GateSnapshot): boolean {
    return !def.visible || evaluateGate(def.visible, snapshot);
}

export function getTownFeature(id: TownFeatureId): TownFeatureDef {
    return TOWN_FEATURES.find(f => f.id === id)!;
}

/**
 * The remembered predicate, pure: the beat grandfathers first (a
 * remembered place never goes gray again, even if the gate would now be
 * false), then either the anchor or the slow path opens it fresh.
 * Nothing on this path writes: the beat is the unlock scene's to mark.
 */
export function isFeatureRemembered(def: TownFeatureDef, snapshot: GateSnapshot): boolean {
    return (
        snapshot.beats.has(def.beat) ||
        evaluateGate(def.unlock, snapshot) ||
        evaluateGate(def.slowPath, snapshot)
    );
}
