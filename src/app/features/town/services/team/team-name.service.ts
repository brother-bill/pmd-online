import { Injectable, Injector, inject } from '@angular/core';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { HomeService } from '../../../home/services/home.service';
import {
    TEAM_NAMED_FLAG,
    checkTeamName,
    needsTeamNamePrompt,
} from '../../../../shared/lib/team/team-name';
import type { TeamNameCheck } from '../../../../shared/lib/team/team-name';

/**
 * Naming the rescue team (`PmdProfile.teamName`) — the one writer of that
 * field, used by the Tab menu's Team name row and by the square's one-time
 * prompt (`TeamNameDialogComponent`).
 *
 * The write is a profile field like any other, so it leaves this device the
 * way the rest of the profile does: the save blob at the next sync
 * checkpoint, which is where api-time reads it for the market, the audit and
 * the player card. Four places show the name outside the profile:
 * - party and world presence, and chat's own log lines, follow
 *   `SaveService.profileChanges` — so they move on this write, and equally on
 *   a cloud save imported after boot, which no rename call could reach (the
 *   "Rescue Team" in chat after a rename, owner 2026-10-20);
 * - the published home snapshot is told here (`HomeService.markDirty` — the
 *   throttled re-publish the home editor's Done uses; signed out or private,
 *   it is a quiet no-op);
 * - the Tab menu re-reads the profile every time it opens, so it needs
 *   nothing.
 *
 * NOT updated, by design: an SOS already on the rescue board carries the
 * name it was posted with (api-time stores it on the job), and a peer who
 * muted this team in Team Talk muted the old name's hash.
 *
 * The home is resolved lazily: it constructs a world of its own, and a spec
 * of this service — or a build whose save fails to open — should not have to.
 */
@Injectable({ providedIn: 'root' })
export class TeamNameService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly injector = inject(Injector);

    /** The team's name as saved. */
    async current(): Promise<string> {
        return (await this.save.getProfile()).teamName;
    }

    /** Does this save still owe the one-time naming prompt? (`needsTeamNamePrompt`) */
    async needsPrompt(): Promise<boolean> {
        return needsTeamNamePrompt(await this.save.getProfile());
    }

    /**
     * Name the team. Refuses — and writes nothing — exactly when
     * `checkTeamName` does; otherwise saves the cleaned name, marks the
     * one-time prompt answered, and re-publishes the home snapshot.
     */
    async rename(raw: string): Promise<TeamNameCheck> {
        const check = checkTeamName(raw);
        if (!check.ok) return check;
        // One write for the name and the flag: a rename from the Tab menu
        // answers the prompt too, so a save that names itself before ever
        // reaching the square is not asked again there.
        await this.save.mutateProfile(current => ({
            patch: {
                teamName: check.name,
                storyFlags: { ...current.storyFlags, [TEAM_NAMED_FLAG]: true },
            },
            result: null,
        }));
        this.sync.markDirty();
        this.injector.get(HomeService).markDirty();
        return check;
    }

    /**
     * The one-time prompt was seen and the default kept. The name does not
     * change, so nothing needs telling — the flag is the whole write.
     */
    async keepDefault(): Promise<void> {
        await this.save.setStoryFlag(TEAM_NAMED_FLAG);
    }
}
