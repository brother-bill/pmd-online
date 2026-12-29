import type { LibIconName } from '@singularity/ngx-ui';
import {
    SEEDED_RUN_FLOORS_BY_MODE,
    SEEDED_WEEKLY_REWARD,
    seededRewardFor,
    seededSealFor,
    type SeededRunMode,
    type SeededSeal,
} from '@singularity/pmd-contracts';
import type { SeededGrant, SeededResult } from '../../../shared/lib/records/seeded-records';
import { itemNameText } from '../../../shared/lib/items/item-name';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import { PLAYER_BADGE_VIEWS, isPlayerBadge } from '../../../shared/lib/player-badges/player-badges';
import { documentLocale } from '../../../shared/lib/util/intl-locale';
import type { SeededTranslate } from './seeded-entry';

/**
 * The Weekly Trial's one rewarded attempt in words (doc 87 §10, #7234): the
 * seals, the line the run logs as one is banked, and what the result screen
 * says it paid, or would have. Pure. Every number is the contract's
 * (`SEEDED_WEEKLY_REWARD`), the table api-time grants from.
 */

/** A seal's numeral, as every language writes it. */
const SEAL_NUMERALS: Readonly<Record<Exclude<SeededSeal, 0>, string>> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

/** The icon beside a seal's words, on the board and the result screen. The words say it; the icon only marks it. */
export const SEEDED_SEAL_ICON: LibIconName = 'verified';
/** The icon beside "No seal". */
export const SEEDED_NO_SEAL_ICON: LibIconName = 'remove';

/** "Seal II", or "No seal" for 0. */
export function seededSealName(t: SeededTranslate, seal: number): string {
    const numeral = SEAL_NUMERALS[seal as Exclude<SeededSeal, 0>];
    return numeral ? t('dungeon.seeded.seal.name', { seal: numeral }) : t('dungeon.seeded.seal.none');
}

/** An amount of Poké as the page's language writes a number: "1,500". */
export function seededPoke(amount: number): string {
    return amount.toLocaleString(documentLocale());
}

/** What the seals ask for and pay in all, for the gate's panel: the floor of each, and the week's caps. */
export function seededSealTableParams(): Record<string, string | number> {
    const [first, second, third, fourth] = SEEDED_WEEKLY_REWARD.seals;
    return {
        first: first.floor,
        second: second.floor,
        third: third.floor,
        fourth: fourth.floor,
        poke: seededPoke(SEEDED_WEEKLY_REWARD.caps.vaultPoke),
        items: SEEDED_WEEKLY_REWARD.caps.chestRolls,
    };
}

/** The seal a weekly result's depth and end reach. A floor no weekly has (an edited save) reads as its nearest. */
export function seededSealOf(result: Pick<SeededResult, 'floor' | 'end'>): SeededSeal {
    const floor = Math.min(Math.max(0, Math.floor(result.floor)), SEEDED_RUN_FLOORS_BY_MODE.weekly);
    return seededSealFor(floor, result.end);
}

/**
 * The line a rewarded attempt logs when the server accepts the checkpoint of
 * `floor`, and the seal it banked; null when `floor` reaches none past
 * `banked`. A checkpoint that got lost is no lost seal: the next floor's
 * carries the depth on, and its line names the seal then.
 */
export function seededSealBanked(floor: number, banked: SeededSeal): { readonly seal: SeededSeal; readonly line: LogLine } | null {
    const seal = seededSealFor(floor, null);
    if (seal === 0 || seal <= banked) return null;
    const pays = seededRewardFor(seal);
    return {
        seal,
        line: {
            key: pays.chestRolls > 0 ? 'dungeon.log.seeded.seal-banked-chest' : 'dungeon.log.seeded.seal-banked',
            params: { seal: SEAL_NUMERALS[seal], poke: seededPoke(pays.vaultPoke) },
            tone: 'reward',
        },
    };
}

/** The seal already told of when a reload brings the run back on `floor`: that of the floors above it. */
export function seededSealBefore(floor: number): SeededSeal {
    return seededSealFor(Math.max(0, floor - 1), null);
}

/** One line of the reward: its words, and the icon that marks it. */
export interface SeededRewardLine {
    readonly key: string;
    readonly icon: LibIconName;
    readonly text: string;
}

/** The result screen's reward section. */
export interface SeededRewardView {
    /**
     * `paid`: the rewarded attempt's grant. `waiting`: a rewarded attempt
     * whose grant is not in yet. `practice`: what a rewarded attempt would
     * have paid at this depth. `ranked`: an attempt for the board alone, the
     * week having paid before it started again (doc 87 §12).
     */
    readonly kind: 'paid' | 'waiting' | 'practice' | 'ranked';
    readonly heading: string;
    readonly lines: readonly SeededRewardLine[];
}

function badgeNames(t: SeededTranslate, ids: readonly string[]): string {
    return ids
        .filter(isPlayerBadge)
        .map(id => t(PLAYER_BADGE_VIEWS[id].nameKey))
        .join(', ');
}

function sealLine(t: SeededTranslate, seal: SeededSeal): SeededRewardLine {
    if (seal === 0) {
        const first = SEEDED_WEEKLY_REWARD.seals[0].floor;
        return { key: 'seal', icon: SEEDED_NO_SEAL_ICON, text: t('dungeon.seeded.reward.no_seal', { floor: first }) };
    }
    return { key: 'seal', icon: SEEDED_SEAL_ICON, text: seededSealName(t, seal) };
}

function paidLines(t: SeededTranslate, grant: SeededGrant, reached: SeededSeal): SeededRewardLine[] {
    const lines = [sealLine(t, grant.seal)];
    // The week pays its best attempt: the one a restart cut short went deeper than this (doc 87 §12).
    if (grant.seal > reached) lines.push({ key: 'earlier', icon: 'info', text: t('dungeon.seeded.reward.earlier') });
    if (grant.vaultPoke > 0) {
        lines.push({ key: 'poke', icon: 'payments', text: t('dungeon.seeded.reward.poke', { poke: seededPoke(grant.vaultPoke) }) });
    } else if (grant.seal > 0) {
        // The seal stands and the credit was withheld (an account banned or frozen as it was settled).
        lines.push({ key: 'withheld', icon: 'info', text: t('dungeon.seeded.reward.withheld') });
    }
    grant.items.forEach((item, index) => {
        const name = itemNameText(item.itemId, t);
        lines.push({ key: `item-${index}`, icon: 'redeem', text: t('dungeon.seeded.reward.item', { item: name, count: item.qty }) });
    });
    const badges = badgeNames(t, grant.badges);
    if (badges) lines.push({ key: 'badge', icon: 'star', text: t('dungeon.seeded.reward.badge', { badge: badges }) });
    return lines;
}

function practiceLines(t: SeededTranslate, seal: SeededSeal): SeededRewardLine[] {
    const lines = [sealLine(t, seal)];
    if (seal === 0) return lines;
    const pays = seededRewardFor(seal);
    lines.push({ key: 'poke', icon: 'payments', text: t('dungeon.seeded.reward.would_poke', { poke: seededPoke(pays.vaultPoke) }) });
    if (pays.chestRolls > 0) {
        lines.push({ key: 'item-0', icon: 'redeem', text: t('dungeon.seeded.reward.would_items', { count: pays.chestRolls }) });
    }
    const badges = badgeNames(t, pays.badges);
    if (badges) lines.push({ key: 'badge', icon: 'star', text: t('dungeon.seeded.reward.would_badge', { badge: badges }) });
    return lines;
}

/**
 * What the result screen says of the week's reward, or null for the daily,
 * which pays none.
 *
 * - The rewarded attempt with its grant: the seal, the Poké, each Trial
 *   Chest item, and a badge earned for the first time.
 * - The rewarded attempt with none yet (its end still owed, refused, or the
 *   Post could not take the credit): that the server pays the deepest floor
 *   it holds, never a figure it has not granted.
 * - One that only ranks: that the week had paid before it started again.
 * - A practice attempt: what the rewarded one would have paid at its depth,
 *   by the table. The chest's item is a roll, so only its count is said.
 */
export function seededRewardView(t: SeededTranslate, mode: SeededRunMode, result: SeededResult): SeededRewardView | null {
    if (mode === 'daily') return null;
    if (!result.rewarded) {
        return { kind: 'practice', heading: t('dungeon.seeded.reward.heading_practice'), lines: practiceLines(t, seededSealOf(result)) };
    }
    const heading = t('dungeon.seeded.reward.heading_paid');
    if (result.paidBefore) return { kind: 'ranked', heading, lines: [{ key: 'ranked', icon: 'info', text: t('dungeon.seeded.reward.ranked') }] };
    const grant = result.recording?.state === 'recorded' ? result.recording.reward : undefined;
    if (grant) return { kind: 'paid', heading, lines: paidLines(t, grant, seededSealOf(result)) };
    return { kind: 'waiting', heading, lines: [{ key: 'waiting', icon: 'hourglass_empty', text: t('dungeon.seeded.reward.waiting') }] };
}
