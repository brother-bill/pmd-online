import type { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { openNicknameDialog } from '../ui/dialog/nickname-dialog/nickname-dialog.component';
import { STORY_DIALOG_BACKDROP } from './story-dialog-backdrop';

export interface RecruitNicknameHost {
    readonly saveService: Pick<SaveService, 'getRosterEntry'>;
    readonly dialogService: DialogService;
    readonly trans: TranslationService;
}

/**
 * The second question to a Pokémon that joined in a dungeon (owner,
 * 2026-12-29, doc 03 §3): give it a nickname? Yes opens the Team desk's own
 * nickname dialog; No, and Cancel or Escape there, keep the species name.
 *
 * It stands on the roster under `id` before this is asked, so no answer, and
 * no page that closes on either dialog, can lose it. Both dialogs hold the
 * confirm input back (`ConfirmGrace`): the press that answered one question
 * never answers the next. Resolves the nickname it has now, or null for none.
 */
export async function askRecruitNickname(host: RecruitNicknameHost, id: string): Promise<string | null> {
    const entry = await host.saveService.getRosterEntry(id);
    if (!entry) return null;
    const text = (key: string): string => {
        const value: unknown = host.trans.instant(key, { name: entry.species });
        return typeof value === 'string' ? value : key;
    };
    const wanted = await host.dialogService.confirm(
        {
            title: text('story.dungeon.recruit.nickname.title'),
            // Where it went, in the log's own words
            body: text(entry.partySlot > 0 ? 'dungeon.log.recruit.joined' : 'dungeon.log.recruit.stored'),
            confirmLabel: text('story.dungeon.recruit.nickname.yes'),
            cancelLabel: text('story.dungeon.recruit.nickname.no'),
            // Several recruits in a row go by with one press each (owner, 2026-12-29)
            defaultTo: 'cancel',
        },
        STORY_DIALOG_BACKDROP,
    );
    if (!wanted) return null;
    const dialog = openNicknameDialog(
        host.dialogService,
        { rosterId: id, species: entry.species, current: entry.nickname },
        { asked: true },
    );
    return (await firstValueFrom(dialog.closed))?.nickname ?? null;
}
