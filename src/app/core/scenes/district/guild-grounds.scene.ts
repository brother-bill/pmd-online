import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictPromptTarget } from './district.scene';
import type { DistrictMapData, MapPoint } from './district-map';
import type { ChatterHost } from './district-chatter';
import { castWithinEarshot } from './district-chatter';
import type { DistrictPropSet } from './district-props';
import {
    ambientNpcPlacements,
    facingFor,
    mountMapDecorations,
    objectSheetFor,
} from './district-props';
import { DISTRICT_DEPTHS } from './district-plumbing';
import type { DistrictStationDef, NorthStationKey } from './guild-grounds-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { TableProp } from '../hub-world/table-prop';
import { Scenes } from '../../../shared/enums/scenes';
// The concrete scenes this map hands off to, imported directly rather than
// through `scenes/index` — the barrel exports this file too, and a cycle
// through it resolves to `undefined` at construction time.
import { DungeonScene } from '../dungeon/dungeon.scene';
import { PersonalityQuizScene } from '../personality-quiz/personality-quiz.scene';
import { ChatService } from '../../services/chat/chat.service';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { DatabaseService } from '../../services/database/database.service';
import type { PmdRunState } from '../../services/database/database.service';
import { TownRecordsService } from '../../services/town-records/town-records.service';
import { RaidScheduleService } from '../../services/raid/raid-schedule.service';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { HUB_NPC_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { runDisplayName } from '../../../shared/config/run-display-name';
import { stillFrameName } from '../../../shared/lib/dungeon/sheets/animated-prop';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { TeamManagementDialogComponent } from '../../../shared/components/dialog/team-management-dialog/team-management-dialog.component';
import { KecleonShopDialogComponent } from '../../../shared/components/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { TableDialogComponent } from '../../../shared/components/dialog/table-dialog/table-dialog.component';
import { RpsDialogComponent } from '../../../shared/components/dialog/rps-dialog/rps-dialog.component';
import type { RpsDialogData } from '../../../shared/components/dialog/rps-dialog/rps-dialog.component';
import type { RpsMatchResult } from '../../../shared/lib/minigames/rock-paper-scissors';
import { DojoDialogComponent } from '../../../shared/components/dialog/dojo-dialog/dojo-dialog.component';
import type { DojoBoutChoice } from '../../../shared/components/dialog/dojo-dialog/dojo-dialog.component';
import { LevelSyncDialogComponent } from '../../../shared/components/dialog/level-sync-dialog/level-sync-dialog.component';
import type {
    LevelSyncBriefRow,
    LevelSyncData,
} from '../../../shared/components/dialog/level-sync-dialog/level-sync-dialog.component';
import { dojoDoorsOpen, getDojoBout, getDojoRuleset } from '../../../shared/config/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo.config';
import { previewLevelSync } from '../../../shared/lib/dungeon/dojo/level-sync';
import {
    YARD_OPENING_BEAT,
    YARD_OPENING_DEX_NOS,
    playYardOpening,
    yardOpeningAnimations,
} from '../hub-world/yard-opening-cutscene';
import type { HubCastId } from '../../../shared/config/hub-chatter';
import type { StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';

/** Forgotten-place label colour — the square's own (doc 19). */
const FORGOTTEN_LABEL_COLOR = '#8892a8';

/** Station NPCs draw above the map's own set dressing, below the labels. */
const STATION_NPC_DEPTH = 40;
const STATION_LABEL_DEPTH = 50;

/** A station's live sprites, for cutscene reactions and chatter anchors. */
interface StationNpc {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
}

/**
 * The Guild Grounds — the town's north district (doc 32 §2–§4, H2).
 *
 * Doc 32 §1 measured the square: 24 stations on 59×44 tiles, with the four
 * Kecleon brothers 17px apart and Munchlax and Pelipper sharing a tile. §3
 * moved the training-and-guild-business half up here, onto a painting that
 * already has the places to put them — a plaza for the dojo, a fenced lawn
 * for the yard, a market stall for the mega stones, and a guild tree-hut
 * whose door is the register.
 *
 * Everything that makes an outdoor map work — the painting, the colliders,
 * the camera, the walker, the `[E]` prompt, the exits, presence and ghosts,
 * the story-scene host and the chatter layer — is `DistrictScene`'s. What is
 * in this file is what the Guild Grounds IS: nine stations, 29 neighbours,
 * 48 flower beds, and the way home.
 */
export class GuildGroundsScene extends DistrictScene {
    private readonly chat = inject(ChatService);
    private readonly run = inject(DungeonRunService);
    private readonly db = inject(DatabaseService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly raidSchedule = inject(RaidScheduleService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly sheetLoader = inject(SheetLoaderService);

    /** Station positions this visit — the map's anchors over the defaults. */
    private readonly stationPoints = new Map<NorthStationKey, MapPoint>();
    /** Station keepers by key — cutscene reactions and chatter hang off these. */
    private readonly stationNpcs = new Map<string, StationNpc>();
    private readonly stationLabels = new Map<NorthStationKey, Phaser.GameObjects.Text>();
    private stationProps: { destroy(): void }[] = [];
    /** Placeholder table props, destroyed once the real stump art lands. */
    private readonly tableStandIns = new Map<NorthStationKey, TableProp>();
    private decorations?: DistrictPropSet;
    private ambientNpcs: { destroy(): void }[] = [];

    /** Resolved on create: false while the dojo's doors are still shut. */
    private dojoUnlocked = false;
    /** A dungeon-select-style dialog owns the scene (the dojo's mat list). */
    private selectOpen = false;

    constructor() {
        super(NORTH_DESCRIPTOR);
    }

    protected override onDistrictPreload(): void {
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the
        // map's own flower beds and stump furniture come from `objects/`.
        this.sheetLoader.preloadManifests(this);
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this);
        this.stationPoints.clear();
        this.stationNpcs.clear();
        this.stationLabels.clear();
        this.stationProps = [];
        this.tableStandIns.clear();
        this.decorations = undefined;
        this.ambientNpcs = [];
        this.selectOpen = false;
    }

    /**
     * Anchor every station to the map's "Stations" layer. The painted
     * districts ship their interactables ON the map (unlike the square,
     * which has no such layer), so a point that is missing is a converter
     * regression, not a design choice — say so rather than drift silently.
     */
    protected override onMapRead(map: DistrictMapData): void {
        for (const station of NORTH_STATIONS) {
            const anchor = map.anchors.get(station.anchor);
            if (!anchor) {
                console.warn(
                    `[GuildGrounds] north.json has no '${station.anchor}' point — ` +
                        `station '${station.key}' falls back to (${station.x},${station.y})`,
                );
            }
            this.stationPoints.set(station.key, anchor ?? { x: station.x, y: station.y });
        }
    }

    /**
     * The chat field owns 'e'/space while it has focus — typing must never
     * open a station (doc 23 §4), the same gate the square keeps.
     */
    protected override isUiCaptured(): boolean {
        return super.isUiCaptured() || this.chat.inputCaptured() || this.selectOpen;
    }

    protected override async onDistrictCreate(): Promise<void> {
        // The dojo keeps its own Gate (doc 19 §3.1 row 5), re-read per visit:
        // a player can finish Act 1 and walk straight up the road.
        this.dojoUnlocked = await this.isDojoUnlocked();
        if (!this.scene.isActive()) return;
        await this.createStations();
    }

    protected override async onDistrictReady(): Promise<void> {
        // The column of light the south road out plays (doc 30 §3.3, A5).
        this.installColumnChannel();
        this.mountChatter(this.chatterHost(), text =>
            createSpeechBubble(this, text, {
                textSizeWorldPx: 8,
                resolution: Math.max(
                    1,
                    Math.round(
                        NORTH_DESCRIPTOR.zoom * 0.5 * (window.devicePixelRatio || 1),
                    ),
                ),
                depth: 62,
                maxWidthPx: 130,
                reducedMotion: prefersReducedMotion(),
            }),
        );

        this.input.keyboard?.on('keydown-E', () => this.interactWithNearestStation());
        this.input.keyboard?.on('keydown-SPACE', () => this.interactWithNearestStation());
        // Gamepad X (W3C button 2) = interact, the pad equivalent of E.
        let prevPadInteract = false;
        this.events.on('update', () => {
            const pressed = padButtonPressed(activeGamepad(), 2);
            if (pressed && !prevPadInteract) this.interactWithNearestStation();
            prevPadInteract = pressed;
        });
        // A station visit can change rank, party or a story beat — all of
        // them gate chatter, so re-snapshot on the way out.
        let uiWasCaptured = false;
        this.events.on('update', () => {
            const captured = this.dialogService.hasOpenDialogs() || this.hubMenu.open();
            if (uiWasCaptured && !captured) {
                void this.chatterService.refresh();
                this.refreshStationLabels();
            }
            uiWasCaptured = captured;
        });

        // Scenery LAST and un-awaited: the grounds are complete without a
        // flower, and each sheet is a separate atlas fetch — holding the
        // fade-in on them would trade a visible delay for a lawn.
        void this.createSetDressing();
    }

    // ─── the stations (doc 32 §3) ───

    private stationPoint(station: DistrictStationDef): MapPoint {
        return this.stationPoints.get(station.key) ?? { x: station.x, y: station.y };
    }

    /**
     * The words over a station. The dojo states its live condition in WORDS
     * rather than by colour while its doors are shut (WCAG 1.4.1) — the
     * square's rule, carried over with the station.
     */
    private stationLabel(station: DistrictStationDef): string {
        if (station.key === 'dojo' && !this.dojoUnlocked) {
            return this.storyText('story.square.dojo.label.closed');
        }
        return this.storyText(station.labelKey);
    }

    private isForgotten(station: DistrictStationDef): boolean {
        return station.key === 'dojo' && !this.dojoUnlocked;
    }

    private async createStations(): Promise<void> {
        for (const station of NORTH_STATIONS) {
            const point = this.stationPoint(station);
            const forgotten = this.isForgotten(station);

            // The table primitive is a STAND-IN only: `createSetDressing`
            // swaps in PMDO's own stump table once that sheet lands, and a
            // sheet that never lands must still leave something to walk up to
            // (doc 26 §2's whole reason for drawing a placeholder at all).
            if (station.table) {
                this.tableStandIns.set(station.key, new TableProp(this, point.x, point.y));
            }

            const label = this.addDistrictText(
                point.x,
                point.y - 30,
                this.stationLabel(station),
                12,
                { color: forgotten ? FORGOTTEN_LABEL_COLOR : '#ffffff' },
            )
                .setOrigin(0.5, 1)
                .setDepth(STATION_LABEL_DEPTH);
            this.stationLabels.set(station.key, label);

            if (!station.npcId || forgotten) continue;
            try {
                // Counter NPCs only idle — skip the ~30 combat/cutscene
                // atlases a full variant load would fetch per species.
                const manager = await this.pokemonLoader.loadPokemon(
                    this,
                    station.npcId,
                    station.npcName ?? station.key,
                    { animations: HUB_NPC_ANIMATIONS },
                );
                if (!manager || !this.scene.isActive()) continue;
                const driver = new PMDAnimationDriver(this, manager);
                const sprites = driver.initSprites(point.x, point.y);
                driver.ensureAnimations();
                driver.setIdle('down');
                sprites.sprite.setDepth(STATION_NPC_DEPTH);
                this.stationNpcs.set(station.key, sprites);
            } catch {
                /* the keeper's sprite is flavor — the station still works */
            }
        }
    }

    /** Re-read the labels whose text states a live condition (the dojo's). */
    private refreshStationLabels(): void {
        void this.isDojoUnlocked().then(unlocked => {
            if (!this.scene.isActive() || unlocked === this.dojoUnlocked) return;
            this.dojoUnlocked = unlocked;
            for (const station of NORTH_STATIONS) {
                const label = this.stationLabels.get(station.key);
                label
                    ?.setText(this.stationLabel(station))
                    .setColor(this.isForgotten(station) ? FORGOTTEN_LABEL_COLOR : '#ffffff');
            }
        });
    }

    // ─── set dressing: the map's own NPCs and decorations (doc 32 §2) ───

    /**
     * 29 townsfolk and 48 decorations, straight off the map.
     *
     * PMDO placed all of them as entities rather than painting them in, so
     * the obstacle layer already has a hole where each stump table stands and
     * the grounds look empty until something draws them. Nothing here is
     * interactive: they are the reason the district reads as a town rather
     * than as nine counters on a lawn.
     */
    private async createSetDressing(): Promise<void> {
        const reducedMotion = prefersReducedMotion();
        const alive = () => this.scene.isActive();

        // The two stump tables PMDO placed in the picnic ground north-east
        // of the guild, plus the flower beds and stump chairs.
        const stumpTables = this.map.stations
            .filter(station => station.name === 'stump_table')
            .map(station => ({ ...station, name: 'Stump_Table' }));
        this.decorations = await mountMapDecorations(
            this,
            this.sheetLoader,
            [...this.map.decorations, ...stumpTables],
            { reducedMotion, stillAlive: alive },
        );
        if (!alive()) return;

        // The Play Yard's three games get the same stump table the picnic
        // ground has — real art beats the square's placeholder primitive.
        const tableSheet = objectSheetFor(this.sheetLoader, 'Stump_Table');
        if (tableSheet && this.sheetLoader.isLoaded('objects', tableSheet)) {
            for (const station of NORTH_STATIONS.filter(row => row.table)) {
                const point = this.stationPoint(station);
                this.stationProps.push(
                    this.add
                        .sprite(
                            point.x,
                            point.y,
                            this.sheetLoader.textureKey('objects', tableSheet),
                            stillFrameName(tableSheet),
                        )
                        .setDepth(DISTRICT_DEPTHS.prop),
                );
                // The real table is standing there now — the primitive would
                // otherwise sit inside it.
                this.tableStandIns.get(station.key)?.destroy();
                this.tableStandIns.delete(station.key);
            }
        }

        await this.createAmbientNpcs();
    }

    private async createAmbientNpcs(): Promise<void> {
        const stations = NORTH_STATIONS.map(station => this.stationPoint(station));
        const placements = ambientNpcPlacements(this.map.npcs, stations, {
            hasSprite: species => getPMDSpriteInfo(species).hasSprite,
            // A townsfolk inside a keeper's own footprint would be drawn over
            // them; the square's ambient rule is the same 24px.
            minStationDistance: 24,
        });
        for (const npc of placements) {
            if (!this.scene.isActive()) return;
            const species = String(npc.props['species']);
            try {
                const info = getPMDSpriteInfo(species);
                const manager = await this.pokemonLoader.loadPokemon(
                    this,
                    info.spriteId,
                    info.name,
                    { animations: HUB_NPC_ANIMATIONS },
                );
                if (!manager || !this.scene.isActive()) continue;
                const driver = new PMDAnimationDriver(this, manager);
                const sprites = driver.initSprites(npc.x, npc.y);
                driver.ensureAnimations();
                driver.setIdle(facingFor(npc.props['dir']));
                sprites.sprite.setDepth(STATION_NPC_DEPTH - 1);
                this.ambientNpcs.push({
                    destroy: () => {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                });
            } catch {
                /* one absent neighbour is a quieter town, never an error */
            }
        }
    }

    // ─── the walk-up prompt ───

    protected override promptTargets(): DistrictPromptTarget[] {
        return NORTH_STATIONS.map(station => ({
            key: station.key,
            ...this.stationPoint(station),
        }));
    }

    protected override promptLabel(key: string): string {
        const station = NORTH_STATIONS.find(candidate => candidate.key === key);
        return station ? this.stationLabel(station) : '';
    }

    private interactWithNearestStation(): void {
        if (!this.nearestTarget || this.dialogBusy || this.cutsceneActive) return;
        if (this.isUiCaptured()) return;
        void this.openStation(this.nearestTarget as NorthStationKey);
    }

    /**
     * Open a station without the walk (`__pmdTestApi.openDistrictStation`) —
     * the district's `openHubStation`. Runs the REAL handler, gates and all.
     */
    openDebugStation(key: NorthStationKey): Promise<void> {
        return this.openStation(key);
    }

    private async openStation(key: NorthStationKey): Promise<void> {
        switch (key) {
            case 'team':
                this.openSimpleDialog(TeamManagementDialogComponent);
                return;
            case 'megashop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'megas' });
                return;
            case 'quiz':
                this.openQuizTent();
                return;
            case 'dojo':
                await this.openDojoStation();
                return;
            case 'yard':
                await this.openPlayYard();
                return;
            case 'rps':
                await this.openHandGame();
                return;
            case 'yard-chess':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'chess' });
                return;
            case 'yard-gummi':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'gummi-drop' });
                return;
            case 'yard-memory':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'concentration' });
                return;
        }
    }

    private openSimpleDialog(
        component: Parameters<typeof this.dialogService.open>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /** Quiz tent (doc 08 §6): retakes add starters, never wipe progress. */
    private openQuizTent(): void {
        this.dialogBusy = true;
        // disableClose off: backing out of the tent must stay possible
        void this.dialogService
            .confirm(
                {
                    title: this.storyText('story.district.north.station.quiz'),
                    body: this.storyText('story.district.north.quiz.retake'),
                    confirmLabel: this.storyText('story.district.north.quiz.yes'),
                    cancelLabel: this.storyText('story.district.north.quiz.no'),
                },
                { disableClose: false },
            )
            .then(async confirmed => {
                this.dialogBusy = false;
                if (!confirmed || !this.scene.isActive()) return;
                await this.transitionTo(Scenes.PersonalityQuiz, PersonalityQuizScene);
            });
    }

    // ─── the Marowak Dojo (doc 19 §1, dojo-config) ───

    /**
     * The dojo Gate: Act 1 complete, or Silver rank as the slow path. Both
     * reads are LOCAL — no Gate may touch the network (doc 21 §6 OFF-1), so
     * the doors behave identically offline.
     */
    private async isDojoUnlocked(): Promise<boolean> {
        try {
            const [beatenLugia, profile] = await Promise.all([
                this.storyState.hasBeat('act1.lugia'),
                this.save.getProfile(),
            ]);
            return dojoDoorsOpen(beatenLugia, rankForRp(profile.rankPoints).tier);
        } catch {
            // Fresh install / unreadable profile: closed, never crashed open
            return false;
        }
    }

    /**
     * Gated per doc 19 §3.1 row 5. Before the doors open the building is a
     * forgotten place with a closed line, not an error and not an invisible
     * door: the player is told there is something here and what it waits for.
     */
    private async openDojoStation(): Promise<void> {
        if (this.selectOpen || this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dojoUnlocked = await this.isDojoUnlocked();
        if (!this.dojoUnlocked) {
            await this.sayStory([this.storyText('story.square.dojo.closed')]);
            return;
        }

        // Marowak has to be beaten once before he stays (doc 20 §8): until
        // then he is a visitor sweeping a wall of names that aren't there.
        const record = await this.townRecords.dojo();
        await this.sayStory([
            this.storyText(
                record.marowakResident ? 'story.square.dojo.open' : 'story.square.dojo.first.1',
            ),
        ]);

        // Loop, because backing out of the level-sync brief means "not this
        // bout", not "not the dojo".
        for (;;) {
            this.selectOpen = true;
            const ref = this.dialogService.open<DojoDialogComponent, undefined>(
                DojoDialogComponent,
            );
            const choice = (await firstValueFrom(ref.closed)) as unknown as
                | DojoBoutChoice
                | undefined;
            this.selectOpen = false;
            if (!choice) return;
            if ((await this.launchDojoBout(choice)) !== 'declined') return;
        }
    }

    /**
     * Enter a bout. A team still awaiting rescue stays home — sparring while
     * your own team is down is the one thing Marowak would refuse to
     * officiate. The level-sync brief runs LAST, immediately before the run
     * starts: it is the only place the game says out loud that a capped copy
     * fights with a derived moveset (doc 25 §5.1).
     */
    private async launchDojoBout(
        choice: DojoBoutChoice,
    ): Promise<'started' | 'declined' | 'blocked'> {
        const bout = getDojoBout(choice.boutId);
        if (!bout) return 'blocked';
        const sos = await this.pendingSosState();
        if (sos) {
            const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: runDisplayName(sos.dungeonId, week.raid),
                }),
                this.storyText('story.square.dojo.sos.2'),
            ]);
            return 'blocked';
        }
        if (!(await this.confirmLevelSync(bout, choice.unrestricted))) return 'declined';
        if (!this.run.startDojoBout(choice.boutId, undefined, choice.unrestricted)) {
            return 'blocked';
        }
        this.dialogService.closeAll();
        await this.transitionTo(Scenes.Dungeon, DungeonScene);
        return 'started';
    }

    /**
     * The level-sync brief (doc 25 §5.1): what the cap does to THIS party,
     * member by member, before a single turn is taken. On the open mat the
     * cap is null and the brief says so. False when the player backs out.
     */
    private async confirmLevelSync(bout: DojoBout, unrestricted: boolean): Promise<boolean> {
        const levelCap = unrestricted ? null : getDojoRuleset(bout.ruleset).levelCap;
        const party = await this.save.getParty();
        const rows: LevelSyncBriefRow[] = previewLevelSync(party, levelCap).map(row => ({
            ...row,
            name: this.storyState.speciesName(row.species),
        }));
        const ref = this.dialogService.open<LevelSyncDialogComponent, LevelSyncData>(
            LevelSyncDialogComponent,
            {
                // A question the player must answer, like every other
                // confirm: the role belongs to the CDK container.
                role: 'alertdialog',
                disableClose: true,
                data: {
                    levelCap,
                    boutName: this.storyText(`story.dojo.bout.${bout.id}.name`),
                    rows,
                },
            },
        );
        return ((await firstValueFrom(ref.closed)) as unknown as boolean) === true;
    }

    private async pendingSosState(): Promise<PmdRunState | null> {
        const states = await this.db.listRunStates();
        return states.find(state => state.status === 'awaiting-rescue') ?? null;
    }

    // ─── the Play Yard (doc 26 §6) ───

    /**
     * Munchlax's opening plays once, then the notice board opens the table
     * picker. Everything here works with the server down and with nobody else
     * online — the personas are the authored offline face of the yard.
     */
    private async openPlayYard(): Promise<void> {
        try {
            if (!(await this.storyState.hasBeat(YARD_OPENING_BEAT))) {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (script && this.scene.isActive()) {
                    await this.runStoryScene(
                        script,
                        YARD_OPENING_DEX_NOS,
                        () =>
                            playYardOpening({
                                stage: this.sceneStage!,
                                director: this.sceneDirector!,
                                script,
                                speciesName: species =>
                                    this.storyState.speciesName(species),
                                say: lines => this.sayStory(lines),
                                tableAt: key => this.stationAt(key),
                                playerSprite: this.player.sprite,
                                playSfx: key => void this.battleSfx.play(key),
                                restoreCamera: () => this.restoreCameraFollow(),
                            }),
                        yardOpeningAnimations(),
                    );
                    await this.storyState.markBeat(YARD_OPENING_BEAT);
                }
            }
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            console.error('[Story] play yard opening failed', error);
        }
        this.openSimpleDialog(TableDialogComponent);
    }

    /** Live position of any station (the yard's three tables included). */
    private stationAt(key: string): StagePoint | null {
        const station = NORTH_STATIONS.find(candidate => candidate.key === key);
        return station ? { ...this.stationPoint(station) } : null;
    }

    /**
     * Munchlax's hand game (doc 21 §4) — the rock-paper-scissors minigame's
     * demonstration caller: walk up, play a set, take the result back as a
     * value, and say something about it. No network on any branch.
     */
    private async openHandGame(): Promise<void> {
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dialogBusy = true;
        try {
            await this.sayStory([this.storyText('story.rps.hub.walk-up')]);
            // `onResult` rather than the close value alone: Escape, the pad's
            // B button and a scene handoff all close with `undefined`, and a
            // set the player finished must not evaporate because of how they
            // shut the panel.
            let settled: RpsMatchResult | undefined;
            const ref = this.dialogService.open<RpsDialogComponent, RpsDialogData>(
                RpsDialogComponent,
                { data: { onResult: match => (settled = match) } },
            );
            const closedWith = (await firstValueFrom(ref.closed)) as unknown as
                | RpsMatchResult
                | undefined;
            const result = closedWith ?? settled;
            // Walking out mid-set is not a loss — an undecided set has no
            // result, and he says so rather than claiming one.
            await this.sayStory([
                this.storyText(
                    result === undefined
                        ? 'story.rps.hub.after-away'
                        : result.won
                          ? 'story.rps.hub.after-win'
                          : 'story.rps.hub.after-loss',
                ),
            ]);
        } finally {
            this.dialogBusy = false;
        }
    }

    // ─── ambient chatter (doc 20 §5) ───

    /**
     * Who can be overheard on the Guild Grounds.
     *
     * The cast ids ARE the station keys, so Chansey, Wobbuffet, Marowak and
     * the mega-stone Kecleon keep every line they had in the square — the
     * content did not move, only the sprites did. An exchange whose other
     * speaker stayed behind simply stops being eligible on both maps, which
     * is what `chatterMatches` already does for a gated station.
     */
    private chatterHost(): ChatterHost {
        return {
            speakerAt: castId => {
                const npc = this.stationNpcs.get(castId);
                if (!npc || !npc.sprite.visible) return null;
                // Above the NPC AND above its station sign (labels sit at
                // y-30 with a 12px box), so a line never covers the name of
                // the counter it is about.
                return { x: npc.sprite.x, y: npc.sprite.y - 46 };
            },
            castInEarshot: () =>
                castWithinEarshot(this.player?.sprite, this.castSprites()),
            busy: () =>
                this.cutsceneActive ||
                this.dialogBusy ||
                this.dialogService.hasOpenDialogs() ||
                this.hubMenu.open() ||
                this.chat.panelOpen(),
            alive: () => this.scene.isActive(),
        };
    }

    /** Station sprites keyed by CAST id (a table has no voice). */
    private *castSprites(): Generator<[string, StationNpc]> {
        for (const station of NORTH_STATIONS) {
            if (!station.cast) continue;
            const npc = this.stationNpcs.get(station.key);
            if (npc) yield [station.cast as HubCastId, npc];
        }
    }

    protected override onShutdown(): void {
        for (const prop of this.stationProps) prop.destroy();
        this.stationProps = [];
        for (const stand of this.tableStandIns.values()) stand.destroy();
        this.tableStandIns.clear();
        for (const npc of this.ambientNpcs) npc.destroy();
        this.ambientNpcs = [];
        this.decorations?.destroy();
        this.decorations = undefined;
        this.stationNpcs.clear();
        this.stationLabels.clear();
        super.onShutdown();
    }
}
