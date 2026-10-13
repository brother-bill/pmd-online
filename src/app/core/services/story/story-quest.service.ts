import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BOARD } from '../../../shared/config/balance.config';
import {
    storyQuestToMission,
} from '../../../shared/config/story-quests';
import type { StoryQuestDef, StoryQuestLineKey } from '../../../shared/config/story-quests';
import { DialogService } from '../dialog/dialog.service';
import { SaveService } from '../save/save.service';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';

/** The outcomes shared by every surface that can take a story quest. */
export type StoryQuestAcceptance = 'accepted' | 'full' | 'duplicate' | 'expedition';

/**
 * The story-quest side of mission acceptance (doc 05 §3).
 *
 * The bulletin board and dungeon gate are two doors onto the same board. This
 * service keeps their important shared behavior together: both write the
 * canonical mission id, both dedupe through SaveService, and both show the
 * same intro only when this call actually accepted the quest.
 */
@Injectable({ providedIn: 'root' })
export class StoryQuestService {
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    async accept(quest: StoryQuestDef): Promise<StoryQuestAcceptance> {
        const result = await this.save.acceptMission(storyQuestToMission(quest));
        if (result === 'accepted') {
            this.dialogs.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                data: { lines: this.lines(quest.intro) },
            });
        }
        return result;
    }

    /** The notice wording must stay identical on the board and at the gate. */
    notice(result: StoryQuestAcceptance, title?: string): string {
        switch (result) {
            case 'accepted':
                return this.text('dungeon_select.info.story_quest_accepted', { title: title ?? '' });
            case 'expedition':
                return this.text('dungeon_select.info.story_quest_expedition');
            case 'full':
                return this.text('dungeon_select.info.story_quest_full', {
                    max: BOARD.maxAcceptedMissions,
                });
            case 'duplicate':
                return this.text('dungeon_select.info.story_quest_duplicate');
        }
    }

    /** A quest's intro or outro, resolved for the story box (doc 05 §3). */
    lines(keys: readonly StoryQuestLineKey[]): string[] {
        return keys.map(key => this.text(key));
    }

    private text(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }
}
