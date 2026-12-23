import type { Mission } from '@singularity/pmd-contracts';
import { getStoryQuest } from '../../../../story/config/story-quests';
import { missionTitle, type MissionTitleText } from '../../../lib/missions/mission-title';
import { eggReceiptLine, turnInCreditLine } from '../../../lib/missions/turn-in-lines';
import type { BatchTurnIn } from '../../../services/mission-turn-in/mission-turn-in.service';

/** One sentence of a row, and the items it names, whose pictures are drawn beside it. */
export interface TurnInSummaryLine {
    text: string;
    itemIds?: readonly string[];
}

/** One job's row in the square's turn-in summary (doc 82 §8). */
export interface TurnInSummaryRow {
    /** The job, as the board titles it. */
    title: string;
    /** What it paid, one sentence a line; or why it paid nothing. */
    lines: TurnInSummaryLine[];
    /** False for a job that paid nothing (expired, or left for the board). */
    paid: boolean;
}

/** What the summary shows: a row a job, and the money and rank points all of them paid. */
export interface TurnInSummaryData {
    rows: TurnInSummaryRow[];
    total: { money: number; rp: number };
}

/**
 * The summary of an arrival's turn-ins (doc 82 §8), or null when there is
 * nothing to tell: no job finished, or each one another board had already
 * taken (`already-turned-in`, which pays nothing here and needs no word).
 *
 * - A paid job: its money and rank points, its items (the job's own, a
 *   top-rank notice's treasure or Dust), the Egg's outcome and the vault credit
 *   (or why there was none, when the server says).
 *   A rescued Pokémon who asks to join (`board-recruit.ts`) is not here:
 *   it asks after this summary and the rank-ups.
 * - An expired daily job: that it expired and paid nothing.
 * - A job left unpaid (an Egg that could not be read, a turn-in that
 *   failed): why, and to turn it in at the board.
 */
export function turnInSummary(results: readonly BatchTurnIn[], t: MissionTitleText): TurnInSummaryData | null {
    const rows: TurnInSummaryRow[] = [];
    const total = { money: 0, rp: 0 };
    for (const { doc, outcome } of results) {
        const title = jobTitle(doc.missionJson as unknown as Mission, t);
        switch (outcome.kind) {
            case 'already-turned-in':
                continue;
            case 'expired':
                rows.push({ title, lines: [{ text: t('story.turn-in-summary.expired') }], paid: false });
                continue;
            case 'egg-unreadable':
                rows.push({ title, lines: [{ text: t('story.turn-in-summary.egg-unreadable') }], paid: false });
                continue;
            case 'failed':
                rows.push({ title, lines: [{ text: t('story.turn-in-summary.failed') }], paid: false });
                continue;
            case 'paid': {
                const { money, rp } = outcome.mission.reward;
                total.money += money;
                total.rp += rp;
                const lines: TurnInSummaryLine[] = [{ text: rewardLine(money, rp, t) }];
                if (outcome.payment.itemNames.length > 0) {
                    lines.push({
                        text: t('story.turn-in-summary.items', { items: outcome.payment.itemNames.join(', ') }),
                        itemIds: outcome.payment.itemIds,
                    });
                }
                lines.push({ text: eggReceiptLine(outcome.payment.egg, t) });
                lines.push({ text: turnInCreditLine(outcome, t) });
                rows.push({ title, lines: lines.filter(line => line.text !== ''), paid: true });
                continue;
            }
        }
    }
    return rows.length > 0 ? { rows, total } : null;
}

/** A story quest by its own title, as the board's story tab names it; a daily job as the board titles it. */
function jobTitle(mission: Mission, t: MissionTitleText): string {
    const quest = mission.kind === 'story' ? getStoryQuest(mission.id.replace(/^story-/, '')) : undefined;
    return quest ? t('story.board.quest-title', { title: t(quest.titleKey) }) : missionTitle(mission, t);
}

/** The money and rank points one job paid, or '' for neither. */
function rewardLine(money: number, rp: number, t: MissionTitleText): string {
    if (money > 0 && rp > 0) return t('story.turn-in-summary.paid', { money, rp });
    if (money > 0) return t('story.turn-in-summary.paid-money', { money });
    if (rp > 0) return t('story.turn-in-summary.paid-rp', { rp });
    return '';
}
