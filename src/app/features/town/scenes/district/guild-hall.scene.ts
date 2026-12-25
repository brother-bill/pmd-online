import { inject } from '@angular/core';
import type Phaser from 'phaser';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictInteractableBody } from './district.scene';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { isCornerGuildmateHere } from '../../lib/guild-corner/guild-corner';
import { GuildCornerService } from '../../services/guild-roll/guild-corner.service';
import { guildmateCardTargetOf } from '../../services/player-card/player-card-target';
import { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { GUILD_BANNER_POI, GUILD_BOOK_POI, GuildCornerLayer } from './guild-corner-layer';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { TeamLogDialogComponent } from '../../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import type { GuildRollDialogData } from '../../../../core/dialogs/guild-roll.dialog';
import { GuildRollDialogComponent } from '../../ui/dialog/guild-roll-dialog/guild-roll-dialog.component';
import { GuildBookDialogComponent } from '../../ui/dialog/guild-book-dialog/guild-book-dialog.component';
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
import { readGuildHallStoryHandOff, type GuildHallStoryHandOff } from './guild-hall-story';
import { GUILD_HALL_NAMES_DEX_NOS, guildHallNamesAnimations, playNamesInHall, type GuildHallNamesContext } from './guild-hall-names-cutscene';
import { standAtData } from '../region/region-story-handoff';
import { SentryDutyDialogComponent } from '../../ui/dialog/sentry-duty-dialog/sentry-duty-dialog.component';
import {
    GUILD_HALL_DESCRIPTOR,
    GUILD_HALL_STATIONS,
    GUILD_HALL_ZONE_ID,
    SENTRET_GREETINGS,
    type GuildHallStationKey,
} from './guild-hall-stations';

/** How long the hall stays dark for a scene's cast (the induction's, A4-7a's) before it fades in anyway. */
export const GUILD_HALL_STAGING_BOUND_MS = 3000;

/**
 * The Lampkeepers' Guild's hall (R83): the room the A1-4 induction is
 * played in, walkable, down the guild's stairs in the square (doc 87 §3).
 *
 * Everything a map needs (the painting, the colliders, the camera, the
 * walker, the `[E]` prompt, the way out, presence and ghosts, the story host)
 * is `DistrictScene`'s. What is in this file is what the hall IS: the notice
 * board, which opens the Team Log the door used to, the board across from
 * it, which keeps the Guild Roll (doc 87 §6), and Sentret, the induction's
 * clerk, on the floor in front of the left board: a word for whoever walks
 * up, then Sentry Duty (doc 87 §5). Ampharos keeps his desk in the square
 * and is in the hall only in scenes. The right side of the room is the
 * player's own Guild's corner (doc 102 §4 idea 1, `guild-corner-layer.ts`):
 * its banner, its book, and today's guildmates' Pokémon. Each player sees their own.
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
 *
 * A4-7a (Nib's name, doc 71 §15 item 20) is told here too: the square hands
 * it over with where the player stood (`guild-hall-story.ts`), this map
 * plays it on that arrival (`guild-hall-names-cutscene.ts`), records the
 * beat, and sends the player back to that spot in the square.
 */
export class GuildHallScene extends DistrictScene {
    private readonly battleSfx = inject(BattleSfxService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly guildCorner = inject(GuildCornerService);
    private readonly emblemSheet = inject(GuildEmblemSheetService);
    private readonly cornerClock = inject(GAME_CLOCK);
    /** This visit's Guild corner. */
    private corner?: GuildCornerLayer<DistrictInteractableBody>;
    /** How many times Sentret has greeted, and in which visit. */
    private greetings = { visit: -1, talks: 0 };
    /** The induction this arrival carries, taken by `onDistrictReady`. */
    private arrivalTour: GuildTourHandOff | null = null;
    /** The story the square handed this arrival, taken by `onDistrictReady`. */
    private arrivalStory: GuildHallStoryHandOff | null = null;

    constructor() {
        super(GUILD_HALL_DESCRIPTOR);
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return GUILD_HALL_STATIONS;
    }

    protected override async onDistrictCreate(): Promise<void> {
        await this.createStations();
        this.mountGuildCorner();
    }

    /**
     * The player's Guild's corner, for this visit. Nothing waits for it: the
     * Guild is read again on every arrival, and the corner stands up as the
     * answers land (at once, for one read earlier). The day is the arrival's,
     * so nobody is swapped out while the player looks at them.
     */
    private mountGuildCorner(): void {
        const visit = this.debugLifecycleVisit;
        const alive = () => visit === this.debugLifecycleVisit && this.scene.isActive();
        const day = this.cornerClock.gameDay();
        const corner = new GuildCornerLayer<DistrictInteractableBody>(this, this.emblemSheet, {
            stand: (at, species, facing) =>
                this.standBody(at, { spriteId: getPMDSpriteInfo(species).spriteId, species, facing }, alive),
            remove: body => this.removeBody(body),
            addInteractable: (def, body) => this.addInteractable(def, body),
            removeInteractable: key => this.interactables.remove(key),
        });
        this.corner = corner;
        this.onFrame('update', () => {
            const party = this.peersHere().filter(peer => this.session.isPartyPeer(peer.peerId));
            corner.sync(this.guildCorner.view(day), player => isCornerGuildmateHere(player, party));
        });
        void this.guildCorner.load();
    }

    /** A guildmate's stand-in opens their player card, the banner the Guild's own, and the book its page of this week. */
    protected override openInteractableCard(key: string): boolean {
        if (key === GUILD_BANNER_POI) {
            this.openGuildRoll({ guildId: this.guildCorner.view(this.cornerClock.gameDay())?.guild.id });
            return true;
        }
        if (key === GUILD_BOOK_POI) {
            this.openGuildBook();
            return true;
        }
        const player = this.corner?.guildmateAt(key);
        return !!player && this.openBodyCard(key, guildmateCardTargetOf(player));
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        this.arrivalTour = readGuildTourHandOff(data, 'hall');
        this.arrivalStory = readGuildHallStoryHandOff(data);
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        const tour = this.arrivalTour;
        const story = this.arrivalStory;
        this.arrivalTour = null;
        this.arrivalStory = null;
        if (!tour && !story) return;
        // The scene's cast goes on its marks before the hall fades in, so
        // the room is seen already set. Bounded: a cast that is slow to load
        // must not hold the hall dark.
        let staged: () => void = () => undefined;
        const set = new Promise<void>(resolve => {
            staged = resolve;
        });
        if (tour) void this.tellInduction(tour, staged);
        else if (story) void this.tellHallStory(story, staged);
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

    /**
     * Play a story the square handed over and record its beat: true once
     * both are done. False when it is no longer due (recorded since the
     * hand-off), with no cast to tell it with, when the visit ended first, or
     * when it failed (reported). Once it has been told to its end, the
     * player goes back to where they stood in the square (even if the record
     * failed: the scene is over, and the square hands it off again).
     * `staged` is called once the room is set, or at once when there is
     * nothing to stage.
     */
    protected async tellHallStory(handOff: GuildHallStoryHandOff, staged: () => void = () => undefined): Promise<boolean> {
        const { story } = handOff;
        const visit = this.debugLifecycleVisit;
        const alive = () => visit === this.debugLifecycleVisit && this.scene.isActive();
        let told = false;
        try {
            const due = await this.storyDirector.dueBeat(story.beat);
            if (!due || !alive()) return false;
            const script = await this.buildStoryScript();
            if (!script || !alive()) return false;
            told = (await this.playingBeat(story.beat, () =>
                this.runStoryScene(
                    script,
                    [...GUILD_HALL_NAMES_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    async () => {
                        await playNamesInHall(this.namesContext(script, staged), { hadNickname: story.hadNickname });
                        return true;
                    },
                    guildHallNamesAnimations(script),
                ),
            )) === true;
            if (!told) return false;
            // The hall is black under the scene's closing fade: nobody walks
            // in it while the beat is written and the square loads.
            if (handOff.back && this.player) this.player.inputLocked = true;
            // Told to its last line: the beat is the save's, as the
            // induction's is (not tied to the visit; the director still drops
            // it on a save swap). Awaited before the way back, so the square
            // the player lands in no longer owes it.
            await this.storyDirector.played(due);
            return alive();
        } catch (error) {
            this.crashReports.reportRejection('guild-hall/story')(error);
            return false;
        } finally {
            staged();
            if (told && alive()) this.afterHallStory(handOff);
        }
    }

    /**
     * After a scene told to its end: back to the square under its closing
     * fade, where the player stood. Handed no way back (the square had no
     * walker to read), the hall fades back up and is the player's.
     */
    private afterHallStory({ back }: GuildHallStoryHandOff): void {
        if (back) {
            void this.transitionTo(back.scene, standAtData(back)).catch(this.crashReports.reportRejection('guild-hall/story-back'));
            return;
        }
        this.cameras.main.fadeIn(600, 0, 0, 0);
    }

    /** What A4-7a needs from this map: the induction's hooks, and the player's motion setting. */
    private namesContext(script: StoryScript, staged: () => void): GuildHallNamesContext {
        return { ...this.inductionContext(script, staged), reducedMotion: () => this.effectiveReducedMotion() };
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
            setClerkVisible: visible => {
                const clerk = this.stationNpcs.get('clerk');
                if (!clerk || !this.scene.isActive()) return;
                clerk.sprite.setVisible(visible);
                clerk.shadow.setVisible(visible);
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

    /** The Tab menu's Travel page leaves from here (`town-travel.ts`). */
    protected override townTravelEnabled(): boolean {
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
            case 'clerk':
                await this.greetAndOfferDuty();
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

    private openGuildRoll(data: GuildRollDialogData = {}): void {
        if (this.dialogBusy) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open(GuildRollDialogComponent, { data });
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    private openGuildBook(): void {
        if (this.dialogBusy) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open(GuildBookDialogComponent);
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /**
     * Sentret's word (the next of `SENTRET_GREETINGS` this visit, with its
     * face), then the gate: Sentry Duty, which offers the watch itself and
     * says whether today's still pays.
     */
    private async greetAndOfferDuty(): Promise<void> {
        const station = GUILD_HALL_STATIONS.find(row => row.key === 'clerk');
        if (!station?.npcId || !station.npcName) return;
        if (this.dialogBusy || this.cutsceneActive) return;
        const visit = this.debugLifecycleVisit;
        if (this.greetings.visit !== visit) this.greetings = { visit, talks: 0 };
        const lineKey = SENTRET_GREETINGS[cycleLineIndex(this.greetings.talks++, SENTRET_GREETINGS.length)];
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
            if (this.debugLifecycleVisit !== visit || !this.scene.isActive()) return;
            const ref = this.dialogService.open(SentryDutyDialogComponent);
            await firstValueFrom(ref.closed);
        } finally {
            if (this.debugLifecycleVisit === visit) this.dialogBusy = false;
        }
    }
}
