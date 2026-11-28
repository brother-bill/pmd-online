import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { TeamLogDialogComponent } from '../../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import {
    AMPHAROS_GREETINGS,
    GUILD_HALL_DESCRIPTOR,
    GUILD_HALL_STATIONS,
    GUILD_HALL_ZONE_ID,
    type GuildHallStationKey,
} from './guild-hall-stations';

/**
 * The Lampkeepers' Guild's hall (R83): the room the A1-4 induction is
 * played in, walkable, down the Guild Grounds' tree-hut door.
 *
 * Everything a map needs (the painting, the colliders, the camera, the
 * walker, the `[E]` prompt, the way out, presence and ghosts, the story host)
 * is `DistrictScene`'s. What is in this file is what the hall IS: the notice
 * board, which opens the Team Log the door used to, and Ampharos at the foot
 * of the ladder with a word for whoever walks up.
 *
 * Its presence is a `zone` with its own `zoneId`, the region maps' shape
 * (see its `scene-registry.ts` row), so a ghost here is somebody in the hall
 * and nobody in a friend area or a region.
 */
export class GuildHallScene extends DistrictScene {
    /** How many times Ampharos has greeted, and in which visit. */
    private greetings = { visit: -1, talks: 0 };

    constructor() {
        super(GUILD_HALL_DESCRIPTOR);
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return GUILD_HALL_STATIONS;
    }

    protected override async onDistrictCreate(): Promise<void> {
        await this.createStations();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
    }

    /** A peer's ghost here opens their card, as on the Guild Grounds. */
    protected override peerCardsEnabled(): boolean {
        return true;
    }

    protected override presenceExtras(): Record<string, string | number> {
        return { zoneId: GUILD_HALL_ZONE_ID };
    }

    protected override peersHere(): PeerPresence[] {
        return super.peersHere().filter(peer => peer.zoneId === GUILD_HALL_ZONE_ID);
    }

    protected override async openStation(key: string): Promise<void> {
        switch (key as GuildHallStationKey) {
            // The board the owner asked for: the guild's book, the Team Log
            // (the Charter page and the town's transcript, doc 19, doc 20 §5).
            case 'noticeboard':
                this.openTeamLog();
                return;
            case 'ampharos':
                await this.greet();
                return;
        }
    }

    private openTeamLog(): void {
        if (this.dialogBusy) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open(TeamLogDialogComponent);
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /** One greeting, with his face: the next of `AMPHAROS_GREETINGS` this visit. */
    private async greet(): Promise<void> {
        const station = GUILD_HALL_STATIONS.find(row => row.key === 'ampharos');
        if (!station?.npcId || !station.npcName) return;
        if (this.dialogBusy || this.cutsceneActive) return;
        const visit = this.debugLifecycleVisit;
        if (this.greetings.visit !== visit) this.greetings = { visit, talks: 0 };
        const lineKey = AMPHAROS_GREETINGS[cycleLineIndex(this.greetings.talks++, AMPHAROS_GREETINGS.length)];
        if (!lineKey) return;
        this.dialogBusy = true;
        try {
            await this.sayStory([
                {
                    text: this.storyText(lineKey),
                    speaker: {
                        dexNo: Number(station.npcId),
                        name: this.storyState.speciesName(station.npcName),
                        emotion: 'Happy',
                    },
                },
            ]);
        } finally {
            if (this.debugLifecycleVisit === visit) this.dialogBusy = false;
        }
    }
}
