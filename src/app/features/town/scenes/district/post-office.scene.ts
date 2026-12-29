import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { POST_INTRO_CAST, POST_INTRO_DEX_NOS, playPostIntro } from './post-intro-cutscene';
import {
    PELIPPER_DEX_NO,
    POST_OFFICE_CLOSED_LINE,
    POST_OFFICE_DESCRIPTOR,
    POST_OFFICE_FACINGS,
    POST_OFFICE_OPENING_TAB,
    POST_OFFICE_SPEAKER_KEYS,
    POST_OFFICE_STATIONS,
    POST_OFFICE_TURNS,
    POST_OFFICE_ZONE_ID,
    type PostOfficeLine,
    type PostOfficeStationKey,
} from './post-office-stations';

/** The story beat the postmaster's introduction records (`TOWN_FEATURES`' `post` row). */
export const POST_INTRO_BEAT = 'square.post-intro';

/**
 * The Pelipper Post Office (doc 87 §2): the room behind the Guild Grounds'
 * Pelipper door, where the Trade Post moved from the Landing.
 *
 * Everything a map needs (the painting, the colliders, the camera, the
 * walker, the `[E]` prompt, the way out, presence and ghosts, the story host)
 * is `DistrictScene`'s. What is in this file is what the room IS: two
 * Pelipper behind one counter, facing each other across it. Walking up to
 * either one:
 *
 * - while the `post` gate is shut (the Charter and Gold rank, or Buried Relic
 *   cleared), he answers with the gate's own "not yet" line and nothing
 *   opens. The door itself is always open;
 * - the first time it is open, the postmaster's introduction plays
 *   (`post-intro-cutscene.ts`, the beat `square.post-intro`), then the Post;
 * - every time after, the bird's next turn this visit (one line, or a
 *   two-line exchange with the other bird, `POST_OFFICE_TURNS`), then the
 *   Post, opened on his own counter: the Market for the postmaster, the
 *   Vault for the sorter (doc 87 §2.1).
 *
 * Its presence is a `zone` with its own `zoneId`, the guild hall's shape (see
 * its `scene-registry.ts` row), so a ghost here is somebody in the post
 * office.
 */
export class PostOfficeScene extends DistrictScene {
    private readonly battleSfx = inject(BattleSfxService);
    private readonly featureGates = inject(FeatureGateService);
    /** How many times each bird has been spoken to, and in which visit. */
    private turns = { visit: -1, talks: { postmaster: 0, sorter: 0 } as Record<PostOfficeStationKey, number> };

    constructor() {
        super(POST_OFFICE_DESCRIPTOR);
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return POST_OFFICE_STATIONS;
    }

    protected override async onDistrictCreate(): Promise<void> {
        await this.createStations();
        // The two face each other across the counter (doc 87 §2.3), not the room.
        for (const station of POST_OFFICE_STATIONS) {
            this.stationNpcs.get(station.key)?.driver?.setIdle(POST_OFFICE_FACINGS[station.key]);
        }
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
    }

    /** A peer's ghost here opens their card, as in the guild hall. */
    protected override peerCardsEnabled(): boolean {
        return true;
    }

    /** The Tab menu's Travel page leaves from here (`town-travel.ts`). */
    protected override townTravelEnabled(): boolean {
        return true;
    }

    protected override presenceExtras(): Record<string, string | number> {
        return { zoneId: POST_OFFICE_ZONE_ID };
    }

    protected override peersHere(): PeerPresence[] {
        return super.peersHere().filter(peer => peer.zoneId === POST_OFFICE_ZONE_ID);
    }

    protected override async openStation(key: string): Promise<void> {
        if (key !== 'postmaster' && key !== 'sorter') return;
        await this.openCounter(key);
    }

    /** Each bird's name in a story box: "Pelipper the postmaster", "Pelipper the sorter". */
    private speakerNames(): Record<PostOfficeStationKey, string> {
        const name = this.storyState.speciesName(POST_INTRO_CAST.pelipper.species);
        return {
            postmaster: this.storyText(POST_OFFICE_SPEAKER_KEYS.postmaster, { name }),
            sorter: this.storyText(POST_OFFICE_SPEAKER_KEYS.sorter, { name }),
        };
    }

    /** A bird's line, with his own name over it. */
    private birdLine(line: PostOfficeLine, names: Record<PostOfficeStationKey, string>): StoryLine {
        return {
            text: this.storyText(line.key),
            speaker: { dexNo: PELIPPER_DEX_NO, name: names[line.by], emotion: 'Normal' },
        };
    }

    /**
     * A walk-up to either window. The Post's five counters are a lazy chunk
     * (~135 KB the title screen never needs, scripts/boot-js.mjs): the fetch
     * starts at the walk-up and runs while the bird speaks, and a failed one
     * is thrown from the await below, never left unhandled here.
     */
    private async openCounter(bird: PostOfficeStationKey): Promise<void> {
        if (this.dialogBusy || this.cutsceneActive) return;
        const visit = this.debugLifecycleVisit;
        const alive = () => visit === this.debugLifecycleVisit && this.scene.isActive();
        this.dialogBusy = true;
        let open = false;
        try {
            const names = this.speakerNames();
            if (!(await this.featureGates.isRemembered('post'))) {
                if (alive()) await this.sayStory([this.birdLine({ by: bird, key: POST_OFFICE_CLOSED_LINE }, names)]);
                return;
            }
            const counter = import('../../ui/dialog/trade-post-dialog/trade-post-dialog.component');
            void counter.catch(() => undefined);
            if (!(await this.storyState.hasBeat(POST_INTRO_BEAT))) {
                if (await this.playPostIntro(names)) await this.storyState.markBeat(POST_INTRO_BEAT);
            } else if (alive()) {
                await this.sayStory(this.nextTurn(bird, visit).map(line => this.birdLine(line, names)));
            }
            if (!alive()) return;
            const { TradePostDialogComponent, TRADE_POST_AUTO_FOCUS } = await counter;
            if (!alive()) return;
            open = true;
            const ref = this.dialogService.open(TradePostDialogComponent, {
                data: { tab: POST_OFFICE_OPENING_TAB[bird] },
                autoFocus: TRADE_POST_AUTO_FOCUS,
            });
            void firstValueFrom(ref.closed).then(() => {
                if (this.debugLifecycleVisit === visit) this.dialogBusy = false;
            });
        } finally {
            if (!open && this.debugLifecycleVisit === visit) this.dialogBusy = false;
        }
    }

    /** This bird's next turn this visit: one line, or an exchange with the other. */
    private nextTurn(bird: PostOfficeStationKey, visit: number): readonly PostOfficeLine[] {
        if (this.turns.visit !== visit) this.turns = { visit, talks: { postmaster: 0, sorter: 0 } };
        const turns = POST_OFFICE_TURNS[bird];
        return turns[cycleLineIndex(this.turns.talks[bird]++, turns.length)] ?? [];
    }

    /**
     * `square.post-intro`'s scene. True once it was told to its last line;
     * false when there is no cast to tell it with, the visit ended first, or
     * it failed: a failure is reported and never shuts the counter, and an
     * untold scene is due again on the next walk-up.
     */
    private async playPostIntro(names: Record<PostOfficeStationKey, string>): Promise<boolean> {
        try {
            const script = (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
            if (!script || !this.scene.isActive()) return false;
            const played = await this.playingBeat(POST_INTRO_BEAT, () =>
                this.runStoryScene(script, [...POST_INTRO_DEX_NOS], () =>
                    playPostIntro({
                        director: this.sceneDirector!,
                        script,
                        names,
                        say: lines => this.sayStory(lines),
                        counter: this.stationAt('postmaster'),
                        keeper: this.stationNpcs.get('postmaster')?.sprite ?? null,
                        playerSprite: this.player.sprite,
                        reducedMotion: () => this.effectiveReducedMotion(),
                        playSfx: key => void this.battleSfx.play(key),
                        restoreCamera: () => this.restoreCameraFollow(),
                    }),
                ),
            );
            return played === true;
        } catch (error) {
            this.crashReports.reportRejection('post-office/post-intro')(error);
            return false;
        }
    }
}
