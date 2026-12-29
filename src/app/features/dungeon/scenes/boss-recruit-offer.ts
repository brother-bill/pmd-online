import type { TranslationService } from '@singularity/ngx-utils';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { newRecruitId, type ReceiptAsk, type RecruitJoin } from '../../../shared/lib/registry/waiting-receipts';
import { BALANCE } from '../../../shared/config/balance.config';
import { RECRUIT_ASK_ICON } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { RegisterListService } from '../services/register-list/register-list.service';
import { getDefaultMoveset, type DungeonTurnStore } from '../lib/turn-system';
import { STORY_DIALOG_BACKDROP } from './story-dialog-backdrop';

/** What an offer borrows from the floor it is made on. */
export interface BossOfferHost {
    readonly saveService: SaveService;
    readonly dialogService: DialogService;
    readonly dungeonTurnStore: DungeonTurnStore;
    readonly trans: TranslationService;
    readonly registerList: Pick<RegisterListService, 'askLine'>;
}

/** A beaten boss that asks to join. */
export interface AskingBoss {
    species: string;
    /** The level it fought at, and joins at. */
    level: number;
    shiny: boolean;
    /** The receipt it would get (`bossReceiptAsk`); absent where the Guild Register files none. */
    receipt?: ReceiptAsk;
    /** How it joins: into storage, and under which id. Absent, it takes an open place on the team, else storage, and an id is made up. */
    joinsAs?: { id: string; toStorage: true };
    /** Runs the hand-over so that no reload can have it twice (`BossFloor.payBossOnce`); `recruit` is what it hands over, under the roster id `id`. */
    once(handOver: () => Promise<unknown>, recruit: RecruitJoin, id: string): Promise<void>;
}

export type BossAnswer = 'joined' | 'declined' | 'full';

/**
 * One boss's offer to join: the roster cap, the question, and the hand-over.
 * The nickname is the caller's to ask, once what it keeps of the joining is
 * settled (`recruit-nickname-ask.ts`).
 * Every ordinary boss comes through here, a dungeon's (`BossFloor.offerBoss`)
 * and the Pit's mini bosses (`pit-mini-boss-ask.ts`), so what holds for a boss
 * that joins is written once.
 */
export async function offerBossRecruit(host: BossOfferHost, boss: AskingBoss): Promise<BossAnswer> {
    const { species, level, shiny } = boss;
    // Roster cap (doc 28 §4). Refused BEFORE the offer, and the offer is
    // not consumed: declining writes nothing, so a boss that couldn't fit
    // today can still ask later once there's room.
    if (!(await host.saveService.canAddToRoster())) {
        host.dungeonTurnStore.addMessage('story.register.cap.boss', { species, cap: BALANCE.rosterCap });
        return 'full';
    }

    // The player decides, same as a wild recruit (doc 03 §3): a legendary
    // joining is an offer, not a conscription.
    const text = (key: string, params?: Record<string, string>): string => {
        const value: unknown = host.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    };
    const accepted = await host.dialogService.confirm(
        {
            icon: RECRUIT_ASK_ICON,
            title: shiny
                ? text('story.dungeon.recruit.title-shiny', { name: species })
                : text('story.dungeon.boss.recruit.title', { species }),
            body: text('story.dungeon.boss.recruit.body', { species }),
            note: host.registerList.askLine(boss.receipt),
            confirmLabel: text('story.dungeon.recruit.accept'),
            cancelLabel: text('story.colosseum.finalBet.cancel'),
        },
        STORY_DIALOG_BACKDROP,
    );
    if (!accepted) {
        host.dungeonTurnStore.addMessage('dungeon.log.recruit.boss-declined', { name: species });
        return 'declined';
    }

    const moves = await getDefaultMoveset(species, level);
    const id = boss.joinsAs?.id ?? newRecruitId(species);
    // No `prizeSource`: a boss moved to join is a recruit, not a prize, and
    // it has no run to name, so it writes no ledger row.
    const joins = {
        moves,
        isBossRecruit: true,
        ...(shiny ? { shiny: true } : {}),
        ...(boss.joinsAs ? { toStorage: boss.joinsAs.toStorage } : {}),
        origin: 'boss' as const,
    };
    await boss.once(
        () => host.saveService.addToRoster(species, level, { ...joins, id }),
        { species, level, ...joins },
        id,
    );
    return 'joined';
}
