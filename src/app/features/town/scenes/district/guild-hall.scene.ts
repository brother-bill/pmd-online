import { inject } from '@angular/core';
import type Phaser from 'phaser';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { TeamLogDialogComponent } from '../../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import { GuildRollDialogComponent } from '../../ui/dialog/guild-roll-dialog/guild-roll-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import {
    GUILD_DEX_NOS,
    guildInductionAnimations,
    playGuildInduction,
    type GuildInductionContext,
} from '../hub-world/guild-induction-cutscene';
import { readGuildTourHandOff, type GuildTourHandOff } from './guild-tour-handoff';
import {
    AMPHAROS_GREETINGS,
    GUILD_HALL_DESCRIPTOR,
    GUILD_HALL_STATIONS,
    GUILD_HALL_ZONE_ID,
    type GuildHallStationKey,
} from './guild-hall-stations';

/** How long the hall stays dark for the induction's cast before it fades in anyway. */
export const GUILD_HALL_STAGING_BOUND_MS = 3000;

/**
 * The Lampkeepers' Guild's hall (R83): the room the A1-4 induction is
 * played in, walkable, down the Guild Grounds' tree-hut door.
 *
 * Everything a map needs (the painting, the colliders, the camera, the
 * walker, the `[E]` prompt, the way out, presence and ghosts, the story host)
 * is `DistrictScene`'s. What is in this file is what the hall IS: the notice
 * board, which opens the Team Log the door used to, the board across from
 * it, which keeps the Guild Roll (doc 87 §6), and Ampharos at the foot of
 * the ladder with a word for whoever walks up.
 *
 * Its presence is a `zone` with its own `zoneId`, the region maps' shape
 * (see its `scene-registry.ts` row), so a ghost here is somebody in the hall
 * and nobody in a friend area or a region.
 *
 * Since R84 the A1-4 induction plays HERE: Ampharos's town tour from the
 * desk in the square (or the desk's Skip) hands the beat over in the
 * transition data (`guild-tour-handoff.ts`), and this map plays it on that
 * arrival with the cast on its own floor, then records the beat. A scene
 * that throws, or a visit that ends first, records nothing, and the desk
 * offers the tour again. A walk in through the door never plays it.
 */
export class GuildHallScene extends DistrictScene {
    private readonly battleSfx = inject(BattleSfxService);
    private readonly featureGates = inject(FeatureGateService);
    /** How many times Ampharos has greeted, and in which visit. */
    private greetings = { visit: -1, talks: 0 };
    /** The induction this arrival carries, taken by `onDistrictReady`. */
    private arrivalTour: GuildTourHandOff | null = null;

    constructor() {
        super(GUILD_HALL_DESCRIPTOR);
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return GUILD_HALL_STATIONS;
    }

    protected override async onDistrictCreate(): Promise<void> {
        await this.createStations();
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        this.arrivalTour = readGuildTourHandOff(data, 'hall');
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        const tour = this.arrivalTour;
        this.arrivalTour = null;
        if (!tour) return;
        // The induction's cast goes on its marks before the hall fades in,
        // so the room is seen already set. Bounded: a cast that is slow to
        // load must not hold the hall dark.
        let staged: () => void = () => undefined;
        const set = new Promise<void>(resolve => {
            staged = resolve;
        });
        void this.tellInduction(tour, staged);
        await Promise.race([set, this.inductionStagingBound()]);
    }

    private inductionStagingBound(): Promise<void> {
        return new Promise(resolve => this.time.delayedCall(GUILD_HALL_STAGING_BOUND_MS, resolve));
    }

    /**
     * Play the induction on this visit and record its beat: true once both
     * are done. False when it is no longer due (played elsewhere since the
     * tour set off), with no cast to tell it with, when the visit ended
     * first, or when it failed (reported). `staged` is called once the room
     * is set, or at once when there is nothing to stage.
     */
    protected async tellInduction(tour: GuildTourHandOff, staged: () => void = () => undefined): Promise<boolean> {
        const visit = this.debugLifecycleVisit;
        const alive = () => visit === this.debugLifecycleVisit && this.scene.isActive();
        try {
            const due = await this.storyDirector.dueBeat(tour.beat);
            if (!due || !alive()) return false;
            const script = await this.buildStoryScript();
            if (!script || !alive()) return false;
            const told = await this.playingBeat(tour.beat, () =>
                this.runStoryScene(
                    script,
                    [...GUILD_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    async () => {
                        await playGuildInduction(this.inductionContext(script, staged));
                        return true;
                    },
                    guildInductionAnimations(script),
                ),
            );
            if (told !== true) return false;
            // Played to its last line (`runStoryScene` resolves true only
            // then), so the beat is the save's whether or not the hall is
            // still up when the write lands. Tied to the visit, it was
            // dropped when the player walked straight back out (the exit is
            // a few steps from where the induction leaves them, and the
            // write is several IndexedDB round trips), and the desk offered
            // the tour again (#chat 2026-12-06). The director still drops it
            // on a save swap.
            await this.storyDirector.played(due);
            // The induction opens chat's Charter row, and chat has no station
            // to wait for the next entry: re-evaluate now so the widget is up.
            void this.featureGates.refresh().catch(() => undefined);
            return alive();
        } catch (error) {
            this.crashReports.reportRejection('guild-hall/induction')(error);
            return false;
        } finally {
            staged();
        }
    }

    /** What the induction needs from this map, inside `runStoryScene`. */
    private inductionContext(script: StoryScript, staged: () => void): GuildInductionContext {
        return {
            scene: this,
            stage: this.sceneStage!,
            director: this.sceneDirector!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            setPlayerVisible: visible => this.setPlayerVisible(visible),
            setKeeperVisible: visible => {
                const keeper = this.stationNpcs.get('ampharos');
                if (!keeper || !this.scene.isActive()) return;
                keeper.sprite.setVisible(visible);
                keeper.shadow.setVisible(visible);
            },
            standPlayer: (at, facing) => {
                const body = this.player?.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
                if (!body?.reset || !this.scene.isActive()) return;
                body.reset(at.x, at.y);
                this.player.face(facing);
            },
            playSfx: key => void this.battleSfx.play(key),
            restoreCamera: () => this.restoreCameraFollow(),
            staged,
        };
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
            // The right-hand board: the Guild Roll, where every player guild
            // is registered (doc 87 §6).
            case 'guildRoll':
                this.openGuildRoll();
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

    private openGuildRoll(): void {
        if (this.dialogBusy) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open(GuildRollDialogComponent);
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
