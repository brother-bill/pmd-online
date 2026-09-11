import { evaluateGate } from '../lib/progression/gate';
import type { Gate, GateSnapshot } from '../lib/progression/gate';

/**
 * Town-feature registry (doc 19 umbrella; unlock grammar doc 21 §2.1):
 * every comeable-back place in Pokémon Square, declared as data. The hub
 * scene, the Team Log's Charter page, the board notices and the story-key
 * validator all read THIS table — adding a town feature is a config row,
 * an i18n subtree and a station point, not a code change.
 *
 * The fiction (doc 20 §4): things the town forgot went gray; recovering
 * the guild's founding ledger (`square.charter`) shows the player the list.
 * A feature is FORGOTTEN until its beat (`square.<id>`) is set, and
 * REMEMBERED forever after — FeatureGateService marks the beat the first
 * time `unlock` (or `slowPath`) evaluates true, and the beat then
 * grandfathers the feature even if the gate would no longer pass
 * (doc 21 §3.5's no-relocking rule, applied to features).
 *
 * ── The ladder (anchors are RECOMMENDATIONS — the story team moves them
 *    by editing this table; nothing else changes) ─────────────────────────
 *
 * | feature | opens on (unlock)                          | slow path (§4.1) |
 * |---------|--------------------------------------------|------------------|
 * | chat    | guild induction (`act1.guild-induction`)   | Bronze rank      |
 * | pond    | charter + Frosty Forest cleared            | Silver rank      |
 * | yard    | charter + Mt. Thunder cleared              | Silver rank      |
 * | dojo    | charter + Mt. Blaze cleared                | Gold rank        |
 * | plot    | charter + Silver rank                      | Western Cave     |
 * | post    | charter + Gold rank                        | Buried Relic     |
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
export type TownFeatureId = 'chat' | 'pond' | 'plot' | 'yard' | 'dojo' | 'post';

/** Hub station keys owned by town features (chat has no station). */
export type TownStationKey = Exclude<TownFeatureId, 'chat'>;

export interface TownFeatureDef {
    id: TownFeatureId;
    /** Hub station key rendering the place (absent = no physical station). */
    station?: TownStationKey;
    /** The recommended anchor that remembers the feature. */
    unlock: Gate;
    /** Beat marked when first remembered — `square.<id>`, permanent. */
    beat: string;
    /** i18n subtree root, e.g. `story.square.pond`. */
    keyBase: string;
    /** Species of the NPC whose register the hint line is written in. */
    keeper: string;
    /** Non-daily alternate route (doc 21 §4.1) — evaluated alongside unlock. */
    slowPath: Gate;
}

const CHARTER: Gate = { kind: 'beat', beat: 'square.charter' };

export const TOWN_FEATURES: readonly TownFeatureDef[] = [
    {
        id: 'chat',
        unlock: { kind: 'beat', beat: 'act1.guild-induction' },
        beat: 'square.chat',
        keyBase: 'story.square.chat',
        keeper: 'Pelipper',
        slowPath: { kind: 'rank', tier: 2 },
    },
    {
        id: 'pond',
        station: 'pond',
        unlock: {
            kind: 'all',
            of: [CHARTER, { kind: 'cleared', dungeonId: 'frosty-forest' }],
        },
        beat: 'square.pond',
        keyBase: 'story.square.pond',
        keeper: 'Manaphy',
        slowPath: { kind: 'rank', tier: 3 },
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
        id: 'dojo',
        station: 'dojo',
        unlock: {
            kind: 'all',
            of: [CHARTER, { kind: 'cleared', dungeonId: 'mt-blaze' }],
        },
        beat: 'square.dojo',
        keyBase: 'story.square.dojo',
        keeper: 'Ampharos',
        slowPath: { kind: 'rank', tier: 4 },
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
        beat: 'square.post',
        keyBase: 'story.square.post',
        // Doc 24 is "Pelipper's Trade Post" and §7 gives him the hint line
        // verbatim ("…He is the postmaster."). Kecleon runs the Import STALL
        // inside the Post (§3.4), which is a counter, not the counter.
        keeper: 'Pelipper',
        slowPath: { kind: 'cleared', dungeonId: 'buried-relic' },
    },
];

export function getTownFeature(id: TownFeatureId): TownFeatureDef {
    return TOWN_FEATURES.find(f => f.id === id)!;
}

/**
 * The remembered predicate, pure: the beat grandfathers first (a
 * remembered place never goes gray again, even if the gate would now be
 * false), then either the anchor or the slow path opens it fresh.
 * FeatureGateService is responsible for MARKING the beat the first time
 * this flips true; this function only reads.
 */
export function isFeatureRemembered(def: TownFeatureDef, snapshot: GateSnapshot): boolean {
    return (
        snapshot.beats.has(def.beat) ||
        evaluateGate(def.unlock, snapshot) ||
        evaluateGate(def.slowPath, snapshot)
    );
}
