import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BOARD } from '../../../shared/config/balance.config';
import {
    storyQuestToMission,
} from '../config/story-quests';
import type { StoryQuestDef, StoryQuestLineKey } from '../config/story-quests';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from './story-state.service';
import { StoryTextDialogComponent } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../ui/dialog/story-text-dialog/story-text-dialog.component';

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
    private readonly storyState = inject(StoryStateService);

    async accept(quest: StoryQuestDef): Promise<StoryQuestAcceptance> {
        const result = await this.save.acceptMission(storyQuestToMission(quest));
        if (result === 'accepted') {
            this.dialogs.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                data: { lines: this.lines(quest.intro) },
            });
        }
        return result;
    }

    /**
     * What a claimed story quest leaves in the save (doc 05 §3): its
     * `setsFlags`, and its `setsBeat` when it has one. The caller has paid
     * the reward already; this writes nothing else.
     */
    async recordClaim(quest: StoryQuestDef): Promise<void> {
        // Read inside the lock: the RP award and the notice flags the board
        // writes on open are profile writes too, and a spread of a stale flag
        // map would undo them.
        await this.save.mutateProfile(current => {
            const storyFlags = { ...current.storyFlags };
            for (const flag of quest.setsFlags) storyFlags[flag] = true;
            return { patch: { storyFlags }, result: null };
        });
        // A beat no campaign owns, recorded the way `square.post-intro` is:
        // through `markBeat`, so its flat mirror flag and its unlock-ledger
        // row come with it, and a gate's beat kind can wait on the claim.
        if (quest.setsBeat) await this.storyState.markBeat(quest.setsBeat);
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
