import type { GameObjects } from 'phaser';
import { inject, isDevMode } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { Scenes } from '../../../shared/enums/scenes';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { DungeonScene } from '../index';
import { AssetService } from '../../services/asset.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { ProgressService } from '../../services/progress/progress.service';
import { DungeonSelectDialogComponent } from '../../../shared/components/dialog/dungeon-select-dialog/dungeon-select-dialog.component';
import { KecleonShopDialogComponent } from '../../../shared/components/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { StorageDialogComponent } from '../../../shared/components/dialog/storage-dialog/storage-dialog.component';
import { TeamManagementDialogComponent } from '../../../shared/components/dialog/team-management-dialog/team-management-dialog.component';
import { BulletinBoardDialogComponent } from '../../../shared/components/dialog/bulletin-board-dialog/bulletin-board-dialog.component';
import { ConfirmDialogComponent } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { PartyDialogComponent } from '../../../shared/components/dialog/party-dialog/party-dialog.component';
import { LuminousSpringDialogComponent } from '../../../shared/components/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { PersianBankDialogComponent } from '../../../shared/components/dialog/persian-bank-dialog/persian-bank-dialog.component';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { ExpeditionBoardDialogComponent } from '../../../shared/components/dialog/expedition-board-dialog/expedition-board-dialog.component';
import type {
    ExpeditionBoardData,
    ExpeditionBoardResult,
    ExpeditionRow,
} from '../../../shared/components/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { PartySessionService } from '../../services/party/party-session.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../shared/config/pit-config';
import { MusicService } from '../../services/music/music.service';
import { HUB_BGM } from '../../../shared/config/music-registry';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { PersonalityQuizScene } from '../index';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { addCrispText } from '../../../shared/lib/canvas-text/canvas-text';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import {
    playTeamAlakazamIntro,
    TEAM_ALAKAZAM_DEX_NOS,
} from './team-alakazam-cutscene';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type {
    StoryLine,
    StoryTextData,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { firstValueFrom } from 'rxjs';
import { DatabaseService } from '../../services/database/database.service';
import type { PmdRunState } from '../../services/database/database.service';
import { SaveService } from '../../services/save/save.service';
import { RescueService, rescueJobIdFrom } from '../../services/rescue/rescue.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { Mission } from '@singularity/pmd-contracts';

type StationKey =
    | 'gate'
    | 'shop'
    | 'tmshop'
    | 'storage'
    | 'team'
    | 'board'
    | 'quiz'
    | 'party'
    | 'spring'
    | 'bank';

interface HubStation {
    key: StationKey;
    label: string;
    x: number;
    y: number;
    /** Padded dex id of the NPC sprite manning the station (omit for signs). */
    npcId?: string;
    npcName?: string;
    /** Non-default sprite variant (purple Kecleon is 0352's '0001'). */
    npcVariant?: string;
    /** Extra label lift so side-by-side stations (the Kecleon brothers) stack instead of overlap. */
    labelOffsetY?: number;
}

/** Walk-up interaction radius in pixels. */
const STATION_RADIUS = 56;

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly session = inject(PartySessionService);
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly rescue = inject(RescueService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly musicService = inject(MusicService);

    /** Pokémon Square stations (doc 08) — positions picked on the live map (dev click logger). */
    private readonly stations: HubStation[] = [
        { key: 'gate', label: 'Dungeon Gate', x: 881, y: 318 },
        { key: 'shop', label: 'Kecleon Shop', x: 286, y: 237, npcId: '0352', npcName: 'Kecleon' },
        { key: 'tmshop', label: 'Kecleon TMs', x: 303, y: 237, npcId: '0352', npcName: 'Kecleon', npcVariant: '0001', labelOffsetY: -18 },
        { key: 'storage', label: 'Kangaskhan Storage', x: 324, y: 484, npcId: '0115', npcName: 'Kangaskhan' },
        { key: 'team', label: 'Team', x: 773, y: 260, npcId: '0113', npcName: 'Chansey' },
        { key: 'bank', label: 'Persian Bank', x: 653, y: 259, npcId: '0053', npcName: 'Persian' },
        { key: 'board', label: 'Bulletin Board', x: 430, y: 400 },
        { key: 'quiz', label: 'Quiz Tent', x: 652, y: 474, npcId: '0202', npcName: 'Wobbuffet' },
        { key: 'party', label: 'Play Together', x: 388, y: 264, npcId: '0446', npcName: 'Munchlax' },
        { key: 'spring', label: 'Luminous Spring', x: 60, y: 340, npcId: '0490', npcName: 'Manaphy' },
    ];
    private interactPrompt?: Phaser.GameObjects.Text;
    private nearestStation: HubStation | null = null;
    private dialogBusy = false;
    /** Party members mirrored in the square (doc 10 §2 presence), by peer id. */
    private hubGhosts = new Map<
        string,
        {
            sprite: Phaser.GameObjects.Sprite;
            shadow: Phaser.GameObjects.Sprite;
            label: Phaser.GameObjects.Text;
            driver: PMDAnimationDriver;
            targetX: number;
            targetY: number;
            walking: boolean;
            direction: Direction8;
            /** Facing the peer actually reported — authoritative over lerp inference. */
            reportedDir?: Direction8;
        }
    >();
    private hubGhostsLoading = new Set<string>();
    private lastHubPresenceSync = 0;
    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    private obstacles!: Phaser.Physics.Arcade.StaticGroup;
    private player!: HubWorldPlayer;
    /** Map pixel size — station labels clamp inside it so edge stations stay readable. */
    private mapWidthPx = 0;
    private mapHeightPx = 0;

    constructor() {
        super(Scenes.HubWorld);
    }

    override onPreload() {
        this.load.image('tiles', this.assetService.getAssetUrl('feature/hub-world/5327.png'));
        // this.load.image('tiles', 'assets/feature/hub-world/5327-2.png');
        this.load.tilemapTiledJSON(
            'map',
            this.assetService.getAssetUrl('feature/hub-world/pokemon-square-final.json'),
        );

        // Preload the default Pokemon sprite data
        const defaultPokemonId = '0000';
        const pokemonIdPadded = defaultPokemonId.padStart(4, '0');

        // Preload manifest for default Pokemon
        this.load.json(
            `pokemon_${pokemonIdPadded}_manifest`,
            this.assetService.getAssetUrl(`sprites/${pokemonIdPadded}/manifest.json`),
        );
    }

    override onInit() {}

    override async onCreate() {
        // Hold the scene invisible until the square is fully staged: the
        // map otherwise renders at zoom 1 ("tiny") until setupCamera runs,
        // and NPCs pop in one by one after the leader. Camera alpha (not a
        // fade effect) so not even the first frame leaks through; the
        // reveal below fades in from black once createStations resolves.
        this.cameras.main.setAlpha(0);
        this.cameras.main.setZoom(4);

        // Hub theme loops for the whole square visit (crossfades from
        // whatever the dungeon was playing)
        this.musicService.play(HUB_BGM, { crossfadeMs: 600, fadeInMs: 600 });

        this.input.keyboard?.on('keydown-ENTER', () => void this.openDungeonSelect());

        // A party member started a shared-seed run (doc 10 §2) — follow them
        this.session.onRunStart = payload => {
            if (this.run.isActive()) return;
            void this.followPartyRun(payload);
        };

        // Add background image
        this.background = this.add.image(0, 0, 'tiles');
        this.background.setOrigin(0, 0);

        // Create tilemap
        const map = this.make.tilemap({ key: 'map' });
        this.mapWidthPx = map.widthInPixels;
        this.mapHeightPx = map.heightInPixels;
        const tileset = map.addTilesetImage('pokemon-square-base', 'tiles');
        if (!tileset) {
            console.error('Tileset not found');
            return;
        }

        // Create layers
        const _belowLayer = map.createLayer('Below Player', tileset, 0, 0);
        const _worldLayer = map.createLayer('World (Collide)', tileset, 0, 0);
        const _aboveLayer = map.createLayer('Above Player', tileset, 0, 0);

        // Stations anchor to the map's "Stations" object layer when present
        this.applyStationAnchors(map);

        // Initialize player at spawn position
        const spawnX = 300;
        const spawnY = 300;

        // Walk the square as the team leader (quiz starter / promoted member)
        const leader = await this.save.getLeader();
        const leaderDexId = String(leader?.dexNo ?? 0).padStart(4, '0');

        // Create player and wait for initialization
        this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            spawnX,
            spawnY,
            leaderDexId,
        ]);

        // Wait for player to be fully initialized
        await this.waitForPlayerInitialization();

        // Handle collisions (needs player.sprite to exist)
        this.createColliders(map);

        // Set up camera (needs player.sprite to exist)
        this.setupCamera();

        // Development mode controls
        if (isDevMode()) {
            this.setupDevControls();
        }

        // Pokémon Square stations: walk up + press E/Space (doc 08)
        await this.createStations();

        // Any open dialog owns input: the walker stops (Phaser reads key
        // STATE, so only a shared gate can stop it — doc 10 input worlds)
        this.player.isUiCaptured = () => this.dialogService.hasOpenDialogs();

        // Everything is staged — reveal the square with a fade from black
        this.cameras.main.setAlpha(1);
        this.cameras.main.fadeIn(400, 0, 0, 0);

        this.input.keyboard?.on('keydown-E', () => this.interactWithNearestStation());
        this.input.keyboard?.on('keydown-SPACE', () => this.interactWithNearestStation());
        // ESC → audio settings, so volume is reachable without the main menu.
        // The open-flag guard matters: ESC also closes the CDK dialog, and
        // without it the same keypress would instantly reopen a fresh one.
        let audioDialogOpen = false;
        this.input.keyboard?.on('keydown-ESC', () => {
            if (
                this.dialogBusy ||
                this.cutsceneActive ||
                audioDialogOpen ||
                this.dialogService.hasOpenDialogs()
            ) {
                return;
            }
            audioDialogOpen = true;
            const ref = this.dialogService.open(AudioSettingsDialogComponent);
            // Reset next tick: the closing ESC keydown must not see the
            // flag already cleared (CDK and Phaser share the same event)
            ref.closed.subscribe(() => setTimeout(() => (audioDialogOpen = false)));
        });
        this.events.on('update', () => this.updateStationPrompt());

        // Party presence: broadcast our square position, mirror teammates
        this.events.on('update', () => this.syncHubPresence());

        // Hub-entry sequence — these each own the screen, so they must run
        // one after another, never concurrently (a frozen-run Resume dialog
        // once opened on top of a playing cutscene)
        void this.runHubEntryFlow();
    }

    /**
     * Ordered hub-entry interactions: frozen-run resolution first (it can
     * leave the hub entirely), then one-shot story beats — and only if we
     * are actually staying in the square.
     */
    private async runHubEntryFlow(): Promise<void> {
        try {
            await this.resolveFrozenRun();
        } catch (error) {
            console.error('[Hub] frozen-run resolution failed', error);
        }
        // Resuming an expedition (or following a party run) leaves the hub —
        // story beats wait for the next visit
        if (this.run.isActive() || !this.scene.isActive()) return;
        await this.maybePlayStoryCutscenes();
    }

    // ─── Story cutscenes (doc 13) ───

    /**
     * Named stage waypoints, resolved from the LIVE map at play time — the
     * stations array is re-anchored from the Tiled object layer on create,
     * so scripts survive hub redesigns (the answer to "what if a new shop
     * opens where the actors used to walk").
     */
    private storyWaypoint(name: 'gate' | 'spawn', dx = 0, dy = 0): StagePoint {
        if (name === 'spawn') return { x: 300 + dx, y: 300 + dy };
        const station = this.stations.find(s => s.key === name);
        return { x: (station?.x ?? 300) + dx, y: (station?.y ?? 150) + dy };
    }

    /** PMD story dialogue (portraits + emotions); blocks until advanced. */
    private async sayStory(lines: (string | StoryLine)[]): Promise<void> {
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: { lines },
                disableClose: true,
                backdropClass: 'cdk-overlay-transparent-backdrop',
            },
        );
        await firstValueFrom(ref.closed);
    }

    private async maybePlayStoryCutscenes(): Promise<void> {
        try {
            await this.progress.whenLoaded();
            if (!this.progress.isCleared('tiny-woods')) return;
            if (await this.save.getStoryFlag('team-alakazam-intro')) return;
            await this.playTeamAlakazamScene();
            await this.save.setStoryFlag('team-alakazam-intro');
        } catch (error) {
            console.error('[Story] cutscene failed', error);
        }
    }

    /** True while a scripted scene owns input (gates stations/dungeon select). */
    private cutsceneActive = false;

    private async playTeamAlakazamScene(): Promise<void> {
        const director = new CutsceneDirector(this);
        const stage = new CutsceneStage(this, this.pokemonLoader);
        this.cutsceneActive = true;
        this.player.inputLocked = true;
        this.session.updateLocalStatus({ inCutscene: 1 });
        try {
            // Warm all portraits so emotion swaps never flash mid-dialogue
            await this.portraits.preloadPortraitsFor(TEAM_ALAKAZAM_DEX_NOS);
            await playTeamAlakazamIntro({
                stage,
                director,
                say: lines => this.sayStory(lines),
                waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                playerSprite: this.player.sprite,
                playSfx: key => void this.battleSfx.play(key),
                restoreCamera: () =>
                    this.camera.startFollow(this.player.sprite, true, 0.1, 0.1),
            });
        } finally {
            stage.destroyAll();
            this.cutsceneActive = false;
            this.player.inputLocked = false;
            this.session.updateLocalStatus({ inCutscene: 0 });
            if (this.player?.sprite) {
                this.camera.startFollow(this.player.sprite, true, 0.1, 0.1);
            }
        }
    }

    /**
     * Hub presence (doc 10 §2): broadcast our pixel position and mirror
     * party members as walking ghosts. Ghost sprites lerp toward the last
     * reported position every frame; the broadcast itself is throttled.
     */
    private syncHubPresence(): void {
        if (!this.session.isActive()) {
            if (this.hubGhosts.size > 0) this.destroyHubGhosts();
            return;
        }

        for (const ghost of this.hubGhosts.values()) {
            const dx = ghost.targetX - ghost.sprite.x;
            const dy = ghost.targetY - ghost.sprite.y;
            if (Math.hypot(dx, dy) > 1) {
                ghost.sprite.x += dx * 0.15;
                ghost.sprite.y += dy * 0.15;
                ghost.shadow.setPosition(ghost.sprite.x, ghost.sprite.y);
                ghost.label.setPosition(ghost.sprite.x, ghost.sprite.y - 26);
                // The peer's reported facing wins; lerp inference is only a
                // fallback for old peers that don't broadcast dir
                const dir =
                    ghost.reportedDir ??
                    this.hubDirectionFrom(dx, dy, ghost.direction);
                if (!ghost.walking || dir !== ghost.direction) {
                    ghost.driver.playWalk(dir);
                    ghost.walking = true;
                    ghost.direction = dir;
                }
            } else if (ghost.walking) {
                ghost.direction = ghost.reportedDir ?? ghost.direction;
                ghost.driver.setIdle(ghost.direction);
                ghost.walking = false;
            }
        }

        const now = Date.now();
        if (now - this.lastHubPresenceSync < 200) return;
        this.lastHubPresenceSync = now;

        const sprite = this.player?.sprite;
        if (sprite) {
            this.session.updateLocalStatus({
                location: 'hub',
                x: Math.round(sprite.x),
                y: Math.round(sprite.y),
                dir: this.player.direction,
            });
        }
        this.reconcileHubGhosts();
    }

    private reconcileHubGhosts(): void {
        const inHub = this.session.peersInHub();
        const present = new Set(inHub.map(p => p.peerId));

        for (const [peerId, ghost] of this.hubGhosts) {
            if (!present.has(peerId)) {
                ghost.sprite.destroy();
                ghost.shadow.destroy();
                ghost.label.destroy();
                this.hubGhosts.delete(peerId);
            }
        }

        for (const peer of inHub) {
            const existing = this.hubGhosts.get(peer.peerId);
            if (existing) {
                existing.targetX = peer.x;
                existing.targetY = peer.y;
                // Mirror the REAL reported facing immediately — walking picks
                // it up next frame, standing still snaps the idle pose now
                if (peer.dir) {
                    existing.reportedDir = peer.dir as Direction8;
                    if (!existing.walking && peer.dir !== existing.direction) {
                        existing.direction = peer.dir as Direction8;
                        existing.driver.setIdle(existing.direction);
                    }
                }
                // Cutscene marker (doc 13): teammates see why this player is idle
                existing.label.setText(
                    peer.inCutscene ? `${peer.name} 🎬 in a scene…` : peer.name,
                );
                continue;
            }
            if (this.hubGhostsLoading.has(peer.peerId)) continue;
            this.hubGhostsLoading.add(peer.peerId);
            void this.spawnHubGhost(
                peer.peerId,
                peer.species,
                peer.name,
                peer.x,
                peer.y,
                (peer.dir as Direction8) || 'down',
            );
        }
    }

    private async spawnHubGhost(
        peerId: string,
        species: string,
        name: string,
        x: number,
        y: number,
        dir: Direction8,
    ): Promise<void> {
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            const manager = await this.pokemonLoader.loadPokemon(this, spriteInfo.spriteId, species);
            if (!manager || this.hubGhosts.has(peerId)) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(x, y);
            driver.ensureAnimations();
            driver.setIdle(dir);
            // Slightly translucent so teammates read as remote, not local
            sprites.sprite.setAlpha(0.85).setDepth(40);
            sprites.shadow.setAlpha(0.4);
            const label = addCrispText(this, x, y - 26, name, {
                fontSize: '10px',
                color: '#80d8ff',
                backgroundColor: '#000000aa',
                padding: { x: 4, y: 2 },
            })
                .setOrigin(0.5, 1)
                .setDepth(60);
            this.hubGhosts.set(peerId, {
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                label,
                driver,
                targetX: x,
                targetY: y,
                walking: false,
                direction: dir,
                reportedDir: dir,
            });
        } catch {
            /* ghost sprite is flavor — presence still shows in the sidebar */
        } finally {
            this.hubGhostsLoading.delete(peerId);
        }
    }

    /** Inside the deadzone the current facing holds — never default to 'down'. */
    private hubDirectionFrom(dx: number, dy: number, fallback: Direction8): Direction8 {
        const sx = Math.abs(dx) > 4 ? Math.sign(dx) : 0;
        const sy = Math.abs(dy) > 4 ? Math.sign(dy) : 0;
        if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
        if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
        return sx < 0 ? 'left' : sx > 0 ? 'right' : fallback;
    }

    private destroyHubGhosts(): void {
        for (const ghost of this.hubGhosts.values()) {
            ghost.sprite.destroy();
            ghost.shadow.destroy();
            ghost.label.destroy();
        }
        this.hubGhosts.clear();
        this.hubGhostsLoading.clear();
    }

    /** PMD-styled yes/no; resolves the player's pick. */
    private async confirm(data: ConfirmData): Promise<boolean> {
        const ref = this.dialogService.open<ConfirmDialogComponent, ConfirmData>(
            ConfirmDialogComponent,
            { data, disableClose: true },
        );
        // DialogService types closed as the component; it emits close(boolean)
        return ((await firstValueFrom(ref.closed)) as unknown as boolean) === true;
    }

    /**
     * Frozen-run resolution (doc 05 §4): a runState doc means the last run
     * didn't end cleanly — a mid-run refresh ('active') or an SOS awaiting
     * rescue. Offer resume / continue-from-floor / settle the collapse.
     */
    /**
     * Hub expedition board (doc 05 §4 extension): EVERY parked run — story
     * dungeons and the pit — is listed for resume/abandon, so players can
     * switch modes and come back. "Later" keeps them all parked. The board
     * reopens after an abandon until the player resumes or dismisses.
     */
    private async resolveFrozenRun(): Promise<void> {
        if (this.run.isActive()) return;
        for (;;) {
            const states = await this.db.listRunStates();
            const rows: ExpeditionRow[] = [];
            for (const state of states) {
                if (state.dungeonId !== PIT_ID && !getDungeonById(state.dungeonId)) {
                    await this.db.clearRunState(state.dungeonId);
                    continue;
                }
                if (state.status === 'awaiting-rescue') {
                    const rescueStatus = await this.resolveRescueStatus(state);
                    if (rescueStatus === 'expired') continue; // penalty applied
                    rows.push({ state, rescueStatus });
                } else {
                    rows.push({ state });
                }
            }
            if (rows.length === 0) return;

            const ref = this.dialogService.open<
                ExpeditionBoardDialogComponent,
                ExpeditionBoardData
            >(ExpeditionBoardDialogComponent, { data: { rows }, disableClose: true });
            const result = (await firstValueFrom(
                ref.closed,
            )) as unknown as ExpeditionBoardResult;
            if (!result) return; // Later — everything stays parked

            if (result.action === 'resume') {
                if (result.state.dungeonId === PIT_ID) {
                    this.launchFrozenPit(result.state);
                } else {
                    const def = getDungeonById(result.state.dungeonId);
                    if (def) this.launchFrozenRun(def, result.state);
                }
                return;
            }
            if (result.state.status === 'awaiting-rescue') {
                // Give up on the SOS: same cost as a natural expiry, so
                // abandoning can't be used to dodge the collapse penalty
                const giveUp = await this.confirm({
                    title: 'Give up on the rescue?',
                    body: 'Your SOS will be withdrawn and the collapse penalty applies.',
                    confirmLabel: 'Give up',
                    cancelLabel: 'Keep waiting',
                });
                if (!giveUp) continue;
                if (result.state.rescueJobId != null) {
                    // Best-effort: pull the job off other boards; offline is
                    // fine, it dies by natural expiry
                    void this.rescue.cancel(result.state.rescueJobId);
                }
                await this.settleCollapse(result.state);
                continue;
            }
            // Abandon: voluntary retreat — the run's loot merges back into
            // the home bag (other parked runs keep their own carried items)
            await this.mergeLootIntoBag(result.state.inventory);
            await this.db.clearRunState(result.state.dungeonId);
        }
    }

    /** The collapse lands (doc 05 §4 rule 5): money cut, partial loot, run cleared. */
    private async settleCollapse(state: PmdRunState): Promise<void> {
        const profile = await this.save.getProfile();
        const moneyLost = Math.floor(profile.money * BALANCE.collapseMoneyLossPct);
        if (moneyLost > 0) {
            await this.save.updateProfile({ money: profile.money - moneyLost });
        }
        await this.mergeLootIntoBag(state.inventory, 1 - BALANCE.collapseItemLossPct);
        await this.db.clearRunState(state.dungeonId);
    }

    /** The run's carried items rejoin the home bag (merge, never replace). */
    private async mergeLootIntoBag(
        inventory: { itemKey: string; count: number }[],
        keepFraction = 1,
    ): Promise<void> {
        for (const item of inventory) {
            const qty = Math.floor(item.count * keepFraction);
            if (qty > 0) {
                await this.save.addToBag(item.itemKey, qty, { enforceCap: false });
            }
        }
    }

    /**
     * Rescue lifecycle for one awaiting-rescue row (doc 05 §4): 'waiting'
     * keeps the row frozen, 'rescued' arms Continue, 'expired' applies the
     * collapse penalty and clears the run here.
     */
    private async resolveRescueStatus(
        state: PmdRunState,
    ): Promise<'waiting' | 'rescued' | 'expired'> {
        const jobs = await this.rescue.listMine();
        const job = jobs.find(j => j.id === state.rescueJobId);
        if (job && (job.status === 'open' || job.status === 'claimed')) {
            return 'waiting';
        }
        if (job?.status === 'rescued') {
            return 'rescued';
        }
        if (!job && state.rescueJobId != null) {
            return 'waiting'; // offline — ask the server again next visit
        }
        // Expired (or deleted): the collapse lands now (§4 rule 5)
        await this.settleCollapse(state);
        await this.confirm({
            title: 'No rescue came…',
            body: 'The SOS expired. Your team was carried home — the collapse penalty applies.',
            confirmLabel: 'OK',
            cancelLabel: 'Close',
        });
        return 'expired';
    }

    /** Resume a parked pit run: the level-5 copies pick up where they rested. */
    private launchFrozenPit(state: PmdRunState): void {
        this.run.startPitRun(state.runSeed);
        this.run.pitAdvanceTo(state.floorNumber);
        this.run.setResume({
            floor: state.floorNumber,
            belly: state.belly,
            inventory: state.inventory,
            party: state.party,
            turnCount: state.turnCount,
            pitParty: state.pitParty,
        });
        if (this.session.isActive()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed());
        }
        void this.changeScene();
    }

    /** Relaunch a frozen run at its quicksaved floor with the same seed. */
    private launchFrozenRun(def: DungeonDef, state: PmdRunState): void {
        this.run.startRun(def, state.runSeed);
        this.run.setResume({
            floor: Math.min(state.floorNumber, def.floors),
            belly: state.belly,
            inventory: state.inventory,
            party: state.party,
            turnCount: state.turnCount,
        });
        if (this.session.isActive()) {
            this.session.broadcastRunStart(def.id, this.run.runSeed());
        }
        void this.changeScene();
    }

    /**
     * Anchor stations to a Tiled object layer named "Stations" (doc 08):
     * point objects named by station key (gate, shop, storage, team, board,
     * quiz, party, spring) override the hardcoded defaults. Maps without
     * the layer keep the defaults, so annotation can land map-side later.
     */
    private applyStationAnchors(map: Phaser.Tilemaps.Tilemap): void {
        const layer = map.getObjectLayer('Stations');
        if (!layer) return;
        for (const obj of layer.objects) {
            const station = this.stations.find(s => s.key === obj.name);
            if (station && typeof obj.x === 'number' && typeof obj.y === 'number') {
                station.x = Math.round(obj.x);
                station.y = Math.round(obj.y);
            }
        }
    }

    private async createStations(): Promise<void> {
        for (const station of this.stations) {
            const labelY = station.y - 30 + (station.labelOffsetY ?? 0);
            const label = addCrispText(this, station.x, labelY, station.label, {
                fontSize: '10px',
                color: station.key === 'gate' ? '#ffd54f' : '#ffffff',
                backgroundColor: '#00000088',
                padding: { x: 4, y: 2 },
            })
                .setOrigin(0.5, 1)
                .setDepth(50);
            this.keepLabelOnMap(label);

            if (station.key === 'gate') {
                // Make the adventure entry point unmissable (doc 08 §1)
                const sub = addCrispText(this, station.x, station.y - 16, 'Start your adventure!', {
                    fontSize: '8px',
                    color: '#ffffff',
                    backgroundColor: '#00000066',
                    padding: { x: 3, y: 1 },
                })
                    .setOrigin(0.5, 1)
                    .setDepth(50);
                this.keepLabelOnMap(sub);
            }

            if (station.npcId) {
                try {
                    const manager = await this.pokemonLoader.loadPokemon(
                        this,
                        station.npcId,
                        station.npcName ?? station.label,
                    );
                    if (manager) {
                        // The manager is cached per species, so a variant switch is
                        // global — but an already-playing idle loop keeps its own
                        // animation key. Switch, start the purple idle, switch back.
                        if (station.npcVariant) await manager.switchVariant(station.npcVariant);
                        const driver = new PMDAnimationDriver(this, manager);
                        const sprites = driver.initSprites(station.x, station.y);
                        driver.ensureAnimations();
                        driver.setIdle('down');
                        sprites.sprite.setDepth(40);
                        if (station.npcVariant) await manager.switchVariant('0000');
                    }
                } catch {
                    /* NPC sprite is flavor — the station still works */
                }
            }
        }

        this.interactPrompt = addCrispText(this, 0, 0, '', {
            fontSize: '11px',
            color: '#ffd54f',
            backgroundColor: '#000000aa',
            padding: { x: 5, y: 3 },
        })
            .setOrigin(0.5, 1)
            .setDepth(60)
            .setVisible(false);
    }

    /**
     * Nudge a world-space label fully inside the map so edge stations
     * (the gate sits at x=881 of 944) don't run off the camera bounds.
     */
    private keepLabelOnMap(label: Phaser.GameObjects.Text, margin = 4): void {
        if (!this.mapWidthPx) return;
        const halfW = label.displayWidth / 2;
        label.x = Phaser.Math.Clamp(label.x, halfW + margin, this.mapWidthPx - halfW - margin);
        // Origin (0.5, 1): y is the label's bottom edge
        label.y = Phaser.Math.Clamp(
            label.y,
            label.displayHeight + margin,
            this.mapHeightPx - margin,
        );
    }

    private updateStationPrompt(): void {
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;

        let nearest: HubStation | null = null;
        let nearestDist = STATION_RADIUS;
        for (const station of this.stations) {
            const dist = Phaser.Math.Distance.Between(sprite.x, sprite.y, station.x, station.y);
            if (dist < nearestDist) {
                nearest = station;
                nearestDist = dist;
            }
        }
        this.nearestStation = nearest;

        if (nearest) {
            this.interactPrompt
                .setText(`[E] ${nearest.label}`)
                .setPosition(sprite.x, sprite.y - 24)
                .setVisible(true);
            this.keepLabelOnMap(this.interactPrompt);
        } else {
            this.interactPrompt.setVisible(false);
        }
    }

    private interactWithNearestStation(): void {
        // cutsceneActive: Space/Enter advance dialogue, not stations
        if (!this.nearestStation || this.dialogBusy || this.cutsceneActive) return;
        if (this.dialogService.hasOpenDialogs()) return;
        void this.openStation(this.nearestStation.key);
    }

    private async openStation(key: StationKey): Promise<void> {
        switch (key) {
            case 'gate':
                await this.openDungeonSelect();
                return;
            case 'shop':
                this.openSimpleDialog(KecleonShopDialogComponent);
                return;
            case 'tmshop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'tms' });
                return;
            case 'bank':
                this.openSimpleDialog(PersianBankDialogComponent);
                return;
            case 'storage':
                this.openSimpleDialog(StorageDialogComponent);
                return;
            case 'team':
                this.openSimpleDialog(TeamManagementDialogComponent);
                return;
            case 'board':
                this.openSimpleDialog(BulletinBoardDialogComponent);
                return;
            case 'quiz':
                this.openQuizTent();
                return;
            case 'party':
                this.openSimpleDialog(PartyDialogComponent);
                return;
            case 'spring':
                this.openSimpleDialog(LuminousSpringDialogComponent);
                return;
        }
    }

    private openSimpleDialog(
        component: Parameters<DialogService['open']>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        ref.closed.subscribe(() => (this.dialogBusy = false));
    }

    /** Quiz tent (doc 08 §6): retakes add starters, never wipe progress. */
    private openQuizTent(): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open<ConfirmDialogComponent, ConfirmData>(
            ConfirmDialogComponent,
            {
                data: {
                    title: 'Quiz Tent',
                    body: 'Retake the personality quiz? The result joins your roster as a new starter — your progress is never reset.',
                    confirmLabel: 'Take the quiz',
                    cancelLabel: 'Not now',
                },
            },
        );
        ref.closed.subscribe(async confirmed => {
            this.dialogBusy = false;
            if (!confirmed) return;
            const key = await this.addInjectableSceneIfNotExists(
                Scenes.PersonalityQuiz,
                PersonalityQuizScene,
            );
            this.scene.transition({ target: key, duration: 0, moveAbove: true, remove: false });
        });
    }

    private async waitForPlayerInitialization(): Promise<void> {
        // Poll until sprite is ready (max 5 seconds)
        const maxWait = 5000;
        const pollInterval = 50;
        let waited = 0;

        while (!this.player?.sprite && waited < maxWait) {
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            waited += pollInterval;
        }

        if (!this.player?.sprite) {
            throw new Error('Player sprite failed to initialize');
        }
    }

    private createColliders(map: Phaser.Tilemaps.Tilemap) {
        const obstaclesLayer = map.getObjectLayer('obstacles');

        if (obstaclesLayer && obstaclesLayer.objects) {
            this.obstacles = this.physics.add.staticGroup();

            const debugGraphics = isDevMode() ? this.add.graphics().setAlpha(0.75) : null;

            obstaclesLayer.objects.forEach((object: Phaser.Types.Tilemaps.TiledObject) => {
                let collider: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle;

                if (object.ellipse) {
                    const radius = object.width ? object.width / 2 : 32;

                    collider = this.add.circle(
                        object.x! + radius,
                        object.y! + radius,
                        radius,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);

                    const body = collider.body as Phaser.Physics.Arcade.StaticBody;
                    body.setCircle(radius);
                } else {
                    collider = this.add.rectangle(
                        object.x! + (object.width ?? 0) / 2,
                        object.y! + (object.height ?? 0) / 2,
                        object.width!,
                        object.height!,
                        0xff0000,
                        isDevMode() ? 0 : 0,
                    );

                    this.physics.add.existing(collider, true);
                }

                this.obstacles.add(collider);

                if (debugGraphics) {
                    debugGraphics.lineStyle(2, 0x00ff00, 1); // Green outline
                    if (collider instanceof Phaser.GameObjects.Arc) {
                        const ellipse = new Phaser.Geom.Ellipse(
                            collider.x,
                            collider.y,
                            collider.radius * 2,
                            collider.radius * 2,
                        );
                        debugGraphics.strokeEllipseShape(ellipse);
                    } else if (collider instanceof Phaser.GameObjects.Rectangle) {
                        const geomRect = new Phaser.Geom.Rectangle(
                            collider.x - collider.width / 2,
                            collider.y - collider.height / 2,
                            collider.width,
                            collider.height,
                        );
                        debugGraphics.strokeRectShape(geomRect);
                    }
                }
            });

            // Add collision between player and obstacles
            if (this.player?.sprite) {
                this.physics.add.collider(this.player.sprite, this.obstacles, () => {
                    console.info('Collision detected');
                });
            }
        } else {
            console.warn('No obstacles layer found or it contains no objects.');
        }
    }

    private setupCamera() {
        this.camera = this.cameras.main;
        this.camera.setBounds(0, 0, this.background.width, this.background.height);

        // The lerp follow needs the sprite to move smoothly PER RENDER FRAME:
        // with the default fixed 60Hz physics step, any refresh rate ≠ 60fps
        // packs 0/1/2 steps into a rendered frame (uneven walk deltas) while
        // the lerped camera glides through the average — the followed sprite
        // visibly oscillates a few px back/forth whenever the camera moves.
        // Variable step makes walk deltas uniform at any refresh rate; hub
        // physics is just walking + static colliders, nothing needs the
        // determinism of a fixed step.
        this.physics.world.fixedStep = false;

        if (this.player?.sprite) {
            this.camera.startFollow(this.player.sprite, true, 0.1, 0.1);
            // Tight PMD-style framing on the leader. Integer zoom: every
            // texel maps to exactly 4 screen px, so sprites stay uniform
            // and roundPixels never steps unevenly (fractional zooms did).
            this.camera.setZoom(4);
            this.camera.roundPixels = true;
        }
    }

    private setupDevControls() {
        // Coordinate picker for placing cutscene actors/waypoints: click
        // anywhere to log that spot's world coords (StagePoint units) plus
        // the player's exact position — copy the numbers straight into
        // storyWaypoint offsets or StagePoints.
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            const p = this.player?.sprite;
            console.info(
                `[Hub dev] click { x: ${Math.round(pointer.worldX)}, y: ${Math.round(pointer.worldY)} }` +
                    (p ? ` | player { x: ${Math.round(p.x)}, y: ${Math.round(p.y)} }` : ''),
            );
        });

        // Zoom tuning only — brackets, NOT Q/E (E interacts) and no arrow-key
        // camera scroll (arrows move the player; scrolling fought the follow)
        const zoomInKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.CLOSED_BRACKET,
        );
        const zoomOutKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.OPEN_BRACKET,
        );

        this.events.on('update', () => {
            if (zoomInKey && Phaser.Input.Keyboard.JustDown(zoomInKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom + 0.1, 0.5, 5);
            }
            if (zoomOutKey && Phaser.Input.Keyboard.JustDown(zoomOutKey)) {
                this.camera.zoom = Phaser.Math.Clamp(this.camera.zoom - 0.1, 0.5, 5);
            }
        });
    }

    protected override onShutdown(): void {
        this.session.onRunStart = undefined;
        this.destroyHubGhosts();
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
    }

    private selectOpen = false;

    private async openDungeonSelect(): Promise<void> {
        if (this.selectOpen || this.cutsceneActive || this.dialogService.hasOpenDialogs()) return;
        this.selectOpen = true;
        await this.progress.whenLoaded();
        const ref = this.dialogService.open<DungeonSelectDialogComponent>(
            DungeonSelectDialogComponent,
        );
        ref.closed.subscribe(result => {
            this.selectOpen = false;
            const def = result as DungeonDef | undefined;
            if (def?.id === PIT_ID) {
                void this.launchPit();
            } else if (def) {
                void this.launchRun(def);
            }
        });
    }

    /**
     * Follow a teammate's shared-seed run — same launch rules as solo, but
     * every sit-out is VISIBLE (a silently stranded teammate reads as a
     * broken party) and any open dialog is closed before the handoff (a
     * stray dialog would gate input over the dungeon).
     */
    private async followPartyRun(payload: {
        dungeonId: string;
        runSeed: number;
    }): Promise<void> {
        const dungeonName =
            payload.dungeonId === PIT_ID
                ? PIT_NAME
                : (getDungeonById(payload.dungeonId)?.displayName ?? payload.dungeonId);

        // Our team is down awaiting rescue: story follows are blocked, and
        // the pit follow is fine (copies never touch the collapsed team).
        if (payload.dungeonId !== PIT_ID && (await this.pendingSosState())) {
            this.dialogService.closeAll();
            await this.sayStory([
                `Your teammate set out for ${dungeonName} — but your team is still awaiting rescue.`,
                'You stay behind until they are safe (the pit is always open).',
            ]);
            return;
        }

        // A parked run in the teammate's dungeon (pit included) would be
        // clobbered by the shared-seed run's first quicksave. Let the
        // player choose: send its loot home and follow, or stay behind.
        const parked = (await this.db.listRunStates()).find(
            s => s.dungeonId === payload.dungeonId,
        );
        if (parked) {
            this.dialogService.closeAll();
            const follow = await this.confirm({
                title: `Follow into ${dungeonName}?`,
                body:
                    `You have a parked expedition there (B${parked.floorNumber}F). ` +
                    'Following sends its carried items home to your bag first.',
                confirmLabel: 'Send items home & follow',
                cancelLabel: 'Stay behind',
            });
            if (!follow) return;
            await this.mergeLootIntoBag(parked.inventory);
            await this.db.clearRunState(parked.dungeonId);
        }

        const def = payload.dungeonId === PIT_ID ? null : getDungeonById(payload.dungeonId);
        if (payload.dungeonId !== PIT_ID && !def) {
            console.warn('[Party] unknown dungeon in runStart payload', payload.dungeonId);
            return;
        }
        this.dialogService.closeAll();
        if (payload.dungeonId === PIT_ID) {
            this.run.startPitRun(payload.runSeed);
        } else {
            this.run.startRun(def!, payload.runSeed);
        }
        void this.changeScene();
    }

    /**
     * The SOS run keeping new story expeditions blocked (doc 05 §4): the
     * team is down in that dungeon until rescued or the job expires. The
     * pit is exempt — level-5 copies never touch the collapsed team.
     */
    private async pendingSosState(): Promise<PmdRunState | null> {
        const states = await this.db.listRunStates();
        return states.find(s => s.status === 'awaiting-rescue') ?? null;
    }

    /** Endless mode (pit-config): everyone descends as a level-5 copy. */
    private async launchPit(): Promise<void> {
        // A parked pit run would be clobbered by a fresh run's first
        // quicksave (same doc id) — resume it instead of losing its loot.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === PIT_ID);
        if (parked) {
            this.launchFrozenPit(parked);
            return;
        }
        this.run.startPitRun();
        if (this.session.isActive()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed());
        }
        void this.changeScene();
    }

    private async launchRun(def: DungeonDef): Promise<void> {
        const sos = await this.pendingSosState();
        if (sos) {
            const downIn =
                getDungeonById(sos.dungeonId)?.displayName ?? sos.dungeonId;
            await this.sayStory([
                `Your team is still down in ${downIn}, waiting for a rescue!`,
                'No new expeditions until they are safe — but the Pit of 104 Trials is always open.',
            ]);
            return;
        }
        // A parked expedition here would be clobbered by a fresh run's
        // first quicksave (same doc id) — resume it instead.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === def.id);
        if (parked) {
            await this.sayStory([
                `You already have an expedition waiting in ${def.displayName} — returning to it.`,
            ]);
            this.launchFrozenRun(def, parked);
            return;
        }
        // A claimed player-rescue replays the fallen team's exact seed
        // (doc 05 §4) so the rescuer walks the identical floors
        const rescueSeed = await this.claimedRescueSeed(def.id);
        this.run.startRun(def, rescueSeed ?? undefined);
        // Party sessions share the seed so everyone generates the
        // exact same floors (doc 10 §2)
        if (this.session.isActive()) {
            this.session.broadcastRunStart(def.id, this.run.runSeed());
        }
        void this.changeScene();
    }

    /** Seed of my claimed rescue job in this dungeon, if I carry its mission. */
    private async claimedRescueSeed(dungeonId: string): Promise<number | null> {
        const missions = await this.save.getMissions();
        const carriesRescueHere = missions.some(
            m =>
                m.status === 'accepted' &&
                rescueJobIdFrom(m.id) !== null &&
                (m.missionJson as unknown as Mission).dungeonId === dungeonId,
        );
        if (!carriesRescueHere) return null;
        const mine = await this.rescue.listMine();
        const job = mine.find(j => j.status === 'claimed' && j.dungeonId === dungeonId);
        if (!job) return null;
        const seed = Number(job.seed);
        return Number.isFinite(seed) ? seed | 0 : null;
    }

    async changeScene() {
        const nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.Dungeon, DungeonScene);
        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
