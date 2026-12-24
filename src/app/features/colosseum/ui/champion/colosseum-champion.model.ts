import { BALANCE } from '../../../../shared/config/balance.config';
import type { ArmyMember } from '../../lib/colosseum-army';
import { prizeFor, type ArmyRun } from '../../lib/colosseum-army-run';
import { FINAL_BOUT } from '../../lib/colosseum-opponents';

/** One part of a champion's payout, in the order they are added up. */
export type ChampionLineKind = 'purse' | 'bet' | 'prize';

export interface ChampionLine {
    kind: ChampionLineKind;
    amount: number;
}

/** What the Champion screen shows: the army that won, and its payout line by line. */
export interface ChampionView {
    team: readonly ArmyMember[];
    lines: readonly ChampionLine[];
    /** What was paid: the receipt's own payout, which the lines add up to. */
    total: number;
}

/** Each line's words. */
export const CHAMPION_LINE_KEYS: Readonly<Record<ChampionLineKind, string>> = {
    purse: 'story.colosseum.champion.purse',
    bet: 'story.colosseum.champion.bet',
    prize: 'story.colosseum.champion.prize',
};

/**
 * The Champion screen of a run that won its Final (doc 64 polish, finding 3),
 * or null for a run that ended any other way. `bet`: the double-or-nothing
 * bet rode on the Final (`ArmySettled.bet`). It only explains the payout
 * `settleArmyRun` has already paid: the purse, what the bet added to it, and
 * the Final's prize.
 */
export function championView(run: ArmyRun, bet: boolean): ChampionView | null {
    if (run.endReason !== 'champion' || run.payout === undefined) return null;
    const lines: ChampionLine[] = [{ kind: 'purse', amount: run.purse }];
    if (bet) lines.push({ kind: 'bet', amount: run.purse * (BALANCE.colosseum.finalBetMultiple - 1) });
    lines.push({ kind: 'prize', amount: prizeFor(FINAL_BOUT) });
    return { team: run.army, lines, total: run.payout };
}
