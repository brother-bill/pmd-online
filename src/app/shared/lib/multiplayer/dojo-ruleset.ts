import { BALANCE } from '../../config/balance.config';

/**
 * Sparring rulesets (design doc 25 §6) — pure data, no Angular/Phaser, JSON
 * serializable: the opener puts one on the wire in `dojoStart` and every
 * seat runs the match from that exact object.
 *
 * Nothing here is competitive infrastructure. Doc 19 §5.1 binds P2P results
 * to *cosmetic*: damage is attacker-computed and owner-applied, which is
 * cheatable inside a code-shared party, so a match produces a record that
 * says CLAIMED and never a standing. There is deliberately no ranked mode
 * and no sparring string anywhere uses the word "rank".
 */

/** 1v1 and 2v2 fix their seat count; ffa seats 2..dojoMaxSeats. */
export type DojoMode = '1v1' | '2v2' | 'ffa';
/** Bags: 'none' strips consumables, 'kit' gives every seat the same kit. */
export type DojoItems = 'none' | 'kit';
export type DojoHazards = 'none' | 'traps' | 'terrain' | 'both';

export interface DojoRuleset {
    mode: DojoMode;
    /**
     * Level sync: a temporary ceiling on the COPIES that fight (pmd-damage
     * takes level as a pure input — see calculatePMDDamage's attackerLevel/
     * defenderLevel). The saved roster is never touched, so an over-levelled
     * partner is capped for the match and walks out unchanged.
     */
    levelCap: number;
    items: DojoItems;
    hazards: DojoHazards;
    /** Rounds before team HP% decides it. 0 = no limit. */
    turnLimit: number;
    /** Series length; odd, so a best-of always resolves. */
    bestOf: number;
}

export const DOJO_DEFAULT_RULESET: DojoRuleset = {
    mode: '1v1',
    levelCap: BALANCE.dojoLevelCapDefault,
    items: 'none',
    hazards: 'none',
    turnLimit: BALANCE.dojoTurnLimitRounds,
    bestOf: BALANCE.dojoBestOfDefault,
};

const MODES: readonly DojoMode[] = ['1v1', '2v2', 'ffa'];
const ITEMS: readonly DojoItems[] = ['none', 'kit'];
const HAZARDS: readonly DojoHazards[] = ['none', 'traps', 'terrain', 'both'];

/** Seat range a mode accepts. ffa is open up to the party ceiling. */
export function seatRangeForMode(mode: DojoMode): { min: number; max: number } {
    if (mode === '1v1') return { min: 2, max: 2 };
    if (mode === '2v2') return { min: 4, max: 4 };
    return { min: 2, max: BALANCE.dojoMaxSeats };
}

function clamp(value: number, min: number, max: number, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Clamp an arbitrary (possibly peer-supplied) ruleset into the legal space.
 * A peer's `dojoStart` crosses the wire as plain JSON, so this is the one
 * place that decides what a match can be — every seat normalizes the same
 * payload and lands on the same object.
 */
export function normalizeRuleset(input?: Partial<DojoRuleset> | null): DojoRuleset {
    const mode = MODES.includes(input?.mode as DojoMode)
        ? (input!.mode as DojoMode)
        : DOJO_DEFAULT_RULESET.mode;
    const rawTurnLimit = input?.turnLimit;
    // 0 is meaningful (no limit) and must survive the clamp
    const turnLimit =
        rawTurnLimit === 0
            ? 0
            : clamp(
                  rawTurnLimit ?? DOJO_DEFAULT_RULESET.turnLimit,
                  BALANCE.dojoTurnLimitMin,
                  BALANCE.dojoTurnLimitMax,
                  DOJO_DEFAULT_RULESET.turnLimit,
              );
    // Even best-of values can draw a series — round up to the next odd
    const bestOfRaw = clamp(
        input?.bestOf ?? DOJO_DEFAULT_RULESET.bestOf,
        1,
        BALANCE.dojoBestOfMax,
        DOJO_DEFAULT_RULESET.bestOf,
    );
    return {
        mode,
        levelCap: clamp(
            input?.levelCap ?? DOJO_DEFAULT_RULESET.levelCap,
            BALANCE.dojoLevelCapMin,
            BALANCE.dojoLevelCapMax,
            DOJO_DEFAULT_RULESET.levelCap,
        ),
        items: ITEMS.includes(input?.items as DojoItems)
            ? (input!.items as DojoItems)
            : DOJO_DEFAULT_RULESET.items,
        hazards: HAZARDS.includes(input?.hazards as DojoHazards)
            ? (input!.hazards as DojoHazards)
            : DOJO_DEFAULT_RULESET.hazards,
        turnLimit,
        bestOf: bestOfRaw % 2 === 0 ? bestOfRaw + 1 : bestOfRaw,
    };
}

/** Games one side must take to close a best-of series. */
export function winsNeeded(bestOf: number): number {
    return Math.floor(Math.max(1, bestOf) / 2) + 1;
}

/**
 * Seat → team assignment. Deterministic from seat ORDER alone, so the
 * opener's `seats` array is the whole story and every client (including a
 * spectator who resyncs from a snapshot) derives identical teams.
 */
export function teamsForSeats(
    seats: readonly string[],
    mode: DojoMode,
): Record<string, string> {
    const teams: Record<string, string> = {};
    seats.forEach((peerId, index) => {
        if (!peerId) return;
        // 2v2 pairs adjacent seats; 1v1 and ffa give every seat its own side
        teams[peerId] = teamIdAt(mode === '2v2' ? Math.floor(index / 2) : index);
    });
    return teams;
}

/** Stable team ids: 'a', 'b', 'c'… — ids, never display strings. */
export function teamIdAt(index: number): string {
    return String.fromCharCode(97 + Math.max(0, index));
}

/**
 * Non-colour team marks (WCAG 2.2 AA — no state carried by colour alone).
 * Each team reads as a LETTER plus a distinct SHAPE, so the two sides stay
 * apart in greyscale, for a colour-blind player, and in a screen reader
 * (the letter is what gets announced).
 */
const TEAM_SHAPES = ['●', '■', '▲', '◆', '★', '✚', '⬟', '✦'];

export function teamShape(teamId: string): string {
    const index = teamId.charCodeAt(0) - 97;
    return TEAM_SHAPES[index] ?? TEAM_SHAPES[TEAM_SHAPES.length - 1];
}

/** Display letter for a team id ('a' → 'A'). */
export function teamLetter(teamId: string): string {
    return (teamId || 'a').charAt(0).toUpperCase();
}

/** Is this seat count legal for the mode? (lobby Start gate) */
export function seatCountValid(seats: readonly string[], mode: DojoMode): boolean {
    const filled = seats.filter(Boolean).length;
    const { min, max } = seatRangeForMode(mode);
    if (filled !== seats.length) return false; // a hole in the seat list
    if (filled < min || filled > max) return false;
    if (mode === 'ffa') return true;
    return filled === min;
}
