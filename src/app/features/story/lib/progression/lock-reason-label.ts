import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import type { LockReason } from './unlock';

/** `TranslationService.instant`, narrowed to what a sentence needs. */
export type LockReasonTranslate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Why a door is shut, as a sentence (doc 21 §4.3). Shared by the dungeon
 * gate's rows and the world map's info card (doc 41 §8), so a shut region
 * gives the same reason on both surfaces.
 *
 * Ids never reach the player: a beat id is an engineering string, so "the
 * story hasn't taken you there yet" is both truer and kinder than printing
 * `act2.clash`.
 *
 * `alternatives > 1` means the reason came from an `any` — there is more
 * than one road in, and naming only the first would read as a chore-lock
 * (doc 21 §4.1's whole point is that there is always another way).
 */
export function lockReasonLabel(reason: LockReason | null, t: LockReasonTranslate): string {
    if (!reason) return '';
    const base = lockReasonSentence(reason, t);
    return (reason.alternatives ?? 1) > 1
        ? t('dungeon_select.lock.or_other', { reason: base })
        : base;
}

function lockReasonSentence(reason: LockReason, t: LockReasonTranslate): string {
    switch (reason.kind) {
        case 'cleared': {
            const dungeon = getDungeonById(reason.dungeonId ?? '')?.displayName ?? '???';
            return (reason.times ?? 1) > 1
                ? t('dungeon_select.lock.cleared_times', { dungeon, times: reason.times! })
                : t('dungeon_select.lock.cleared', { dungeon });
        }
        case 'region': {
            const def = REGIONS.find(r => r.id === reason.regionId);
            return t('dungeon_select.lock.region', {
                region: def ? t(`${def.keyBase}.name`) : (reason.regionId ?? '???'),
            });
        }
        case 'rank': {
            const tier = RANK_TIERS.find(entry => entry.tier === reason.tier);
            return t('dungeon_select.lock.rank', { rank: tier?.name ?? String(reason.tier ?? '') });
        }
        case 'token':
            return t('dungeon_select.lock.token', { count: reason.count ?? 1 });
        case 'key':
            return t('dungeon_select.lock.key');
        case 'beat':
            return t('dungeon_select.lock.beat');
        case 'choice':
            return t('dungeon_select.lock.choice');
        default:
            return t('dungeon_select.lock.unknown');
    }
}
