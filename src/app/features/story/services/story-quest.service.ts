import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BOARD } from '../../../shared/config/balance.config';
import { dungeonNameById } from '../../../shared/config/dungeon-registry';
import {
    STORY_QUESTS,
    storyQuestToMission,
} from '../config/story-quests';
import type { StoryQuestDef, StoryQuestLineKey } from '../config/story-quests';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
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
    private readonly grants = inject(ItemGrantService);

    async accept(quest: StoryQuestDef): Promise<StoryQuestAcceptance> {
        const mission = storyQuestToMission(quest);
        const accepted = await this.save.acceptMission(mission);
        // The rescue cap counts player rescues only, which a quest never is.
        const result = accepted === 'rescues-full' ? 'full' : accepted;
        if (result === 'accepted') {
            if (quest.handsOver) await this.handOver(quest.handsOver, mission.id);
            this.dialogs.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
                data: { lines: this.lines(quest.intro, await this.lineParams()) },
            });
        }
        return result;
    }

    /**
     * The item a quest gives the team on acceptance (`StoryQuestDef.handsOver`,
     * A3-4b's keepsakes), through the grant ledger: it goes to the bag, or
     * to storage, or the make-room panel asks. One grant per ACCEPTANCE (the
     * id carries the doc's acceptance time), so a keepsake dropped on a floor
     * comes back with the job abandoned and taken again, and a save that
     * still holds one is not handed a second, one in the bag of a parked
     * run included.
     */
    private async handOver(itemId: string, missionId: string): Promise<void> {
        const [missions, bag, storage, parked] = await Promise.all([
            this.save.getMissions(),
            this.save.getBag(),
            this.save.getStorage(),
            this.save.inParkedBag(itemId),
        ]);
        const held =
            parked ||
            bag.some(row => row.itemId === itemId && row.qty > 0) ||
            storage.some(row => row.itemId === itemId && row.qty + row.lockedQty > 0);
        if (held) return;
        const acceptedAt = missions.find(doc => doc.id === missionId)?.acceptedAt ?? '';
        await this.grants.grant({
            id: `${missionId}:hands-over:${acceptedAt}`,
            itemId,
            source: 'generic',
            interactive: true,
        });
    }

    /**
     * What a claimed story quest leaves in the save past its payout (doc 05
     * §3): its `setsBeat`, when it has one. Its `setsFlags` are written in
     * the payout's own commit with the money (`MissionTurnInService`,
     * doc 82 §6); this runs after that commit, and writes nothing else.
     * `markBeat` is idempotent, so a turn-in a reload replays records the
     * beat once.
     */
    async recordClaim(quest: StoryQuestDef): Promise<void> {
        // A beat no campaign owns, recorded the way `square.post-intro` is:
        // through `markBeat`, so its flat mirror flag and its unlock-ledger
        // row come with it, and a gate's beat kind can wait on the claim.
        if (quest.setsBeat) await this.storyState.markBeat(quest.setsBeat);
    }

    /**
     * Record the beat of every claimed quest that is missing it. The beat is
     * written after the claim's status flip, so a tab closed between the two
     * leaves a job no turn-in takes again and a beat its gates wait on
     * forever. The square calls this on entry (`ArrivalTurnInService`), which
     * also mends a save that lost its beat before this existed: a claimed
     * story quest's doc is never pruned (`claimed-history.ts`). A beat
     * already recorded is not written again. Once `alive` says the visit is
     * over, nothing more is written.
     */
    async recordMissedClaims(alive: () => boolean): Promise<void> {
        const missing: { missionId: string; beat: string }[] = [];
        for (const quest of STORY_QUESTS) {
            if (!quest.setsBeat || (await this.storyState.hasBeat(quest.setsBeat))) continue;
            missing.push({ missionId: storyQuestToMission(quest).id, beat: quest.setsBeat });
        }
        if (missing.length === 0) return;
        const claimed = new Set((await this.save.getMissions()).filter(doc => doc.status === 'claimed').map(doc => doc.id));
        for (const { missionId, beat } of missing) {
            if (claimed.has(missionId)) await this.storyState.markBeat(beat, alive);
        }
    }

    /** The notice wording must stay identical on the board and at the gate. */
    notice(result: StoryQuestAcceptance, quest: Pick<StoryQuestDef, 'titleKey' | 'mission'>): string {
        switch (result) {
            case 'accepted':
                return this.text('dungeon_select.info.story_quest_accepted', { title: this.text(quest.titleKey) });
            case 'expedition': {
                const { dungeonId } = quest.mission;
                return this.text('dungeon_select.info.story_quest_expedition', {
                    dungeon: dungeonNameById(key => this.text(key), dungeonId) ?? dungeonId,
                });
            }
            case 'full':
                return this.text('dungeon_select.info.story_quest_full', {
                    max: BOARD.maxAcceptedMissions,
                });
            case 'duplicate':
                return this.text('dungeon_select.info.story_quest_duplicate');
        }
    }

    /**
     * A quest's intro or outro, resolved for the story box (doc 05 §3).
     * `params` fills the names a line may use (`lineParams`).
     */
    lines(keys: readonly StoryQuestLineKey[], params?: Record<string, string>): string[] {
        return keys.map(key => this.text(key, params));
    }

    /**
     * What a quest's line may name: `{{player}}` and `{{partner}}` (the
     * cast, read without stamping anything) and the story-wide params,
     * `{{nib}}` among them (A3-4b's labels are in Nib's hand).
     */
    async lineParams(): Promise<Record<string, string>> {
        const [cast, story] = await Promise.all([this.storyState.peekCast(), this.storyState.storyParams()]);
        return {
            ...(cast ? { player: cast.current.hero.name, partner: cast.current.partner.name } : {}),
            ...story,
        };
    }

    private text(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }
}
