import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { loadPmdDex } from '../../../../shared/lib/pokemon-data';
import { RECRUIT_ASK_ICON } from '../../../../shared/lib/recruit-ask/recruit-ask';
import { RegisterListService } from '../../../dungeon/services/register-list/register-list.service';
import { getDefaultMoveset } from '../../../dungeon/lib/turn-system/entity-stats-factory';
import { boardRecruitRosterId, type BoardRecruitOffer } from '../../lib/missions/board-recruit';

/**
 * What came of a rescued Pokémon's ask: it joined, the player said No, or
 * the roster was full and the player was told so instead of being asked.
 */
export type BoardRecruitAnswer = 'joined' | 'declined' | 'roster-full';

/**
 * A daily rescue notice's rescued Pokémon asking to join (`board-recruit.ts`;
 * owner 2026-12-21, "It should ask to join the team after the turn-in").
 *
 * The caller asks once its turn-in screens are done (the board after its
 * reward scene and rank-ups, the square's arrival after its summary and
 * rank-ups), once per paid turn-in that carries an offer
 * (`TurnInPaid.recruit`). Each turn-in pays once, so each offer is asked
 * once: No is free and final for that client.
 *
 * - The question is the ordinary recruit question, the one a wild Pokémon
 *   asks in a dungeon (`story.dungeon.recruit.*`), with the job's level.
 * - A full roster (`BALANCE.rosterCap`) is told so in a notice, and nothing
 *   is asked.
 * - Yes adds it to Kangaskhan Storage under the notice's fixed roster id
 *   (`boardRecruitRosterId`), at the offer's level with that level's moves,
 *   filed `unfiled`. Nothing joins without a Yes.
 */
@Injectable({ providedIn: 'root' })
export class BoardRecruitOfferService {
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly registerList = inject(RegisterListService);

    async ask(offer: BoardRecruitOffer): Promise<BoardRecruitAnswer> {
        const id = boardRecruitRosterId(offer.missionId);
        // Already here (asked before and accepted): nothing to ask.
        if ((await this.save.getRoster()).some(entry => entry.id === id)) return 'joined';
        if (!(await this.save.canAddToRoster())) {
            await this.tellRosterFull(offer);
            return 'roster-full';
        }
        const params = { name: offer.species, level: offer.level };
        const yes = await this.dialogs.confirm({
            icon: RECRUIT_ASK_ICON,
            title: this.t('story.dungeon.recruit.title', params),
            body: this.t('story.dungeon.recruit.body', params),
            // It joins in town, on no expedition: it gets no receipt
            note: this.registerList.askLine(undefined),
            confirmLabel: this.t('story.dungeon.recruit.accept'),
            cancelLabel: this.t('story.dungeon.recruit.decline'),
        });
        if (!yes) return 'declined';
        // The roster may have filled while the question was open (another tab).
        if (!(await this.save.canAddToRoster())) {
            await this.tellRosterFull(offer);
            return 'roster-full';
        }
        await loadPmdDex();
        const moves = await getDefaultMoveset(offer.species, offer.level);
        await this.save.addToRoster(offer.species, offer.level, { id, moves, toStorage: true, origin: 'unfiled' });
        this.notices.show({
            text: this.t('story.board.recruit.joined', { species: offer.species }),
            dismissLabel: this.t('story.turn-in-summary.notice.dismiss'),
        });
        return 'joined';
    }

    /** The notice a full roster gets in place of the question. */
    private async tellRosterFull(offer: BoardRecruitOffer): Promise<void> {
        await this.dialogs.confirm(
            {
                title: this.t('story.dungeon.recruit.title', { name: offer.species }),
                body: this.t('story.board.recruit.roster-full', { species: offer.species, cap: BALANCE.rosterCap }),
                confirmLabel: this.t('story.turn-in-summary.notice.dismiss'),
                notice: true,
            },
            // A notice: OK, the frame's X and Escape all close it.
            { disableClose: false },
        );
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
