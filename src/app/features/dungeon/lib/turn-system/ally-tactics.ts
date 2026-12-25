/**
 * Ally tactics — the seven orders of the EoS party menu (doc 30 §1.5).
 *
 * They are ONE overlay on the existing scoring table in `enemy-ai.ts`, not a
 * second AI: every tactic is expressed as a gate on the decisions that AI
 * already makes (engage / pursue / retreat / follow / hold), so a Pokemon
 * under orders still picks its move with the same weights, still respects
 * corner-cutting, and still runs its IQ overlays.
 *
 * A tactic is PLAYER-LOCAL state (doc pmd-two-clocks): it is set on the
 * personal clock from the ground menu and never crosses the wire — what a
 * teammate sees is the ally's next action, exactly as before.
 *
 * Keyed by ROSTER id, which is also the ally's entity id, so a tactic
 * survives a floor rebuild and a mid-dungeon leader switch (the old leader
 * becomes an ally again under the id its tactic was stored against).
 *
 * The orders outlive the run (owner 2026-12-04): the save keeps them per
 * roster member (`../ally-tactics-save.ts`, `AllyOrdersSaveService`), and
 * each run start seeds the store from there.
 */
export type AllyTactic =
    /** Let's go together — follow the leader, hit what comes adjacent to either of you. */
    | 'together'
    /** Go after foes — hunt anything in sight, leader be damned. */
    | 'go-after-foes'
    /** Avoid the front — fight at range or not at all; never close the gap. */
    | 'avoid-front'
    /** Get away from here — break off from every foe seen. */
    | 'get-away'
    /** Wait there — hold this tile; swing only at what walks into reach. */
    | 'wait-there'
    /** Avoid trouble — no fights at all, just follow. */
    | 'avoid-trouble'
    /** Group safety — stay glued to the leader before anything else. */
    | 'group-safety';

/** The order the ground menu lists them in (EoS order). */
export const ALLY_TACTICS: readonly AllyTactic[] = [
    'together',
    'go-after-foes',
    'avoid-front',
    'get-away',
    'wait-there',
    'avoid-trouble',
    'group-safety',
] as const;

/** What an ally does with no order given — EoS's "Let's go together!". */
export const DEFAULT_ALLY_TACTIC: AllyTactic = 'together';

export function isAllyTactic(value: unknown): value is AllyTactic {
    return typeof value === 'string' && (ALLY_TACTICS as readonly string[]).includes(value);
}

/** i18n key for a tactic's menu label (`story.party.tactics.*`). */
export function allyTacticLabelKey(tactic: AllyTactic): string {
    return `story.party.tactics.${tactic}.label`;
}

/** i18n key for the one-line explanation under the cursor. */
export function allyTacticHintKey(tactic: AllyTactic): string {
    return `story.party.tactics.${tactic}.hint`;
}

/**
 * The behavioural contract, as flags the AI reads. Everything the tactics
 * feature does to `EnemyAI.decide` goes through this table — adding a
 * tactic is adding a row, never a branch in the decision code.
 *
 * - `engage`   — may spend a turn attacking a hostile at all.
 * - `pursue`   — may spend a turn closing the distance to a hostile (and
 *                chasing where one was last seen). "Go after foes" only.
 * - `nearOnly` — fights only its ENGAGEMENT SET: the living hostiles
 *                adjacent to itself or to the leader (adjacency by the
 *                corner rule, though a move that cuts corners reaches a
 *                diagonal from the ally's own tile). Anything else it sees
 *                is left alone and the ally follows the leader instead —
 *                no setup-state turn against it, and it outranks a nearer
 *                foe outside the set as the target. It may take ONE step
 *                to strike a foe adjacent to the leader. "Let's go
 *                together" (owner report 2026-12-04, #5608). While the
 *                leader stands it also uses a move that already reaches a
 *                farther foe from its own tile (`EnemyAI.standingShot`,
 *                owner 2026-12-24); it never steps for that.
 * - `flee`     — steps AWAY from a visible hostile before anything else.
 * - `keepBack` — refuses to stand next to a hostile: attacks from range,
 *                and backs off when something reaches melee.
 * - `roam`     — may leave its tile for non-combat reasons (following the
 *                leader, chasing a memory). False = "Wait there".
 * - `regroup`  — rejoining the leader outranks fighting.
 * - `fightsLow` — keeps fighting at low HP down to
 *                `BALANCE.allyLowHpFightFraction` rather than
 *                `allyLowHpFraction` before it heals or steps back.
 */
export interface AllyTacticRules {
    engage: boolean;
    pursue: boolean;
    nearOnly: boolean;
    flee: boolean;
    keepBack: boolean;
    roam: boolean;
    regroup: boolean;
    fightsLow: boolean;
}

const RULES: Record<AllyTactic, AllyTacticRules> = {
    together: {
        engage: true,
        pursue: false,
        nearOnly: true,
        flee: false,
        keepBack: false,
        roam: true,
        regroup: false,
        fightsLow: false,
    },
    'go-after-foes': {
        engage: true,
        pursue: true,
        nearOnly: false,
        flee: false,
        keepBack: false,
        roam: true,
        regroup: false,
        fightsLow: true,
    },
    'avoid-front': {
        engage: true,
        pursue: false,
        nearOnly: false,
        flee: false,
        keepBack: true,
        roam: true,
        regroup: false,
        fightsLow: false,
    },
    'get-away': {
        engage: true, // only when cornered — `flee` is tried first
        pursue: false,
        nearOnly: false,
        flee: true,
        keepBack: false,
        roam: true,
        regroup: false,
        fightsLow: false,
    },
    'wait-there': {
        engage: true,
        pursue: false,
        nearOnly: false,
        flee: false,
        keepBack: false,
        roam: false,
        regroup: false,
        fightsLow: false,
    },
    'avoid-trouble': {
        engage: false,
        pursue: false,
        nearOnly: false,
        flee: false,
        keepBack: false,
        roam: true,
        regroup: false,
        fightsLow: false,
    },
    'group-safety': {
        engage: true,
        pursue: false,
        nearOnly: false,
        flee: false,
        keepBack: false,
        roam: true,
        regroup: true,
        fightsLow: false,
    },
};

export function allyTacticRules(tactic: AllyTactic | undefined): AllyTacticRules {
    return RULES[tactic ?? DEFAULT_ALLY_TACTIC] ?? RULES[DEFAULT_ALLY_TACTIC];
}
