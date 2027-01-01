import Phaser from 'phaser';
import { inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_BGM } from '../../../shared/config/music-registry';
import { AppEvents } from '../../../shared/events';
import { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { shadowSizeOf } from '../../../shared/config/entity-shadow.config';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import { provideBadgeSheets } from '../../dungeon/lib/badges/badge-sheets';
import { ParticleLoaderService } from '../../dungeon/lib/particle/particle-loader.service';
import { playParticleEvent } from '../../dungeon/lib/particle/play-particle-event';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { ColosseumSim, colosseumTurnLimit, frontColumn } from '../lib/colosseum-sim';
import { openFormation, type FormationEdit } from '../lib/colosseum-formation';
import { FINAL_BOUT, ladderRowFor } from '../lib/colosseum-opponents';
import { armyPitFor } from '../lib/colosseum-army';
import type { ColosseumMatchup, ColosseumSide, ConsumableId, ConsumableUse } from '../lib/colosseum-types';
import { COLOSSEUM_CONSUMABLES, CONSUMABLE_IDS, orbReach } from '../lib/colosseum-consumables';
import { AssetService } from '../../../core/services/asset.service';
import { MusicService } from '../../../core/services/music/music.service';
import { MINIGAME_VISITS, type MinigameVisit } from '../../../core/services/play-numbers/minigame-visits';
import {
    ColosseumRunService,
    planBout,
    type ColosseumBoutPlan,
    type LiveBout,
} from '../services/colosseum-run.service';
import {
    ColosseumHudStore,
    type ColosseumWatch,
    type HopFighterView,
    type HopOrderChoice,
    type HopPickChoice,
    type ItemPouchChoice,
    type ItemTargetChoice,
    type ItemTargetView,
} from '../services/colosseum-hud.store';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { LogWriter, logRoster, type LogFighter } from '../ui/colosseum-log.model';
import { LogPacer } from '../ui/colosseum-log-pacer';
import { topDamage } from '../ui/colosseum-top-damage';
import {
    hopAimHits,
    hopFrontier,
    hopMoveChoices,
    hopPilot,
    inputFrontier,
    orderFor,
    type HopMoveChoice,
    type HopOrder,
} from '../lib/colosseum-hop-in';
import type { EntityAction } from '../../dungeon/lib/turn-system/entity-types';
import { ColosseumPlacementStore } from '../services/colosseum-placement.store';
import { Colosseum3dViewService } from '../services/colosseum-3d-view.service';
import { ColosseumRenownService } from '../services/colosseum-renown.service';
import { ColosseumSpeedService } from '../services/colosseum-speed.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { hudRoom } from './colosseum-hud-room';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import {
    ColosseumPresenter,
    SIDE_COLOURS,
    planSource,
    westSideOf,
    type BoutStaging,
    type ColosseumSpeed,
    type PresenterFrameStats,
    type TurnSource,
} from './colosseum-presenter';
import type { PresenterMoment } from './colosseum-presenter';
import { ColosseumCrowd, CROWD_EMOTES, FANS_OF, type CrowdSheet } from './colosseum-crowd';
import { CROWD_SPECIES, crowdCast, crowdSeats, crowdSeed, crowdSheetKey, type CrowdPlan, type CrowdSheetNeed } from './colosseum-crowd-plan';
import { PMD_DIRECTIONS, deltaToDir } from '../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../shared/types/grid';
import {
    APRON,
    STAND_FACING,
    TILE,
    arenaLayout,
    championFrame,
    fitCamera,
    type ArenaLayout,
    type PropPlacement,
    type Stand,
} from './colosseum-layout';
import { ARENA_DARK, paintArena } from './colosseum-arena-paint';
import { renownFans, renownPropTint, renownWallFlags } from './colosseum-renown-looks';
import type { DegradeTier } from './colosseum-degrade';
import { freezeSceneClock } from './colosseum-pause';

/** The ladder row the Final is fought on: the presentation's "big night" (crowd, cheer, title). */
const FINAL_ROW = ladderRowFor(FINAL_BOUT);

/** The army's side: Red, always at the west gate (doc 64 v2 §0). */
const ARMY = 'red' as const satisfies ColosseumSide;

/**
 * What the sand shows between bouts, as a key: the opponent's row and the
 * army as it now stands, so a recruit re-stages the line-up.
 */
function stagedKey(matchup: ColosseumMatchup): string {
    return `${matchup.id}|${matchup.red.map(f => `${f.species}:${f.level}`).join(',')}`;
}

/**
 * Marowak's Colosseum (doc 64 v2): a solo army run over a pit.
 *
 * The arena is built from SHIPPED pieces, never boxes: the
 * ground is painted (`colosseum-arena-paint.ts`: a packed-earth pit with
 * its markings, the paved apron, the pit wall, six stone tiers, the rim and
 * the dark outside), the crowd is real PMD sprites — hundreds of
 * them, one GPU layer a stand, so a full bowl costs a few draws a frame
 * (`ColosseumCrowd`) — and the dressing is CDN objects: braziers, torches,
 * rim flags, team banners, gate statues, the gong and its drums, with
 * Marowak and Hitmonchan hosting beside it. Phase 2's PixelLab arena
 * replaces the walls, the paint and the props; the presenter and the HUD
 * seam stay.
 *
 * Every step goes through `ColosseumRunService` (one save transaction
 * each); this scene keeps the sand in step with the receipt and plays the
 * sealed bout through `ColosseumPresenter`. Between bouts the HUD owns the
 * picks (start, recruit, Spoils, stall); the scene's own
 * part is the next bout: the reveal, the placement and the bout itself.
 * The army is Red and always stands west.
 */

export interface ColosseumSceneData {
    /** Scene key to return to. Defaults to the Guild Grounds. */
    from?: string;
}

/** The crowd loads its Idle sheets only (the species and the guests: `colosseum-crowd-plan.ts`). */
const CROWD_ANIMATIONS = ['Idle'] as const;

/** The hosts on the north apron: Marowak by the gong, Hitmonchan calling the gates. */
export const HOSTS = ['Marowak', 'Hitmonchan'] as const;

/** The ring texture and the darkness outside the bowl. */
const DARK_HEX = `#${ARENA_DARK.map(c => c.toString(16).padStart(2, '0')).join('')}`;

/** The gong's sound: the dungeon's own Heal Bell, the one bell in the game's sounds. */
const GONG_SFX = 'DUN_Heal_Bell';

/** The scoreboard's fastest redraw while hits land (ms). */
const SCORE_FLUSH_MS = 80;

const DEPTH = {
    paint: 2,
    lines: 3,
    glow: 5,
    crowd: 20,
    prop: 30,
    host: 40,
    /** The placement grid: over the sand and its lines, under every fighter. */
    grid: 8,
    /** The placement cursor: over the fighters, so a body never hides it. */
    cursor: 190,
} as const;

/** The placement cursor's colours: gold on a dark keyline, readable on any sand. */
const CURSOR_GOLD = 0xf8d030;
const CURSOR_KEYLINE = 0x101828;

/** How a bout ended, from the presenter: its end event. */
type BoutEnd = NonNullable<Awaited<ReturnType<ColosseumPresenter['play']>>>;

interface HostBody {
    driver: PMDAnimationDriver;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
}

export class ColosseumScene extends BaseScene {
    private readonly runService = inject(ColosseumRunService);
    private readonly visits = inject(MINIGAME_VISITS);
    /** This stay in the arena, for the player numbers. A bout of the run is a round; an exhibition is none. */
    private playVisit: MinigameVisit | null = null;
    private readonly renown = inject(ColosseumRenownService);
    private readonly hud = inject(ColosseumHudStore);
    private readonly placement = inject(ColosseumPlacementStore);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly particleLoader = inject(ParticleLoaderService);
    private readonly sheetLoader = inject(SheetLoaderService);
    private readonly assets = inject(AssetService);
    private readonly music = inject(MusicService);
    private readonly trans = inject(TranslationService);
    private readonly battleSfx = inject(BattleSfxService);
    /** colo3d lane: the 3D view mirrors this scene while it is up. */
    private readonly view3d = inject(Colosseum3dViewService);
    private detach3d: (() => void) | null = null;
    private readonly speedChoice = inject(ColosseumSpeedService);
    private readonly touchDevice = inject(TouchDeviceService);

    private returnTo: string = Scenes.DistrictNorth;
    private visitId = 0;
    private reducedMotion = false;
    private layout: ArenaLayout | null = null;
    private propObjects: Phaser.GameObjects.GameObject[] = [];
    private gong: Phaser.GameObjects.Image | null = null;
    private paint: Phaser.GameObjects.Image | null = null;
    /** The painted ground's texture, freed with it (`dropGround`). */
    private groundKey: string | null = null;
    private startLines: Phaser.GameObjects.Image[] = [];
    /** The crowd sheets in hand, by `crowdSheetKey` (a species in a coat), and the manager that holds each. */
    private readonly crowdSheets = new Map<string, CrowdSheet & { manager: PokemonSpriteManager }>();
    /** The sheets the latest cast wears, by `crowdSheetKey`: the ones `freeLeftSheets` keeps. */
    private crowdWanted: ReadonlySet<string> = new Set();
    /** Sheets that failed to load this visit: never asked for again. */
    private readonly crowdSheetsFailed = new Set<string>();
    /** The bout the stands are cast for (null: none staged yet, cast from the pit). */
    private crowdBout: { id: string | null; finale: boolean } = { id: null, finale: false };
    /** The starter's fans the stands were last cast with, by `crowdSheetKey` (null: none). */
    private crowdFans: string | null = null;
    /** Bumped by every cast, so a slower load never seats a stale one. */
    private crowdCastSeq = 0;
    /** The stands, one image per body (`ColosseumCrowd`). */
    private crowd: ColosseumCrowd | null = null;
    private hosts: HostBody[] = [];
    /** The hosts' sheets, from their arrival: `hosts` waits for both. */
    private readonly hostSheets = new Set<PokemonSpriteManager>();
    /** The action camera's current zoom step and when it last changed. */
    private actionZoom = 0;
    private actionZoomAt = 0;
    private presenter: ColosseumPresenter | null = null;
    /** What the sand shows between bouts: the army against the next opponent (`stagedKey`). */
    private stagedKey: string | null = null;
    private boutRunning = false;
    /** What bouts play at: the player's pick, read at each visit (`onCreate`). */
    private speed: ColosseumSpeed = BALANCE.colosseumPresenter.soloSpeed as ColosseumSpeed;
    private forcedTier: DegradeTier | null = null;
    private unbindHud: (() => void) | null = null;
    private lastFrameStats: PresenterFrameStats | null = null;
    private syncing: Promise<void> = Promise.resolve();
    /** Ends the hold on the winners now (a press, or the arena being left); null while there is none. */
    private cutHold: (() => void) | null = null;
    /** The hop-in prompt the bout is paused on: its resolver, its choices and (an order) its aim. */
    private hopWait: {
        resolve: (choice: HopOrderChoice | HopPickChoice) => void;
        choices: HopMoveChoice[];
        aim?: (move: number, dir: Direction8) => string[];
    } | null = null;
    /** The item prompt the bout is paused on (doc 64 §4.3 S5), and the orb's centre per target. */
    private itemWait: {
        resolve: (choice: ItemPouchChoice | ItemTargetChoice) => void;
        /** An orb's target: the tile its square centres on, by the fighter picked. */
        squares?: ReadonlyMap<string, { x: number; y: number }>;
    } | null = null;
    /** A use asked for at the next turn boundary (the item key, the Items button, or the bell's toggle). */
    private pendingItem = false;
    /** The placement's "Use an item at the bell": the next sealed bout opens on the item panel. */
    private itemAtBell = false;
    /** The placement phase's drawing: the area, then the cursor on top. */
    private placeGrid: Phaser.GameObjects.Graphics | null = null;
    private placeCursor: Phaser.GameObjects.Graphics | null = null;
    private drawnEdit: FormationEdit | null = null;
    /** The staged line-up: fighter ids per side, in matchup order. */
    private stagedIds: Record<ColosseumSide, string[]> = { red: [], blue: [] };
    /** The bout's playback is paused (`setPaused`), and the thaw for what it froze. */
    private paused = false;
    private thaw: (() => void) | null = null;
    /** The tab went hidden: pause a bout, so it waits for the player's return. */
    private readonly onVisibility = (): void => {
        if (document.hidden) this.setPaused(true);
    };

    constructor() {
        super(Scenes.Colosseum);
    }

    protected override onInit(data?: object): void {
        const from = (data as ColosseumSceneData | undefined)?.from;
        this.returnTo = from && from !== Scenes.Colosseum ? from : Scenes.DistrictNorth;
    }

    protected override onPreload(): void {
        this.particleLoader.preloadManifest(this);
        this.sheetLoader.preloadManifests(this);
        const keys = new Set<string>(arenaLayout(16, 10).props.map(p => p.key));
        keys.add('Festival_Koi_Flag.None');
        for (const key of keys) {
            if (!this.textures.exists(key)) this.load.image(key, this.assets.getAssetUrl(`objects/${key}.png`));
        }
        // The seeds' and orbs' own icons, which rise over the pit when one is used (doc 64 §4.3 S7).
        for (const id of CONSUMABLE_IDS) {
            const icon = COLOSSEUM_CONSUMABLES[id].icon;
            if (!this.textures.exists(icon)) this.load.image(icon, this.assets.getAssetUrl(`item/${icon}.png`));
        }
    }

    private visitActive(visit: number): boolean {
        return visit === this.visitId && this.scene.isActive();
    }

    protected override async onCreate(): Promise<void> {
        const visit = ++this.visitId;
        this.playVisit = this.visits.open('colosseum');
        this.reducedMotion = prefersReducedMotion();
        this.speed = this.speedChoice.choice();
        this.particleLoader.initFromCache(this);
        // The dungeon's status badges over fighters (`StatusBadgeRig`) read
        // their icon sheets through this scene-scoped handoff.
        this.sheetLoader.initFromCache(this);
        provideBadgeSheets(this, this.sheetLoader);
        this.cameras.main.setBackgroundColor(DARK_HEX);
        this.unbindHud = this.hud.bind({
            start: () => this.act(() => this.runService.start()),
            startDaily: () => this.act(() => this.runService.startDaily()),
            starter: index => this.act(() => this.runService.chooseStarter(index)),
            recruit: choice => this.act(() => this.runService.recruit(choice)),
            own: rosterId => this.act(() => this.runService.chooseOwn(rosterId)),
            spoils: (pick, replace) => this.act(() => this.runService.spoils(pick, replace)),
            buyStall: (pick, replace) => this.act(() => this.runService.buyStall(pick, replace)),
            spoilsPouch: replace => this.act(() => this.runService.spoilsPouchTake(replace)),
            buyStallStack: (pick, replace) => this.act(() => this.runService.buyStallStack(pick, replace)),
            leaveStall: () => this.act(() => this.runService.leaveStall()),
            toSand: () => this.toSand(),
            cashOut: () => this.act(() => this.runService.cashOut()),
            continueAfterSettle: () => {
                this.hud.setSettled(null);
                this.hud.setStage('ready');
                this.queueSync();
            },
            setSpeed: speed => {
                this.speedChoice.setChoice(speed);
                this.setSpeed(speed);
            },
            setPaused: paused => this.setPaused(paused),
            leave: () => this.leave(),
            skipHold: () => this.cutHold?.(),
            hopPick: choice => this.answerHop(choice),
            hopOrder: choice => this.answerHop(choice),
            hopToggle: () => this.toggleControl(),
            hopPreview: (marks, selected, aim) => {
                this.presenter?.setMarks(marks, selected);
                this.presenter?.setAim(aim ?? null);
            },
            hopAimHits: (move, dir) => this.hopWait?.aim?.(move, dir) ?? [],
            itemToggle: () => this.toggleItem(),
            itemPick: choice => this.answerItem(choice),
            itemTarget: choice => this.answerItem(choice),
            itemPreview: (marks, selected) => this.previewItem(marks, selected),
        });
        this.hud.setStage('loading');
        // The strikes' sounds, the dungeon's own (`emitStrikeSfx`).
        this.onBus(AppEvents.PLAY_BATTLE_SFX, data => {
            if (data.kind === 'use' && data.moveName) this.battleSfx.playMove(data.moveName);
            else if (data.kind === 'hit') this.battleSfx.playHit(data.effectiveness);
            else if (data.kind === 'miss') this.battleSfx.playMiss();
            else if (data.kind === 'critical') this.battleSfx.playCritical();
        });
        this.onBus(AppEvents.PLAY_PARTICLE, data => {
            const cam = this.cameras.main;
            void playParticleEvent(this, this.particleLoader, data, { x: cam.midPoint.x, y: cam.midPoint.y });
        });
        this.input.keyboard?.on('keydown-ESC', (event: KeyboardEvent) => {
            // Not the Escape that closed the Kit, the Log or a dialog, still
            // held: they stop that press, and its repeats come through here.
            if (event.repeat) return;
            // Escape in the placement phase is the placement's own Back.
            if (this.placement.edit()) return;
            if (!this.boutRunning && this.hud.stage() !== 'loading') this.leave();
        });
        this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
            const tile = this.placementTile(pointer);
            if (tile) this.placement.hover(tile);
        });
        this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
            const tile = this.placementTile(pointer);
            if (tile) this.placement.click(tile);
        });
        // Leaving: the next scene's entry sweeps every sheet but its own
        // (`unloadAllExcept`) while this one still updates for the frame the
        // transition takes, and an animation stepping onto a swept frame
        // throws inside Phaser's step. So the arena goes still and dark the
        // moment the transition starts (not paused: the transition itself
        // runs on this scene's update).
        this.events.once(Phaser.Scenes.Events.TRANSITION_OUT, () => {
            this.presenter?.stop();
            this.tweens.killAll();
            for (const child of this.children.list) {
                if (child instanceof Phaser.GameObjects.Sprite) child.anims.stop();
            }
            this.sys.setVisible(false);
        });
        this.music.play(COLOSSEUM_BGM, { loop: true, fadeInMs: 600 });
        document.addEventListener('visibilitychange', this.onVisibility);

        await this.runService.enter();
        if (!this.visitActive(visit)) return;
        const next = this.runService.nextOpponent();
        const pit = this.runService.nextMatchup()?.pit ?? (next ? armyPitFor(next.bout) : this.pitFor(null));
        this.buildArena(pit.w, pit.h);
        this.presenter = this.makePresenter();
        // colo3d lane: offer this scene to the 2D/3D toggle.
        this.detach3d = this.view3d.attachScene({
            scene: this,
            layout: () => this.layout,
            fighter: id => this.presenter?.fighterView(id) ?? null,
            aim: () => this.presenter?.aimTileAt() ?? null,
            cheer: stand => this.crowd?.cheerWave(stand) ?? null,
            // The plan seated for the pit on show: none while the stands
            // still hold another pit's (`Colosseum3dStands` builds it as it
            // arrives).
            crowd: () => (this.seatedLayout === this.layout ? (this.crowd?.plan ?? null) : null),
            paused: () => this.paused,
        });
        void this.spawnCrowd(visit);
        this.hud.setStage('ready');
        // Ready to play: lift the loading curtain HERE, not when onCreate
        // settles. `sync()` plays a resumed bout to its end, and the curtain
        // held over it is what reverted #1172 (colosseum-reload).
        void this.liftCurtain();
        await this.sync();
    }

    protected override onUpdate(time: number, delta: number): void {
        this.presenter?.update(time, delta);
        this.crowd?.setCalm(this.presenter?.tier === 'low');
        // Paused, the stands hold still with the sand.
        if (!this.paused) this.crowd?.update(time);
        // A 30v30 lands a hit most frames: the scoreboard (DOM) redraws at
        // most every `SCORE_FLUSH_MS`, which is still the frame its hit
        // lands to the eye, and never a turn late.
        if (this.scoreDirty && time - this.scoreFlushedAt >= SCORE_FLUSH_MS) {
            this.scoreFlushedAt = time;
            this.flushScore();
        }
        this.refitOnViewChange();
        this.drawPlacement(time);
        if (this.onTheSand() && this.hud.stage() === 'watching') this.trackAction(time, delta);
    }

    protected override onShutdown(): void {
        this.playVisit?.close();
        this.playVisit = null;
        // The scene's clock has stopped, so the hold's timer never fires now.
        this.cutHold?.();
        this.cutHold = null;
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.setPaused(false);
        this.detach3d?.();
        this.detach3d = null;
        this.placement.close(null);
        this.placeGrid = null;
        this.placeCursor = null;
        this.drawnEdit = null;
        this.presenter?.stop();
        this.presenter?.destroy();
        this.presenter = null;
        this.propObjects = [];
        this.dropGround();
        this.startLines = [];
        this.crowdSheets.clear();
        this.crowdWanted = new Set();
        this.hostSheets.clear();
        this.crowdSheetsFailed.clear();
        this.crowdBout = { id: null, finale: false };
        this.crowdFans = null;
        this.crowdCastSeq++;
        this.seatedLayout = null;
        this.crowd?.destroy();
        this.crowd = null;
        this.hosts = [];
        this.layout = null;
        this.stagedKey = null;
        this.boutRunning = false;
        this.hopWait = null;
        this.itemWait = null;
        this.pendingItem = false;
        this.itemAtBell = false;
        this.unbindHud?.();
        this.unbindHud = null;
    }

    // ─── The arena ─────────────────────────────────────────────────────────

    private pitFor(matchup: Pick<ColosseumMatchup, 'pit'> | null): { w: number; h: number } {
        return matchup ? matchup.pit : armyPitFor(0);
    }

    private buildArena(pitW: number, pitH: number): void {
        if (this.layout && this.layout.pit.w === pitW && this.layout.pit.h === pitH) return;
        this.layout = arenaLayout(pitW, pitH);
        this.paintGround(this.layout);
        this.placeProps([...this.layout.props, ...renownWallFlags(this.renown.openLooks().includes('flags'), this.layout)]);
        this.stampCrowd();
        this.placeHosts();
        this.frameCamera(false);
    }

    /** Take the painted ground down and free its texture (2.7 to 4.2 MiB a pit size, and as much again in its canvas). */
    private dropGround(): void {
        this.paint?.destroy();
        this.paint = null;
        if (this.groundKey && this.textures.exists(this.groundKey)) this.textures.remove(this.groundKey);
        this.groundKey = null;
    }

    /** The painted ground of the pit on show, painted when the pit changes. */
    private paintGround(layout: ArenaLayout): void {
        this.dropGround();
        for (const line of this.startLines) line.destroy();
        const key = `colosseum-ground-${layout.pit.w}x${layout.pit.h}`;
        this.groundKey = key;
        if (!this.textures.exists(key)) {
            const art = paintArena(layout);
            const canvas = this.textures.createCanvas(key, art.width, art.height)!;
            canvas.getContext().putImageData(new ImageData(art.data, art.width, art.height), 0, 0);
            canvas.refresh();
            canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        this.paint = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(DEPTH.paint);
        // The start lines: chalk-white strips, tinted for whichever side the
        // sealed seed sends out of that gate (`setStartLines`).
        const lineKey = 'colosseum-start-line';
        if (!this.textures.exists(lineKey)) {
            const g = this.make.graphics({ x: 0, y: 0 }, false);
            g.fillStyle(0xffffff, 0.9);
            g.fillRect(0, 0, 4, 64);
            g.fillStyle(0xffffff, 0.45);
            g.fillRect(4, 0, 1, 64);
            g.generateTexture(lineKey, 5, 64);
            g.destroy();
        }
        const { pit } = layout;
        const h = (pit.h - 1) * TILE;
        const y = pit.y * TILE + TILE / 2;
        // On each side's front line (its edge facing the centre), so the
        // chalk shows exactly where the two lines face off.
        this.startLines = [frontColumn(pit, 'red') + 1, frontColumn(pit, 'blue')].map(col =>
            this.add
                .image((pit.x + col) * TILE, y, lineKey)
                .setOrigin(0.5, 0)
                .setDisplaySize(4, h)
                .setDepth(DEPTH.lines)
                .setAlpha(0.85),
        );
        this.setStartLines(true);
    }

    /** Tint the start lines: Red's at the gate Red walks out of. */
    private setStartLines(redWest: boolean): void {
        const [west, east] = this.startLines;
        west?.setTint(redWest ? SIDE_COLOURS.red.ring : SIDE_COLOURS.blue.ring);
        east?.setTint(redWest ? SIDE_COLOURS.blue.ring : SIDE_COLOURS.red.ring);
    }

    /** The start lines and the HUD's left/right order, from the one read of the field. */
    private startLinesFor(plan: BoutStaging): void {
        const west = westSideOf(plan);
        this.setStartLines(west === 'red');
        this.hud.setWest(west);
    }

    private placeProps(props: readonly PropPlacement[]): void {
        for (const o of this.propObjects) o.destroy();
        this.propObjects = [];
        this.gong = null;
        const flags = this.renown.flags();
        let phase = 0;
        for (const p of props) {
            if (!this.textures.exists(p.key)) continue;
            const img = this.add.image(p.x, p.y, p.key).setOrigin(0.5, 1).setDepth(DEPTH.prop + p.y / 10_000);
            const tint = renownPropTint(p, flags);
            if (tint !== undefined) img.setTint(tint);
            if (p.flipX) img.setFlipX(true);
            this.propObjects.push(img);
            if (p.role === 'gong') this.gong = img;
            phase += 0.37;
            if (this.reducedMotion) continue;
            if (p.role === 'flag' || p.role === 'banner') {
                // Cloth flutters (a width pulse, never a rotation: a rotated
                // pixel-art quad tears where its snapped corners split it).
                // Neighbours never move together (the square's decor rule).
                this.tweens.add({
                    targets: img,
                    scaleX: { from: 1, to: p.role === 'flag' ? 0.86 : 0.93 },
                    duration: 1400 + ((phase * 997) % 600),
                    yoyo: true,
                    repeat: -1,
                    ease: 'Sine.easeInOut',
                    delay: (phase * 431) % 900,
                });
            }
            if (p.role === 'torch' || p.role === 'brazier' || p.role === 'lantern') {
                const glow = this.add
                    .image(p.x, p.y - (p.role === 'torch' ? 34 : p.role === 'brazier' ? 14 : 20), this.glowTexture())
                    .setBlendMode(Phaser.BlendModes.ADD)
                    .setDepth(DEPTH.glow)
                    .setScale(p.role === 'brazier' ? 1.6 : 0.9)
                    .setAlpha(0.55)
                    .setTint(p.role === 'lantern' ? 0xffd9a0 : 0xffa040);
                this.propObjects.push(glow);
                this.tweens.add({
                    targets: glow,
                    alpha: { from: 0.4, to: 0.7 },
                    scale: { from: glow.scale * 0.92, to: glow.scale * 1.08 },
                    duration: 260 + ((phase * 613) % 220),
                    yoyo: true,
                    repeat: -1,
                    ease: 'Sine.easeInOut',
                });
            }
        }
    }

    /** A soft radial light, generated once (the lamp-light layer's look). */
    private glowTexture(): string {
        const key = 'colosseum-glow';
        if (this.textures.exists(key)) return key;
        const size = 64;
        const canvas = this.textures.createCanvas(key, size, size);
        const ctx = canvas!.getContext();
        const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.9)');
        grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        canvas!.refresh();
        return key;
    }

    // ─── The crowd ─────────────────────────────────────────────────────────

    /** Load the hosts' sheets once a visit (the stands load their own: `castCrowd`). */
    private async spawnCrowd(visit: number): Promise<void> {
        const hosts = await Promise.all(
            HOSTS.map(async species => {
                const manager = await this.loadCrowdSheet(species);
                if (manager && this.visitActive(visit)) this.hostSheets.add(manager);
                return manager;
            }),
        );
        if (!this.visitActive(visit)) return;
        this.hosts = [];
        for (const manager of hosts) {
            if (!manager) continue;
            const driver = new PMDAnimationDriver(this, manager, undefined, 'intended-only');
            const { sprite, shadow } = driver.initSprites(0, 0);
            driver.ensureAnimations();
            this.hosts.push({ driver, sprite, shadow });
        }
        this.placeHosts();
    }

    private async loadCrowdSheet(species: string, shiny = false): Promise<PokemonSpriteManager | null> {
        try {
            const info = getPMDSpriteInfo(species);
            return (await this.pokemonLoader.loadPokemon(this, info.spriteId, species, { animations: CROWD_ANIMATIONS, ...(shiny ? { shiny } : {}) })) ?? null;
        } catch {
            return null;
        }
    }

    /** Load every crowd sheet `needs` names that this visit has not loaded (or failed) yet. */
    private async loadCrowdSheets(needs: readonly CrowdSheetNeed[]): Promise<void> {
        const missing = needs.filter(n => !this.crowdSheets.has(crowdSheetKey(n)) && !this.crowdSheetsFailed.has(crowdSheetKey(n)));
        await Promise.all(
            missing.map(async need => {
                const manager = await this.loadCrowdSheet(need.species, need.shiny);
                const atlas = manager?.getAnimTextureKey('Idle');
                if (manager && atlas && this.textures.exists(atlas)) this.crowdSheets.set(crowdSheetKey(need), { atlas, manager, shadow: shadowSizeOf(manager.getPokemonId(), manager.getCurrentVariantId()) });
                else this.crowdSheetsFailed.add(crowdSheetKey(need));
            }),
        );
    }

    /**
     * Give back the sheets the arena is done with: the last bout's fighters
     * and the guests who left the stands. Called as each staging asks for
     * its own (`PresenterDeps.freeLeftSheets`), after `beginStretch`. The
     * hosts' and the seated crowd's are loaded once and not asked for again,
     * so they are named here.
     *
     * `unloadAllExcept` never touches a running scene, so a visit kept every
     * fighter it ever staged: 230 MiB on entry and 1,986 after nine bouts
     * (Sentry PMD-ONLINE-HA, Safari ending the tab;
     * `e2e/perf/colosseum-memory.spec.ts`).
     */
    private freeLeftSheets(): void {
        const keep = new Set(this.hostSheets);
        for (const [key, sheet] of this.crowdSheets) {
            if (this.crowdWanted.has(key)) keep.add(sheet.manager);
            else this.crowdSheets.delete(key);
        }
        this.pokemonLoader.sweepStretch(this, keep);
    }

    /**
     * A bout is staged: its crowd (its shinies, its legends) takes the
     * stands. Called before `ensurePit`, so a new pit is seated for this
     * bout from the start rather than for the pit and then again. Two runs
     * can meet the same opponent, so a new starter's fans are asked too.
     */
    private castCrowdFor(matchup: ColosseumMatchup): void {
        const fans = this.starterFans();
        if (this.crowdBout.id === matchup.id && this.crowdFans === (fans && crowdSheetKey(fans))) return;
        this.crowdBout = { id: matchup.id, finale: matchup.bout >= FINAL_ROW };
        const pit = this.layout?.pit;
        if (pit && pit.w === matchup.pit.w && pit.h === matchup.pit.h) this.stampCrowd();
    }

    /**
     * Fill the stands for this pit and bout (`crowdSeats` then `crowdCast`):
     * the sheets the cast wears are loaded first, then every body is seated
     * at once (`ColosseumCrowd`), each on its own bob, hop or idle.
     */
    private stampCrowd(): void {
        void this.castCrowd().catch(this.crashReports.reportRejection('colosseum.crowd'));
    }

    /** The starter's fans to seat now (doc 64 §17.3): none with no live run, or with the look closed or off. */
    private starterFans(): CrowdSheetNeed | null {
        const r = this.runService.receipt();
        return renownFans(this.renown.fans(), r && !r.paid ? r.run.army : []);
    }

    private async castCrowd(): Promise<void> {
        const layout = this.layout;
        if (!layout) return;
        const seq = ++this.crowdCastSeq;
        const visit = this.visitId;
        const P = BALANCE.colosseumPresenter;
        const fans = this.starterFans();
        this.crowdFans = fans && crowdSheetKey(fans);
        const plan = crowdCast(crowdSeats(layout, P.crowdSpacingPx), crowdSeed(this.crowdBout.id, layout.pit), { finale: this.crowdBout.finale, fans });
        this.crowdWanted = new Set(plan.sheets.map(crowdSheetKey));
        const missing = plan.sheets.some(n => !this.crowdSheets.has(crowdSheetKey(n)) && !this.crowdSheetsFailed.has(crowdSheetKey(n)));
        // A new pit seats at once with what is loaded (a guest still loading
        // wears a fallback coat) rather than leave the old pit's seats
        // standing in the new bowl; the guests take their seats on arrival.
        if (!missing || this.seatedLayout !== layout) this.seatCrowd(plan, layout);
        if (!missing) return;
        await this.loadCrowdSheets(plan.sheets);
        if (!this.visitActive(visit) || seq !== this.crowdCastSeq || this.layout !== layout) return;
        this.seatCrowd(plan, layout);
    }

    /** The layout the stands were last seated for. */
    private seatedLayout: ArenaLayout | null = null;

    private seatCrowd(plan: CrowdPlan, layout: ArenaLayout): void {
        if (!CROWD_SPECIES.some(species => this.crowdSheets.has(crowdSheetKey({ species, shiny: false })))) return;
        const P = BALANCE.colosseumPresenter;
        this.seatedLayout = layout;
        this.crowd ??= new ColosseumCrowd(this, {
            reducedMotion: this.reducedMotion,
            depth: DEPTH.crowd,
            onScreen: (x, y) => this.onFreeScreen(x, y),
        });
        const facing = {
            north: PMD_DIRECTIONS.indexOf(STAND_FACING.north),
            south: PMD_DIRECTIONS.indexOf(STAND_FACING.south),
            west: PMD_DIRECTIONS.indexOf(STAND_FACING.west),
            east: PMD_DIRECTIONS.indexOf(STAND_FACING.east),
        };
        this.crowd.seat(plan, this.crowdSheets, facing, P.crowdRowShrink, P.crowdRowDim);
    }

    /** Marowak and Hitmonchan beside the gong, on the north apron. */
    private placeHosts(): void {
        const layout = this.layout;
        if (!layout) return;
        this.hosts.forEach((body, i) => {
            const spot = layout.hosts[i];
            if (!spot) return;
            body.sprite.setPosition(spot.x, spot.y - 10).setDepth(DEPTH.host + spot.y / 10_000);
            body.shadow.setPosition(spot.x, spot.y - 10).setDepth(DEPTH.host + spot.y / 10_000 - 0.00005);
            body.driver.setIdle('down');
        });
    }

    /**
     * The stands cheer, higher for a bigger moment: everyone (a ripple
     * round the bowl), one stand, or out from a point on the sand.
     */
    private cheer(share: number, stand?: Stand, atX?: number): void {
        this.crowd?.cheer(share, stand, atX);
        if (stand || atX !== undefined || this.reducedMotion || !this.layout) return;
        this.hosts.forEach((host, i) => {
            const spot = this.layout!.hosts[i];
            if (!host.sprite.active || !spot) return;
            this.tweens.add({ targets: host.sprite, y: spot.y - 15, duration: 140, yoyo: true, ease: 'Quad.easeOut' });
        });
    }

    /**
     * A moment on the sand, as it lands (`PresenterMoment`): a cheer that
     * ripples out from it, a gasp near a crit, a KO's fans gasping while
     * the other side's cheer, and emote bubbles on the big ones.
     */
    private onMoment(m: PresenterMoment): void {
        if (!this.crowd) return;
        switch (m.kind) {
            case 'hit':
                break;
            case 'super':
                this.cheer(0.35, undefined, m.x);
                this.crowd.emote(CROWD_EMOTES.super, m.x);
                break;
            case 'crit':
                this.crowd.gasp(undefined, m.x, 160);
                this.cheer(0.3, FANS_OF[m.side === 'red' ? 'blue' : 'red'], m.x);
                break;
            case 'ko': {
                const fallen = FANS_OF[m.side];
                const winners = FANS_OF[m.side === 'red' ? 'blue' : 'red'];
                this.crowd.gasp(fallen);
                this.cheer(0.55, winners, m.x);
                this.crowd.emote(CROWD_EMOTES.fallen, m.x, fallen);
                this.crowd.emote(CROWD_EMOTES.winners, m.x, winners);
                this.comebackCheck();
                break;
            }
        }
    }

    /**
     * A comeback: a side that once trailed by a quarter of the field (two
     * bodies at least) draws level or leads. Its fans go up once a bout.
     */
    private comebackCheck(): void {
        const s = this.presenter?.sideSummary();
        if (!s || !this.crowd || this.comebackShown) return;
        for (const side of ['red', 'blue'] as const) {
            const other = side === 'red' ? 'blue' : 'red';
            this.worstDeficit[side] = Math.max(this.worstDeficit[side], s[other].standing - s[side].standing);
            const big = Math.max(2, Math.ceil((s.red.total + s.blue.total) / 8));
            if (this.worstDeficit[side] >= big && s[side].standing >= s[other].standing && s[side].standing > 0) {
                this.comebackShown = true;
                this.cheer(1, FANS_OF[side]);
                this.crowd.emote(CROWD_EMOTES.comeback, this.cameras.main.midPoint.x, FANS_OF[side]);
            }
        }
    }

    private worstDeficit = { red: 0, blue: 0 };
    /** The scoreboard has a change to show this frame (`PlayHooks.onChange`). */
    private scoreDirty = false;
    private scoreFlushedAt = 0;
    private flushScore: () => void = () => {
        this.scoreDirty = false;
    };
    private comebackShown = false;

    // ─── Camera ────────────────────────────────────────────────────────────

    /**
     * Fit the camera: between bouts the pit, the apron and the front tiers
     * beside the run's panel; while a bout plays the pit and its apron under
     * the scoreboard (and from there the action camera closes in).
     */
    private frameCamera(animate: boolean): void {
        if (!this.layout) return;
        const stage = this.hud.stage();
        const fit = this.cameraFit(stage === 'watching' || stage === 'placing' ? stage : 'ready');
        this.actionZoom = fit.zoom;
        this.actionZoomAt = this.time.now;
        const cam = this.cameras.main;
        if (!animate || this.reducedMotion) {
            cam.setZoom(fit.zoom);
            cam.centerOn(fit.centerX, fit.centerY);
            return;
        }
        cam.zoomTo(fit.zoom, 500, 'Sine.easeInOut', true);
        cam.pan(fit.centerX, fit.centerY, 500, 'Sine.easeInOut', true);
    }

    /**
     * The live canvas: 1080 tall always, 1920 wide at 16:9 and wider on a
     * wider screen (`gameWidthForViewport`). The HUD reserves below are design px,
     * which equal canvas px at that one height, so they subtract from it.
     */
    private canvasSize(): { w: number; h: number } {
        const size = this.scale.gameSize;
        return { w: size.width, h: size.height };
    }

    /**
     * The screen the camera may use, in canvas px: under the top bar, above
     * the scoreboard while a bout plays (and above the hop-in's order panel
     * while the bout waits on it), and left of the right-hand panel whenever
     * one is up (the phase panel between bouts, the kit or the log, the
     * placement), and over the Champion screen. On a phone held upright the
     * panels are under the canvas.
     */
    private view(stage: 'ready' | 'watching' | 'placing'): { x: number; y: number; w: number; h: number } {
        return hudRoom(
            {
                stage: this.hud.champion() ? 'champion' : stage,
                panel: this.hud.panel() !== null,
                hop: this.hud.hop() !== null,
                upright: this.touchDevice.isPortraitTouch(),
                sideways: this.touchDevice.isPhoneSideways(),
            },
            this.canvasSize(),
        );
    }

    /** The camera is on the gong: the Champion screen is up, with no Kit or Log open over it. */
    private championShot(): boolean {
        return this.hud.champion() && this.hud.panel() === null;
    }

    /** A world point shows on screen, in the room the HUD leaves (canvas px as fractions of the canvas). */
    private onFreeScreen(x: number, y: number): boolean {
        const wv = this.cameras.main.worldView;
        if (wv.width <= 0 || wv.height <= 0) return false;
        const v = this.view(this.hud.stage() === 'watching' ? 'watching' : 'ready');
        const fx = (x - wv.x) / wv.width;
        const fy = (y - wv.y) / wv.height;
        const { w, h } = this.canvasSize();
        return fx >= v.x / w && fx <= (v.x + v.w) / w && fy >= v.y / h && fy <= (v.y + v.h) / h;
    }

    private watchView(): { x: number; y: number; w: number; h: number } {
        return this.view('watching');
    }

    /** The camera's room changed (a panel opened or closed, the phone turned): re-fit. */
    private viewKey = '';
    private refitOnViewChange(): void {
        const held = this.touchDevice.isPortraitTouch() ? 'upright' : this.touchDevice.isPhoneSideways() ? 'sideways' : '';
        const key = `${this.hud.stage()}:${this.hud.panel()}:${this.hud.hop() ? 1 : 0}:${held}`;
        if (key === this.viewKey) return;
        const first = this.viewKey === '';
        this.viewKey = key;
        const live = this.onTheSand();
        if (!first && this.layout && !live) this.frameCamera(true);
        // While a bout runs the action camera re-fits on its own next frame.
        if (live) this.actionZoomAt = 0;
    }

    /** The action camera's time: a bout is playing, or the arena holds on its winners. */
    private onTheSand(): boolean {
        return this.boutRunning || this.cutHold !== null;
    }

    private cameraFit(stage: 'ready' | 'watching' | 'placing'): { zoom: number; centerX: number; centerY: number } {
        const layout = this.layout!;
        // The pit and its apron, the hosts' row included (owner 2026-10-26:
        // "zoom in more"; the stands show at the edges, the fighters are the
        // subject). Between bouts a tile more, for the line-up at the gates;
        // while placing, the pit itself, beside the placement panel.
        const margin = stage === 'ready' ? APRON + 1 : APRON;
        const ground = this.championShot()
            ? championFrame(layout)
            : { x: layout.pit.x - margin, y: layout.pit.y - margin, w: layout.pit.w + margin * 2, h: layout.pit.h + margin * 2 };
        const world = { x: ground.x * TILE, y: ground.y * TILE, w: ground.w * TILE, h: ground.h * TILE };
        return fitCamera(world, this.view(stage), BALANCE.colosseumPresenter.zoomSteps, this.canvasSize());
    }

    /**
     * The action camera: frame the standing fighters (never the hosts out of
     * shot), stepping the zoom rarely — a zoom change re-rasters every
     * readable label — and panning smoothly every frame.
     */
    private trackAction(time: number, delta: number): void {
        const layout = this.layout;
        const box = this.presenter?.aliveBounds();
        if (!layout || !box || this.reducedMotion) return;
        const P = BALANCE.colosseumPresenter;
        const pitPx = { x0: layout.pit.x * TILE, y0: layout.pit.y * TILE, x1: (layout.pit.x + layout.pit.w) * TILE, y1: (layout.pit.y + layout.pit.h) * TILE };
        const hostsTop = (layout.pit.y - APRON - 1) * TILE;
        const padX = P.actionPadTiles * TILE;
        const padY = P.actionPadTiles * TILE;
        let x0 = Math.max(pitPx.x0 - TILE, box.x0 - padX);
        let x1 = Math.min(pitPx.x1 + TILE, box.x1 + padX);
        const minW = P.actionMinTiles.w * TILE;
        if (x1 - x0 < minW) {
            const mid = (x0 + x1) / 2;
            x0 = mid - minW / 2;
            x1 = mid + minW / 2;
        }
        const frame = (top: number) => {
            const y1 = Math.min(pitPx.y1 + TILE, Math.max(box.y1 + padY, top + P.actionMinTiles.h * TILE));
            return { x: x0, y: top, w: x1 - x0, h: y1 - top };
        };
        // The hosts stay in the frame unless keeping them would hold the
        // camera well back from a fight that has drawn in (a late Finale).
        const withHosts = frame(Math.min(hostsTop, box.y0 - padY));
        const actionOnly = frame(Math.max(pitPx.y0 - TILE, box.y0 - padY));
        const canvas = this.canvasSize();
        const hostsFit = fitCamera(withHosts, this.watchView(), P.zoomSteps, canvas);
        const actionFit = fitCamera(actionOnly, this.watchView(), P.zoomSteps, canvas);
        const keepHosts = hostsFit.zoom >= actionFit.zoom * P.actionHostsMinShare;
        const rect = keepHosts ? withHosts : actionOnly;
        const base = this.cameraFit('watching');
        const fit = keepHosts ? hostsFit : actionFit;
        const want = Math.max(base.zoom, Math.min(P.actionMaxZoom, fit.zoom));
        const cam = this.cameras.main;
        // Out at once (nobody leaves the frame); in only after a settle.
        if (want < this.actionZoom || (want > this.actionZoom && time - this.actionZoomAt > P.actionZoomHoldMs)) {
            this.actionZoom = want;
            this.actionZoomAt = time;
            cam.zoomTo(want, 450, 'Sine.easeInOut', true);
        }
        const target = fitCamera(rect, this.watchView(), [this.actionZoom], canvas);
        const k = Math.min(1, delta / 260);
        cam.centerOn(cam.midPoint.x + (target.centerX - cam.midPoint.x) * k, cam.midPoint.y + (target.centerY - cam.midPoint.y) * k);
    }

    // ─── The run ───────────────────────────────────────────────────────────

    private makePresenter(): ColosseumPresenter {
        const layout = this.layout!;
        const visit = this.visitId;
        return new ColosseumPresenter(
            this,
            { pokemonLoader: this.pokemonLoader, isActive: () => this.visitActive(visit), freeLeftSheets: () => this.freeLeftSheets() },
            {
                offset: { x: layout.pit.x, y: layout.pit.y },
                speed: this.speed,
                reducedMotion: this.reducedMotion,
                forcedTier: this.forcedTier,
                gates: { westX: 0, eastX: layout.gridW - 1, midY: layout.gateRows[1]! },
            },
        );
    }

    /** Rebuild the arena for a pit, re-seating the crowd and the presenter. */
    private ensurePit(pit: { w: number; h: number }): void {
        const changed = !this.layout || this.layout.pit.w !== pit.w || this.layout.pit.h !== pit.h;
        if (changed) {
            this.presenter?.destroy();
            this.buildArena(pit.w, pit.h);
            this.presenter = this.makePresenter();
            this.stagedKey = null;
        }
    }

    private act(step: () => Promise<boolean>): Promise<boolean> {
        return step().then(ok => {
            this.queueSync();
            return ok;
        });
    }

    private queueSync(): void {
        this.syncing = this.syncing.then(() => this.sync()).catch(this.crashReports.reportRejection('colosseum.sync'));
    }

    /** Bring the sand in line with the receipt: reveal the next bout, replay a sealed one, or rest. */
    private async sync(): Promise<void> {
        if (this.boutRunning || this.hud.stage() === 'settled' || !this.presenter) return;
        const phase = this.runService.phase();
        if (phase === 'bout') {
            await this.playSealedBout();
            return;
        }
        if (phase === 'place') {
            const matchup = this.runService.nextMatchup();
            if (matchup && stagedKey(matchup) !== this.stagedKey) await this.reveal(matchup);
        }
        this.frameCamera(true);
    }

    /** The army and the next opponent walk out to their gates for the scouting look. */
    private async reveal(matchup: ColosseumMatchup): Promise<void> {
        this.pokemonLoader.beginStretch();
        this.castCrowdFor(matchup);
        this.ensurePit(matchup.pit);
        this.frameCamera(true);
        // The army (Red) fights from the west gate and the opponent (Blue)
        // from the east, always: the sides line up where they will fight.
        const sim = new ColosseumSim(matchup, { seed: 0 });
        const opening = sim.entities.map(e => ({ ...e, position: { ...e.position } }));
        const plan: ColosseumBoutPlan = {
            matchup,
            seed: 0,
            kits: {},
            opening,
            sides: new Map(opening.map(e => [e.id, sim.sideOf(e.id)!] as const)),
            turns: [],
            result: { winner: null, reason: 'ko', turns: 0, hpShare: { red: 1, blue: 1 }, survivors: { red: 0, blue: 0 }, strikes: 0 },
        };
        this.stagedKey = stagedKey(matchup);
        this.stagedIds = {
            red: opening.filter(e => plan.sides.get(e.id) === 'red').map(e => e.id),
            blue: opening.filter(e => plan.sides.get(e.id) === 'blue').map(e => e.id),
        };
        this.startLinesFor(plan);
        await this.presenter!.stage(plan);
        this.cheer(0.5);
    }

    /**
     * To the sand: the placement phase (doc 64 v2 §2.1), where the player
     * arranges the army, then the sealed bout with that formation (and on
     * the Final, the bet, §6.2). Back from the placement returns to the
     * run's panel with nothing sealed.
     */
    private async toSand(): Promise<boolean> {
        await this.syncing;
        const matchup = this.runService.nextMatchup();
        if (!matchup || !this.presenter || this.runService.phase() !== 'place') return false;
        if (this.stagedKey !== stagedKey(matchup)) await this.reveal(matchup);
        if (!this.scene.isActive()) return false;
        const edit = openFormation(ARMY, matchup.red.length, matchup.pit);
        this.hud.setStage('placing');
        this.frameCamera(true);
        const labels = matchup.red.map(f => this.trans.instant('story.colosseum.place.fighter', { species: f.species, level: f.level }));
        const outcome = await this.placement.open(edit, labels, {
            finalBet: this.runService.finalBet(),
            items: this.runService.pouch().length > 0,
        });
        this.restageDefault(ARMY, edit);
        if (!this.scene.isActive()) return false;
        if (!outcome) {
            this.hud.setStage('ready');
            this.frameCamera(true);
            return false;
        }
        const ok = await this.runService.startBout({ ...(outcome.tiles ? { formation: outcome.tiles } : {}), finalBet: outcome.finalBet });
        if (ok && outcome.tiles) this.showFormation(ARMY, outcome.tiles);
        // An item at the bell: the sealed bout opens on the item panel, before turn 1.
        this.itemAtBell = ok && !!outcome.useItem;
        this.hud.setStage('ready');
        if (ok) this.queueSync();
        else this.frameCamera(true);
        return ok;
    }

    // ─── The placement phase ───────────────────────────────────────────────

    /** The pit tile under the pointer while a placement is open, else null. */
    private placementTile(pointer: Phaser.Input.Pointer): { x: number; y: number } | null {
        if (!this.placement.edit() || !this.layout) return null;
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const x = Math.floor(world.x / TILE) - this.layout.pit.x;
        const y = Math.floor(world.y / TILE) - this.layout.pit.y;
        return { x, y };
    }

    /** Stand a side on `tiles` (the sealed bout re-stages from its plan anyway). */
    private showFormation(side: ColosseumSide, tiles: readonly { x: number; y: number }[]): void {
        this.stagedIds[side].forEach((id, i) => {
            const t = tiles[i];
            if (t) this.presenter?.moveStaged(id, t.x, t.y);
        });
    }

    /** Back to the default line-up after a placement closes. */
    private restageDefault(side: ColosseumSide, edit: FormationEdit): void {
        this.showFormation(side, openFormation(side, edit.tiles.length, edit.pit).tiles);
    }

    /**
     * Draw the open placement: its area shaded in the side's colour with a
     * tile grid, the held fighter's home tile, and the cursor, a thin gold
     * frame on a dark keyline with pulsing corner brackets, and
     * stand the fighters where the edit has them, the held one under the
     * cursor. Redrawn only when the edit changes, except the pulse.
     */
    private drawPlacement(time: number): void {
        const edit = this.placement.edit();
        if (!edit || !this.layout) {
            if (this.drawnEdit) {
                this.placeGrid?.clear();
                this.placeCursor?.clear();
                this.drawnEdit = null;
            }
            return;
        }
        this.placeGrid ??= this.add.graphics().setDepth(DEPTH.grid);
        this.placeCursor ??= this.add.graphics().setDepth(DEPTH.cursor);
        const { pit } = this.layout;
        const px = (tx: number) => (pit.x + tx) * TILE;
        const py = (ty: number) => (pit.y + ty) * TILE;
        if (edit !== this.drawnEdit) {
            this.drawnEdit = edit;
            const g = this.placeGrid.clear();
            const tint = SIDE_COLOURS[edit.side].ring;
            const { area } = edit;
            g.fillStyle(tint, 0.22);
            g.fillRect(px(area.x0), py(area.y0), (area.x1 - area.x0 + 1) * TILE, (area.y1 - area.y0 + 1) * TILE);
            // Hairlines as 1 px filled rects on whole world pixels: a stroked
            // line straddles the tile edge and smears across two pixels.
            const ax = px(area.x0);
            const ay = py(area.y0);
            const aw = (area.x1 - area.x0 + 1) * TILE;
            const ah = (area.y1 - area.y0 + 1) * TILE;
            g.fillStyle(0xffffff, 0.22);
            for (let x = area.x0 + 1; x <= area.x1; x++) g.fillRect(px(x), ay, 1, ah);
            for (let y = area.y0 + 1; y <= area.y1; y++) g.fillRect(ax, py(y), aw, 1);
            g.fillStyle(tint, 0.95);
            g.fillRect(ax, ay, aw, 1);
            g.fillRect(ax, ay + ah - 1, aw, 1);
            g.fillRect(ax, ay, 1, ah);
            g.fillRect(ax + aw - 1, ay, 1, ah);
            if (edit.held !== null) {
                const home = edit.tiles[edit.held]!;
                g.fillStyle(CURSOR_GOLD, 0.3);
                g.fillRect(px(home.x), py(home.y), TILE, TILE);
            }
            // The preview: the held fighter under the cursor, and whoever
            // stands there on the held one's tile (the swap Confirm makes).
            const shown = edit.tiles.map(t => ({ ...t }));
            if (edit.held !== null) {
                const here = shown.findIndex(t => t.x === edit.cursor.x && t.y === edit.cursor.y);
                if (here >= 0 && here !== edit.held) shown[here] = { ...edit.tiles[edit.held]! };
                shown[edit.held] = { ...edit.cursor };
            }
            this.showFormation(edit.side, shown);
        }
        const c = this.placeCursor.clear();
        // Thin and crisp (owner 2026-10-27: the old 4 px frame buried the
        // tile): a 1 px gold frame on the tile's own edge, a 1 px dark
        // keyline just outside it so it reads on any sand, a faint gold
        // wash, and short corner brackets outside the keyline that carry the
        // pulse. All whole world pixels, so nothing blurs at the pit's zoom.
        const pulse = this.reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(time / 160);
        const x = px(edit.cursor.x);
        const y = py(edit.cursor.y);
        const frame = (x0: number, y0: number, w: number, h: number) => {
            c.fillRect(x0, y0, w, 1);
            c.fillRect(x0, y0 + h - 1, w, 1);
            c.fillRect(x0, y0 + 1, 1, h - 2);
            c.fillRect(x0 + w - 1, y0 + 1, 1, h - 2);
        };
        c.fillStyle(CURSOR_GOLD, 0.16);
        c.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        c.fillStyle(CURSOR_KEYLINE, 0.85);
        frame(x - 1, y - 1, TILE + 2, TILE + 2);
        c.fillStyle(CURSOR_GOLD, 1);
        frame(x, y, TILE, TILE);
        c.fillStyle(CURSOR_GOLD, pulse);
        const k = 4;
        for (const [cx, cy, sx, sy] of [
            [x - 2, y - 2, 1, 1],
            [x + TILE + 1, y - 2, -1, 1],
            [x - 2, y + TILE + 1, 1, -1],
            [x + TILE + 1, y + TILE + 1, -1, -1],
        ] as const) {
            c.fillRect(sx > 0 ? cx : cx - k + 1, cy, k, 1);
            c.fillRect(cx, sy > 0 ? cy : cy - k + 1, 1, k);
        }
    }

    /**
     * Play the open bout from its seal, then settle it (once). A run's bout
     * plays LIVE (`openLiveBout`): each turn is simulated as it comes, so it
     * can wait on the player first, for a seed or an orb or for an order,
     * at any turn boundary from the one before turn 1. The sealed
     * plan is the fallback when the live bout cannot be opened. Both are the
     * same `ColosseumSim` run from the same seed with the same saved orders
     * and uses, so the settle (which re-runs the plan) agrees with what was
     * shown. The settle is saved before the hold on the winners, so a reload
     * during it finds the bout already settled.
     */
    private async playSealedBout(): Promise<void> {
        const visit = this.visitId;
        const plan = this.runService.openBoutPlan();
        const record = this.runService.receipt()?.boutRecord;
        if (!record) return;
        if (!plan) {
            // The bout cannot be replayed on this bank (a new build mid-run):
            // Marowak calls the card off and pays the purse (R12).
            await this.runService.callOff();
            this.frameCamera(true);
            return;
        }
        const bell = this.runService.hopInBellTurn();
        const live = this.runService.openLiveBout();
        const title = this.boutTitle(record.bout);
        let end: BoutEnd | null;
        this.playVisit?.roundStarted();
        if (live) {
            this.liveBout = live;
            this.pendingItem = this.itemAtBell;
            this.itemAtBell = false;
            try {
                end = await this.playBout({ matchup: plan.matchup, opening: live.opening, sides: live.sides, backed: plan.backed }, this.liveSource(live, record.seed, bell), title, false);
            } finally {
                this.liveBout = null;
                this.controlBell = null;
                this.pendingControl = null;
                this.pendingItem = false;
                this.hud.setControl(null);
                this.hud.setItems(null);
                this.presenter?.setSquare(null);
            }
        }
        else end = await this.playBout(plan, planSource(plan), title, false);
        // The bout as it was fought, with the orders and uses saved while it
        // played: the plan the settle reads, and gone once it has.
        const fought = this.runService.openBoutPlan();
        const saving = this.runService.settle(record.seed);
        if (end) {
            this.playVisit?.roundEnded(end.winner === ARMY ? 'won' : end.winner === null ? 'drawn' : 'lost');
            await this.holdOnWinners(end.winner, saving);
            // Left during the hold: the overlay is another scene's by now.
            if (!this.visitActive(visit)) return;
        }
        const settled = await saving;
        if (settled) {
            const last = this.runService.receipt()?.last ?? null;
            this.hud.setSettled(last, fought && topDamage(fought, ARMY));
            this.hud.setStage('settled');
            if (this.hud.champion()) this.championNight();
        } else {
            this.hud.setStage('ready');
        }
        this.presenter?.setPilot(null);
        this.frameCamera(true);
    }

    /**
     * After the last blow (owner 2026-12-22, doc 64 polish, finding 3): once
     * the settle is saved and the last body has fallen, the winners
     * celebrate, and the arena stays on them for `winnersHoldMs` before the
     * result shows. A press ends it at any point (`skipHold`), though never
     * ahead of the save, and so does leaving the arena.
     */
    private async holdOnWinners(winner: ColosseumSide | null, saving: Promise<unknown>): Promise<void> {
        const visit = this.visitId;
        let end = () => {};
        const cut = new Promise<void>(resolve => (end = resolve));
        this.cutHold = end;
        this.hud.setHolding(true);
        try {
            await saving;
            await Promise.race([this.presenter?.lastFall(), cut]);
            if (!this.visitActive(visit)) return;
            this.celebrate(winner);
            const held = new Promise<void>(resolve => this.time.delayedCall(BALANCE.colosseumPresenter.winnersHoldMs, () => resolve()));
            await Promise.race([held, cut]);
        } finally {
            // Leaving has taken it down already, and a newer visit may own it.
            if (this.cutHold === end) {
                this.cutHold = null;
                this.hud.setHolding(false);
            }
        }
    }

    /** The winners bounce and the stands go up. */
    private celebrate(winner: ColosseumSide | null): void {
        this.presenter?.celebrate(winner);
        this.cheer(0.9);
    }

    /**
     * The Final is won (doc 64 polish, finding 3): Marowak strikes the gong
     * over the Champion screen, and the whole house cheers, again and again
     * until Continue. Under reduced motion the gong sounds, a few of the
     * crowd show their emotes once, and nothing moves.
     */
    private championNight(): void {
        const { cheerEveryMs, gongVolume } = BALANCE.colosseumPresenter.champion;
        void this.battleSfx.play(GONG_SFX, { volume: gongVolume });
        const roar = () => {
            this.cheer(1);
            this.crowd?.emote(CROWD_EMOTES.comeback, this.gong?.x ?? this.cameras.main.midPoint.x);
        };
        roar();
        if (this.reducedMotion) return;
        if (this.gong) {
            // A shiver of its width, never a turn: a rotated pixel-art quad tears.
            this.tweens.add({ targets: this.gong, scaleX: { from: 1, to: 0.86 }, duration: 70, yoyo: true, repeat: 5, ease: 'Sine.easeInOut' });
        }
        const again = this.time.addEvent({
            delay: cheerEveryMs,
            loop: true,
            callback: () => {
                if (this.hud.champion()) roar();
                else again.remove();
            },
        });
    }

    /**
     * A live bout's turns (doc 64 §3.6, §4.3 S5, S6). Before each turn not
     * yet watched it settles what the player does at that boundary, in this
     * order, each saved before the turn is simulated or shown:
     *
     * 1. a seed or an orb, when one was asked for (the item key, the Items
     *    button, or the bell's toggle): the bout pauses on the item panel;
     * 2. from the hop-in's bell on, who acts for the player: a fighter under
     *    control waits for its order, and a take or release asked for since
     *    the last turn is answered now;
     * 3. a turn that took no input is saved as watched (`markTurnSeen`),
     *    while the hop-in is open or a use is still possible, so a reload
     *    cannot reach back into it.
     *
     * A reload finds all of it saved and replays it without asking again.
     */
    private liveSource(live: LiveBout, seed: number, bell: number | null): TurnSource {
        this.controlBell = bell;
        this.pendingControl = null;
        this.publishItems();
        return async () => {
            if (live.sim.result) return null;
            const turn = live.nextTurn();
            if (this.pendingItem) {
                const record = this.runService.receipt()?.boutRecord;
                // Before the first turn a use is the bell's (turn 0).
                const useTurn = record && turn === 1 && inputFrontier(record) < 0 ? 0 : turn;
                if (record && useTurn > inputFrontier(record)) {
                    this.pendingItem = false;
                    if (this.runService.usePossible()) await this.itemTurn(live, seed, useTurn);
                    if (!this.boutRunning) return null;
                    this.publishItems();
                }
            }
            let ordered = false;
            if (bell !== null && turn >= bell) {
                let hop = this.runService.receipt()?.boutRecord?.hop;
                if (!hop) {
                    await this.runService.openHopIn(seed);
                    hop = this.runService.receipt()?.boutRecord?.hop;
                }
                if (hop && !hop.orders.some(o => o.turn === turn) && turn > hopFrontier(hop)) {
                    ordered = await this.controlTurn(live, seed, turn);
                    if (!this.boutRunning) return null;
                }
            }
            if (!ordered) await this.markWatched(seed, turn);
            this.publishControl(live);
            this.publishItems();
            return live.step();
        };
    }

    /**
     * `turn` is about to be shown with no order saved for it: saved as
     * watched first, when anything could still reach back into it (the
     * hop-in is open, or a seed or an orb can still be used). A turn already
     * past the frontier (a replay after a reload, or a use saved for it
     * while no hop-in is open) needs nothing.
     */
    private async markWatched(seed: number, turn: number): Promise<void> {
        const record = this.runService.receipt()?.boutRecord;
        if (!record) return;
        const hop = record.hop && turn >= record.hop.at ? record.hop : null;
        const needed = hop ? turn > hopFrontier(hop) : turn > inputFrontier(record) && this.runService.usePossible();
        if (needed) await this.runService.markTurnSeen(seed, turn);
    }

    /** The bell's turn of the bout playing live, or null. */
    private controlBell: number | null = null;
    /** A take or release asked for since the last turn (the control key). */
    private pendingControl: 'take' | 'release' | null = null;
    private liveBout: LiveBout | null = null;

    /** The control key (or the HUD's button): take a fighter, or hand back, at the next turn. */
    private toggleControl(): void {
        const live = this.liveBout;
        if (!live || !this.boutRunning) return;
        const wait = this.hopWait;
        // On the order panel the key hands back at once; on the pick it backs out.
        if (wait) {
            // Under control (the order, or a switch's pick) the key hands
            // back; on a first pick it backs out and keeps watching.
            const hop = this.hud.hop();
            this.answerHop(hop?.phase === 'order' || (hop?.phase === 'pick' && hop.current) ? 'release' : null);
            return;
        }
        const pilot = hopPilot(this.runService.receipt()?.boutRecord?.hop);
        const want = pilot ? 'release' : 'take';
        this.pendingControl = this.pendingControl === want ? null : want;
        if (want === 'take' && this.pendingControl && !this.canTakeControl()) this.pendingControl = null;
        this.publishControl(live);
    }

    /** The bout has spent its hop-in already, or the run has one left. */
    private canTakeControl(): boolean {
        const record = this.runService.receipt()?.boutRecord;
        return !!record && (record.hop?.id != null || this.runService.hopInsLeft() > 0);
    }

    private publishControl(live: LiveBout): void {
        const record = this.runService.receipt()?.boutRecord;
        if (!record || this.controlBell === null) {
            this.hud.setControl(null);
            return;
        }
        const pilot = hopPilot(record.hop);
        const standing = pilot && live.sim.entities.some(e => e.id === pilot && e.stats.hp > 0);
        this.presenter?.setPilot(standing ? pilot : null);
        this.hud.setControl({
            // Before the first turn too, while the fighters walk in: that is
            // when a take for turn 1 has to be asked for.
            open: pilot !== null || this.canTakeControl(),
            pilot: pilot ? this.fighterView(live, pilot) : null,
            pending: this.pendingControl,
        });
    }

    /**
     * One turn from the bell on, with nothing saved for it yet. Returns
     * whether an order was saved (else the AI plays it, saved as seen).
     */
    private async controlTurn(live: LiveBout, seed: number, turn: number): Promise<boolean> {
        const hop = this.runService.receipt()?.boutRecord?.hop;
        if (!hop) return false;
        const saved = hopPilot(hop);
        const pending = this.pendingControl;
        this.pendingControl = null;
        this.publishControl(live);
        if (pending === 'release' && saved) return this.saveRelease(seed, turn, saved);
        const alive = (id: string | null) => !!id && live.sim.entities.some(e => e.id === id && e.stats.hp > 0);
        let pilot: string | null = alive(saved) ? saved : null;
        // Nobody under control and nobody asked: the AI's turn.
        if (!saved && pending !== 'take') return false;
        if (!saved && !this.canTakeControl()) return false;
        for (;;) {
            if (!pilot) {
                // A take, or the fighter under control fainted: backing out
                // leaves the side to the AI (handed back, if it was ours).
                const pick = await this.askPick(live, turn, null);
                if (!this.boutRunning) return false;
                if (pick === 'release' || pick === null) return saved ? this.saveRelease(seed, turn, saved) : false;
                pilot = pick;
            }
            if (!live.sim.actsNextTurn(pilot)) {
                // It sits this turn out: keep (or take) it, the AI's turn otherwise.
                if (pilot === saved) return false;
                return this.saveOrder(seed, live, turn, pilot, { turn, auto: true });
            }
            const answer = await this.askOrder(live, pilot, turn);
            if (!this.boutRunning) return false;
            if (answer === 'switch') {
                const next = await this.askPick(live, turn, pilot);
                if (!this.boutRunning) return false;
                if (next === 'release') return saved ? this.saveRelease(seed, turn, saved) : false;
                if (next !== null) pilot = next;
                continue;
            }
            if (answer === 'release') return saved ? this.saveRelease(seed, turn, saved) : false;
            return this.saveOrder(seed, live, turn, pilot, orderFor(turn, answer));
        }
    }

    private async saveOrder(seed: number, live: LiveBout, turn: number, pilot: string, order: HopOrder): Promise<boolean> {
        const before = hopPilot(this.runService.receipt()?.boutRecord?.hop);
        const ok = await this.runService.saveHopOrder(seed, { ...order, id: pilot });
        if (ok && before !== pilot) {
            this.hud.appendLog([this.logWriter!.line(turn, 'hopClaim', { who: this.logRoster.get(pilot)?.label ?? pilot }, live.sides.get(pilot))]);
        }
        this.publishControl(live);
        return ok;
    }

    private async saveRelease(seed: number, turn: number, pilot: string): Promise<boolean> {
        const ok = await this.runService.saveHopOrder(seed, { turn, release: true });
        if (ok) this.hud.appendLog([this.logWriter!.line(turn, 'hopRelease', { who: this.logRoster.get(pilot)?.label ?? pilot })]);
        if (this.liveBout) this.publishControl(this.liveBout);
        return ok;
    }

    private fighterView(live: LiveBout, id: string, n?: number): HopFighterView {
        const e = live.sim.entities.find(f => f.id === id)!;
        return {
            id,
            ...(n !== undefined ? { n } : {}),
            species: e.speciesName,
            label: this.logRoster.get(id)?.label ?? e.speciesName,
            hp: e.stats.hp,
            maxHp: e.stats.maxHp,
        };
    }

    /** Pause: the army's standing fighters, numbered on the field; wait for the pick. */
    private askPick(live: LiveBout, turn: number, current: string | null): Promise<HopPickChoice> {
        const r = this.runService.receipt();
        const fighters = live.sim.entities
            .filter(e => e.stats.hp > 0 && live.sides.get(e.id) === ARMY)
            .map((e, i) => this.fighterView(live, e.id, i + 1));
        if (!r?.boutRecord || fighters.length === 0) return Promise.resolve(current ? 'release' : null);
        return new Promise(resolve => {
            this.hopWait = {
                choices: [],
                resolve: v => resolve(v === 'release' ? 'release' : typeof v === 'string' && fighters.some(f => f.id === v) ? v : null),
            };
            this.hud.setHop({ phase: 'pick', turn, fighters, current });
        });
    }

    /** The pilot's turn: pause, offer its four moves, their targets and its facing, wait. */
    private askOrder(live: LiveBout, id: string, turn: number): Promise<EntityAction | 'switch' | 'release'> {
        const entity = live.sim.entities.find(e => e.id === id)!;
        const side = live.sides.get(id);
        const foes = live.sim.entities.filter(e => e.stats.hp > 0 && live.sides.get(e.id) !== side);
        const choices = hopMoveChoices(entity, foes, live.sim.context);
        const moves = choices.map(c => ({
            move: c.move,
            usable: c.usable,
            ...(c.pp !== undefined ? { pp: c.pp } : {}),
            self: c.self,
            targets: c.targets.map((t, i) => {
                const foe = foes.find(f => f.id === t.id)!;
                const face = deltaToDir(foe.position.x - entity.position.x, foe.position.y - entity.position.y);
                return { ...this.fighterView(live, t.id, i + 1), reach: t.reach, distance: t.distance, face };
            }),
        }));
        const canSwitch = live.sim.entities.some(e => e.id !== id && e.stats.hp > 0 && live.sides.get(e.id) === side);
        // The fighter being ordered wears the gold now, saved or not yet.
        this.presenter?.setPilot(id);
        const control = this.hud.control();
        if (control) this.hud.setControl({ ...control, pilot: this.fighterView(live, id), pending: null });
        return new Promise(resolve => {
            this.hopWait = {
                choices,
                aim: (move, dir) => {
                    const c = choices[move];
                    return c ? hopAimHits(entity, c.move, dir, live.sim.context) : [];
                },
                resolve: v => {
                    if (v === 'wait') resolve({ type: 'wait' });
                    else if (v === 'switch' || v === 'release') resolve(v);
                    else if (v && typeof v === 'object') {
                        const c = choices[v.move];
                        if (!c || !c.usable) return resolve({ type: 'wait' });
                        if ('aim' in v) {
                            resolve({ type: 'attack', moveName: c.move, direction: v.aim });
                            return;
                        }
                        if (c.self || v.target === null) {
                            resolve({ type: 'attack', moveName: c.move, direction: entity.direction });
                            return;
                        }
                        resolve(c.targets[v.target]?.action ?? { type: 'wait' });
                    } else resolve('release');
                },
            };
            this.hud.setHop({ phase: 'order', turn, pilot: this.fighterView(live, id), moves, facing: entity.direction, canSwitch });
        });
    }

    // ─── Seeds and orbs (doc 64 §4.3 S5) ─────────────────────────────────────

    /** The item key (or the Items button): ask for the panel at the next turn boundary, or call it off. */
    private toggleItem(): void {
        if (!this.liveBout || !this.boutRunning || this.itemWait || this.hopWait) return;
        if (!this.pendingItem && !this.runService.usePossible()) return;
        this.pendingItem = !this.pendingItem;
        this.publishItems();
    }

    private publishItems(): void {
        const record = this.runService.receipt()?.boutRecord;
        if (!this.liveBout || !record) {
            this.hud.setItems(null);
            return;
        }
        this.hud.setItems({
            available: this.runService.usePossible(),
            pending: this.pendingItem,
            used: record.uses?.length ?? 0,
            cap: BALANCE.colosseum.itemsPerBout,
        });
    }

    /**
     * One boundary's use: the pouch, then the target, then the save (the
     * token leaves the pouch with it). Back from the target returns to the
     * pouch; "Not now" from either leaves the turn without one.
     */
    private async itemTurn(live: LiveBout, seed: number, turn: number): Promise<boolean> {
        for (;;) {
            const item = await this.askItemPouch(turn);
            if (!this.boutRunning || item === null) return false;
            const target = await this.askItemTarget(live, turn, item);
            if (!this.boutRunning || target === null) return false;
            if (target === 'back') continue;
            const use: ConsumableUse = { turn, item, target };
            return this.runService.useItem(seed, use);
        }
    }

    /** Pause: the pouch's stacks; wait for the token. */
    private askItemPouch(turn: number): Promise<ItemPouchChoice> {
        const stacks = this.runService.pouch();
        const record = this.runService.receipt()?.boutRecord;
        if (!record || stacks.length === 0) return Promise.resolve(null);
        return new Promise(resolve => {
            this.itemWait = {
                resolve: v => resolve(typeof v === 'string' && stacks.some(s => s.item === v) ? (v as ConsumableId) : null),
            };
            this.hud.setItem({
                phase: 'pouch',
                turn,
                stacks: stacks.map(s => ({ item: s.item, count: s.count })),
                used: record.uses?.length ?? 0,
                cap: BALANCE.colosseum.itemsPerBout,
            });
        });
    }

    /**
     * Pause: where the token goes. A seed: a standing fighter of the side it
     * reaches. An orb: its square centres on the tile of the fighter picked
     * (each card says how many bodies it would reach), saved as that tile.
     */
    private askItemTarget(live: LiveBout, turn: number, item: ConsumableId): Promise<string | { x: number; y: number } | 'back' | null> {
        const def = COLOSSEUM_CONSUMABLES[item];
        const reaches: ColosseumSide = def.aim === 'foe' ? 'blue' : ARMY;
        const bodies = live.sim.entities.filter(e => e.stats.hp > 0 && live.sides.get(e.id) === reaches);
        const square = def.area === 'square';
        const squares = new Map<string, { x: number; y: number }>();
        const targets: ItemTargetView[] = bodies.map((e, i) => {
            const view: ItemTargetView = this.fighterView(live, e.id, i + 1);
            if (!square) return view;
            squares.set(e.id, { x: e.position.x, y: e.position.y });
            return { ...view, reach: orbReach(e.position, bodies).length };
        });
        return new Promise(resolve => {
            this.itemWait = {
                squares,
                resolve: v => {
                    if (v === 'back') return resolve('back');
                    const picked = typeof v === 'string' && bodies.some(b => b.id === v) ? v : null;
                    if (picked === null) return resolve(null);
                    resolve(square ? { ...squares.get(picked)! } : picked);
                },
            };
            this.hud.setItem({ phase: 'target', turn, item, targets });
        });
    }

    /** The item panel's cursor: the targets marked on the field, and an orb's square round the one under it. */
    private previewItem(marks: readonly { id: string; n?: number }[], selected: string | null): void {
        const prompt = this.hud.item();
        const foe = prompt?.phase === 'target' && COLOSSEUM_CONSUMABLES[prompt.item].aim === 'foe';
        this.presenter?.setMarks(marks.map(m => ({ id: m.id, kind: foe ? 'hit' : 'pick', ...(m.n !== undefined ? { n: m.n } : {}) })), selected);
        const centre = selected ? this.itemWait?.squares?.get(selected) : undefined;
        this.presenter?.setSquare(centre ?? null, BALANCE.colosseum.orbRadius);
    }

    /** The HUD answered the item prompt the bout is waiting on. */
    private answerItem(choice: ItemPouchChoice | ItemTargetChoice): void {
        const wait = this.itemWait;
        if (!wait) return;
        this.itemWait = null;
        this.hud.setItem(null);
        this.presenter?.setMarks([], null);
        this.presenter?.setSquare(null);
        wait.resolve(choice);
    }

    /** The HUD answered the hop-in prompt the bout is waiting on. */
    private answerHop(choice: HopOrderChoice | HopPickChoice): void {
        const wait = this.hopWait;
        if (!wait) return;
        this.hopWait = null;
        this.hud.setHop(null);
        this.presenter?.setMarks([], null);
        this.presenter?.setAim(null);
        wait.resolve(choice);
    }

    private logWriter: LogWriter | null = null;
    private logRoster: ReadonlyMap<string, LogFighter> = new Map();

    /** Play a bout to its last blow. Resolves with how it ended, or null when it was stopped first. */
    private async playBout(
        staging: BoutStaging & Pick<ColosseumBoutPlan, 'matchup'>,
        source: TurnSource,
        title: string,
        exhibition: boolean,
    ): Promise<BoutEnd | null> {
        if (!this.presenter) return null;
        this.boutRunning = true;
        try {
            const bodies = staging.opening.length;
            this.pokemonLoader.beginStretch();
            this.castCrowdFor(staging.matchup);
            this.ensurePit(staging.matchup.pit);
            this.hud.setStage('watching');
            this.hud.startBout();
            this.logRoster = logRoster(staging.opening, staging.sides);
            this.logWriter = new LogWriter(this.logRoster);
            // Before the walk-in, not after it: turn 1 follows it at once, so
            // this is the only time a player can ask for control of it.
            if (this.liveBout) this.publishControl(this.liveBout);
            // Each line goes out as its blow lands on the sand (`LogPacer`).
            const pacer = new LogPacer(lines => this.hud.appendLog(lines));
            this.frameCamera(true);
            this.startLinesFor(staging);
            await this.presenter!.stage(staging);
            this.presenter!.resetFrameStats();
            this.presenter!.setPilot(exhibition ? null : hopPilot(this.runService.receipt()?.boutRecord?.hop));
            const turnLimit = colosseumTurnLimit(bodies);
            // The run's kit goes on the army (Red), and the log says so at the bell.
            const kitN = exhibition ? 0 : (this.runService.receipt()?.run.kit.length ?? 0);
            if (kitN > 0) this.hud.appendLog([this.logWriter!.line(0, 'kit', { n: kitN }, ARMY)]);
            const publish = (turn: number) => {
                const watch: ColosseumWatch = {
                    title,
                    turn,
                    turnLimit,
                    backed: staging.backed ?? null,
                    ...this.presenter!.sideSummary(),
                    speed: this.speed,
                    exhibition,
                };
                this.hud.setWatch(watch);
            };
            publish(0);
            this.cheer(staging.matchup.bout >= FINAL_ROW ? 1 : 0.6);
            // The Final opens to the whole house on its feet.
            if (staging.matchup.bout >= FINAL_ROW) this.crowd?.emote(CROWD_EMOTES.comeback, this.cameras.main.midPoint.x);
            this.worstDeficit = { red: 0, blue: 0 };
            this.comebackShown = false;
            let lastTurn = 0;
            // The scoreboard reads the same HP the bars do, at the moment a
            // hit lands (`onChange`), coalesced to one publish a frame.
            this.flushScore = () => {
                this.scoreDirty = false;
                publish(lastTurn);
            };
            const result = await this.presenter!.play(source, {
                onTurn: (turn, events) => {
                    // The sim's last step ends the bout before it writes the
                    // turn's marker, so that batch carries no number: it is
                    // the turn after the one before.
                    lastTurn = turn > 0 ? turn : lastTurn + 1;
                    publish(lastTurn);
                    pacer.begin(events, this.logWriter!.turnCued(events, lastTurn));
                },
                onShown: (event, hit) => pacer.shown(event, hit),
                onChange: () => {
                    this.scoreDirty = true;
                },
                onMoment: m => this.onMoment(m),
                onTurnPlayed: () => {
                    publish(lastTurn);
                    pacer.end();
                },
            });
            // Stopped mid-turn: the lines it had left still belong in the log.
            pacer.end();
            this.scoreDirty = false;
            this.flushScore = () => {
                this.scoreDirty = false;
            };
            if (result) publish(lastTurn);
            this.lastFrameStats = this.presenter!.frameStats();
            return result;
        } finally {
            this.setPaused(false);
            this.boutRunning = false;
            if (this.hopWait) this.answerHop(null);
            if (this.itemWait) this.answerItem(null);
        }
    }

    /** The scoreboard's title for the run's bout `bout` (0-based): "Bout 3", or the Final. */
    private boutTitle(bout: number): string {
        if (bout >= FINAL_BOUT) return this.trans.instant('story.colosseum.title.finale');
        return this.trans.instant('story.colosseum.title.bout', { n: bout + 1 });
    }

    /**
     * Pause or resume the bout on the sand (owner 2026-10-27). The sim has
     * settled the result already, so this only holds the screen: the
     * presenter's turn clock waits (`ColosseumPresenter.setPaused`) and what
     * is in flight freezes on its frame (`freezeSceneClock`: timers, tweens,
     * sprite animations), the stands with it. The camera, the marks and the
     * HUD stay live, so the log, the kit and the hop-in still work.
     */
    private setPaused(paused: boolean): void {
        if (paused === this.paused) return;
        if (paused && (!this.boutRunning || !this.presenter || this.hud.stage() !== 'watching')) return;
        this.paused = paused;
        this.presenter?.setPaused(paused);
        if (paused) this.thaw = freezeSceneClock(this);
        else {
            this.thaw?.();
            this.thaw = null;
        }
        this.hud.setPaused(paused);
    }

    /** Play at `speed` from now on. Remembering it is the HUD action's (a press), not this. */
    private setSpeed(speed: ColosseumSpeed): void {
        this.speed = speed;
        this.presenter?.setSpeed(speed);
        const watch = this.hud.watch();
        if (watch) this.hud.setWatch({ ...watch, speed });
    }

    leave(): void {
        if (this.boutRunning) return;
        this.transitionToKey(this.returnTo, { from: Scenes.Colosseum });
    }

    // ─── Test API ──────────────────────────────────────────────────────────

    /**
     * Play ladder row `bout` of the card drawn by `seed` as an exhibition:
     * no Poké, no receipt (`__pmdTestApi.colosseumExhibition`, the Final
     * showcase). Resolves with the presenter's frame report.
     */
    async debugColosseumExhibition(bout: number, seed: number): Promise<PresenterFrameStats | null> {
        if (this.boutRunning || this.runService.phase() === 'bout') return null;
        const row = this.runService.previewRow(bout, seed);
        if (!row) return null;
        const plan = planBout(row.matchup, seed, {});
        const title = row.matchup.bout >= FINAL_ROW ? this.boutTitle(FINAL_BOUT) : this.trans.instant('story.colosseum.title.bout', { n: row.matchup.bout + 1 });
        const end = await this.playBout(plan, planSource(plan), title, true);
        if (end) this.celebrate(end.winner);
        this.stagedKey = null;
        this.hud.setWatch(null);
        this.hud.setStage('ready');
        this.frameCamera(true);
        return this.lastFrameStats;
    }

    debugColosseumState() {
        const r = this.runService.receipt();
        const sealed = this.runService.phase() === 'bout' ? this.runService.openBoutPlan() : null;
        const record = r?.boutRecord ?? null;
        return {
            money: this.runService.money(),
            phase: this.runService.phase(),
            run: r
                ? {
                      id: r.id,
                      rev: r.rev,
                      bout: r.run.bout,
                      hearts: r.run.hearts,
                      purse: r.run.purse,
                      army: r.run.army.map(s => ({ species: s.species, from: s.from })),
                      kit: r.run.kit.length,
                      items: r.run.items ?? [],
                      pick: r.pick,
                      over: r.run.over,
                      endReason: r.run.endReason ?? null,
                      payout: r.run.payout ?? null,
                      paid: r.paid,
                      sealed: record
                          ? {
                                bout: record.bout,
                                seed: record.seed,
                                formation: !!record.formation,
                                finalBet: record.finalBet?.stake ?? null,
                                hop: record.hop ? { at: record.hop.at, orders: record.hop.orders } : null,
                                uses: record.uses ?? [],
                                seen: record.seen ?? null,
                            }
                          : null,
                      last: r.last,
                  }
                : null,
            /** The sealed bout's winner, read from the service's own plan (null: a draw or no bout). */
            sealedWinner: sealed ? sealed.result.winner : null,
            stage: this.hud.stage(),
            boutRunning: this.boutRunning,
            paused: this.paused,
            speed: this.speed,
            tier: this.presenter?.tier ?? null,
            pit: this.layout ? { w: this.layout.pit.w, h: this.layout.pit.h } : null,
            crowd: this.crowd?.size ?? 0,
            crowdCast: this.crowd?.stats() ?? null,
            hosts: this.hosts.filter(h => h.sprite.visible).length,
            zoom: this.cameras.main.zoom,
            frameStats: this.lastFrameStats,
            fighters: this.presenter ? this.presenter.sideSummary() : null,
        };
    }

    debugColosseumTier(tier: DegradeTier | null): void {
        this.forcedTier = tier;
        this.presenter?.setForcedTier(tier);
    }

    debugColosseumSpeed(speed: ColosseumSpeed): void {
        this.setSpeed(speed);
    }
}
