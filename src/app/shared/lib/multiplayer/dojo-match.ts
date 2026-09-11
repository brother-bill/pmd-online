import type { DojoRuleset } from './dojo-ruleset';
import { winsNeeded } from './dojo-ruleset';

/**
 * Sparring match state and outcome rules (design doc 25 §4–§6).
 *
 * Everything here is pure and takes primitives, never a FloorSimState — the
 * inputs that decide a match split cleanly in two:
 *   - SHARED, replicated facts (who is seated, who fainted, who forfeited)
 *     live in the reducer state and are byte-identical on every client;
 *   - LIVE hp, which is owner-authoritative presence and never enters the
 *     hash, is passed in explicitly by the host at the one moment it is
 *     needed (the turn-limit decision).
 * Keeping the two apart is what stops "who won" from ever depending on a
 * number one client can see and another cannot.
 */

export type DojoEndReason = 'ko' | 'turnLimit' | 'forfeit';

export interface DojoMatchResult {
    /** Winning team id, or null for a draw (mutual KO / tied HP%). */
    winnerTeam: string | null;
    reason: DojoEndReason;
}

export interface DojoMatchState {
    ruleset: DojoRuleset;
    /** Seated fighters in seat order; teams are derived from this (§4). */
    seats: string[];
    /** World round the current game started on — the turn limit counts from here. */
    startRound: number;
    /** 1-based game number inside a best-of series. */
    game: number;
    /** Host-ordered KOs this game. */
    fainted: string[];
    /** Host-ordered forfeits this game (quit, or the disconnect sweep). */
    forfeited: string[];
    /** Series tally, teamId → games taken. */
    wins: Record<string, number>;
    /** Set once `matchEnded` has been ordered for the current game. */
    result?: DojoMatchResult;
}

export function initialMatchState(
    ruleset: DojoRuleset,
    seats: readonly string[],
    startRound: number,
): DojoMatchState {
    return {
        ruleset,
        seats: [...seats],
        startRound,
        game: 1,
        fainted: [],
        forfeited: [],
        wins: {},
    };
}

/** Everyone who is out of the current game (KO'd or forfeited). */
export function eliminatedPeers(match: DojoMatchState): Set<string> {
    return new Set([...match.fainted, ...match.forfeited]);
}

/** Team ids that still have at least one fighter standing. */
export function liveTeams(
    teams: Record<string, string>,
    match: DojoMatchState,
): string[] {
    const out = eliminatedPeers(match);
    const live = new Set<string>();
    for (const peerId of match.seats) {
        if (out.has(peerId)) continue;
        const team = teams[peerId];
        if (team !== undefined) live.add(team);
    }
    return [...live].sort();
}

/** Every team with a seat this game, whether or not it still stands. */
export function seatedTeams(
    teams: Record<string, string>,
    match: DojoMatchState,
): string[] {
    const all = new Set<string>();
    for (const peerId of match.seats) {
        const team = teams[peerId];
        if (team !== undefined) all.add(team);
    }
    return [...all].sort();
}

/**
 * Elimination check after a KO or a forfeit. One team left standing wins;
 * zero left (a simultaneous KO — the speed-ordered hit flush can land two
 * lethal blows in one round) is an honest draw, not a coin flip.
 *
 * `cause` is what just happened, so the reason a 2v2 ends reflects the
 * final blow rather than a guess made from the whole history.
 */
export function decideByElimination(
    teams: Record<string, string>,
    match: DojoMatchState,
    cause: 'ko' | 'forfeit',
): DojoMatchResult | null {
    if (match.result) return null;
    if (seatedTeams(teams, match).length < 2) return null; // not a match yet
    const live = liveTeams(teams, match);
    if (live.length > 1) return null;
    return { winnerTeam: live[0] ?? null, reason: cause };
}

/** Per-team HP fraction — the turn-limit tiebreak (doc 25 §6). */
export function teamHpPercent(
    teams: Record<string, string>,
    match: DojoMatchState,
    vitals: Record<string, { hp: number; maxHp: number } | undefined>,
): Record<string, number> {
    const totals: Record<string, { hp: number; maxHp: number }> = {};
    const out = eliminatedPeers(match);
    for (const peerId of match.seats) {
        const team = teams[peerId];
        if (team === undefined) continue;
        const bucket = (totals[team] ??= { hp: 0, maxHp: 0 });
        const vital = vitals[peerId];
        // An eliminated fighter contributes 0 hp but still counts toward the
        // team's maxHp: a 2v2 that traded one KO must not read as "full
        // health" just because its survivor is untouched.
        const maxHp = Math.max(0, vital?.maxHp ?? 0);
        bucket.maxHp += maxHp;
        if (!out.has(peerId)) bucket.hp += Math.max(0, Math.min(vital?.hp ?? 0, maxHp));
    }
    const percent: Record<string, number> = {};
    for (const [team, bucket] of Object.entries(totals)) {
        percent[team] = bucket.maxHp > 0 ? bucket.hp / bucket.maxHp : 0;
    }
    return percent;
}

/**
 * Turn-limit verdict: highest team HP% takes it, an exact tie is a draw.
 * Ties are not broken by seat order or peer id on purpose — an arbitrary
 * tiebreak would read as a real result to the loser.
 */
export function decideByTurnLimit(
    teams: Record<string, string>,
    match: DojoMatchState,
    vitals: Record<string, { hp: number; maxHp: number } | undefined>,
): DojoMatchResult {
    const percent = teamHpPercent(teams, match, vitals);
    let best = -1;
    let winner: string | null = null;
    let tied = false;
    for (const team of Object.keys(percent).sort()) {
        const value = percent[team];
        if (value > best) {
            best = value;
            winner = team;
            tied = false;
        } else if (value === best) {
            tied = true;
        }
    }
    return { winnerTeam: tied ? null : winner, reason: 'turnLimit' };
}

/** Has the turn limit been reached? (`turnLimit: 0` = never) */
export function turnLimitReached(match: DojoMatchState, round: number): boolean {
    const limit = match.ruleset.turnLimit;
    if (limit <= 0) return false;
    return round - match.startRound >= limit;
}

/** Series verdict once a game has been recorded, or null while it runs. */
export function seriesWinner(match: DojoMatchState): string | null {
    const needed = winsNeeded(match.ruleset.bestOf);
    for (const team of Object.keys(match.wins).sort()) {
        if (match.wins[team] >= needed) return team;
    }
    return null;
}

/** Is the whole series over (someone took it, or games ran out)? */
export function seriesComplete(match: DojoMatchState): boolean {
    if (seriesWinner(match) !== null) return true;
    return match.result !== undefined && match.game >= match.ruleset.bestOf;
}

/**
 * Roll the match into the next game of a series (rematch). Seats, ruleset
 * and the win tally survive; everything about the finished game is cleared.
 */
export function nextGame(match: DojoMatchState, startRound: number): DojoMatchState {
    return {
        ...match,
        startRound,
        game: match.game + 1,
        fainted: [],
        forfeited: [],
        result: undefined,
    };
}

/**
 * Order simultaneous player-vs-player hits (doc 25 §6). Everything landed in
 * the same round resolves fastest-first; equal speed falls back to peer id,
 * which is a stable string every client already agrees on. Packet arrival
 * order is deliberately NOT a factor — it differs per client, and letting it
 * decide who lands first would make the same round end two different ways on
 * two screens.
 */
export function orderHitsBySpeed<T extends { from: string; speed?: number }>(
    hits: readonly T[],
): T[] {
    return [...hits].sort((a, b) => {
        const speedDelta = (b.speed ?? 0) - (a.speed ?? 0);
        if (speedDelta !== 0) return speedDelta;
        return a.from < b.from ? -1 : a.from > b.from ? 1 : 0;
    });
}
