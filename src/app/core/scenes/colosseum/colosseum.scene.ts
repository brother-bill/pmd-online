import Phaser from 'phaser';
import { inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_BGM } from '../../../shared/config/music-registry';
import { AppEvents } from '../../../shared/events';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { ParticleLoaderService } from '../../../shared/lib/dungeon/particle/particle-loader.service';
import { playParticleEvent } from '../../../shared/lib/dungeon/particle/play-particle-event';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { ColosseumSim, colosseumTurnLimit, frontColumn } from '../../../shared/lib/colosseum/colosseum-sim';
import { openFormation, type FormationEdit } from '../../../shared/lib/colosseum/colosseum-formation';
import { FINALE_BOUT } from '../../../shared/lib/colosseum/colosseum-run';
import type { ColosseumMatchup, ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import { AssetService } from '../../services/asset.service';
import { MusicService } from '../../services/music/music.service';
import {
    ColosseumRunService,
    planBout,
    type ColosseumBoutPlan,
    type LiveBout,
} from '../../services/colosseum/colosseum-run.service';
import {
    ColosseumHudStore,
    type ColosseumWatch,
    type HopFighterView,
    type HopOrderChoice,
} from '../../services/colosseum/colosseum-hud.store';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { LogWriter, logRoster, type LogFighter } from '../../../shared/components/overlays/colosseum/colosseum-log.model';
import { hopInsLeft, hopMoveChoices, orderFor, type HopMoveChoice } from '../../../shared/lib/colosseum/colosseum-hop-in';
import type { ColosseumEvent } from '../../../shared/lib/colosseum/colosseum-types';
import type { EntityAction } from '../../../shared/lib/dungeon/turn-system/entity-types';
import { ColosseumPlacementStore } from '../../services/colosseum/colosseum-placement.store';
import { BaseScene } from '../base/base.scene';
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
import { PMD_DIRECTIONS } from '../../../shared/lib/dungeon/grid-util';
import {
    APRON,
    STAND_FACING,
    TILE,
    arenaLayout,
    crowdSlots,
    fitCamera,
    type ArenaLayout,
    type PropPlacement,
    type Stand,
} from './colosseum-layout';
import { ARENA_DARK, paintArena } from './colosseum-arena-paint';
import type { DegradeTier } from './colosseum-degrade';

/**
 * Marowak's Colosseum, phase 1 (doc 64 §10): a solo run over a pit.
 *
 * The arena is placeholder art built from SHIPPED pieces, never boxes: the
 * ground is painted (`colosseum-arena-paint.ts`: a packed-earth pit with
 * its markings, the paved apron, the pit wall, six stone tiers, the rim and
 * the dark outside), the crowd is real PMD sprites — hundreds of
 * them, stamped once per tier into one texture, so a packed bowl costs a
 * few draws a frame — and the dressing is CDN objects: braziers, torches,
 * rim flags, team banners, gate statues, the gong and its drums, with
 * Marowak and Hitmonchan hosting beside it. Phase 2's PixelLab arena
 * replaces the walls, the paint and the props; the presenter and the HUD
 * seam stay.
 *
 * Every Poké step goes through `ColosseumRunService` (one save transaction
 * each); this scene keeps the sand in step with the receipt and plays the
 * sealed bout through `ColosseumPresenter`.
 */

export interface ColosseumSceneData {
    /** Scene key to return to. Defaults to the Guild Grounds. */
    from?: string;
}

/** The crowd's species: small and common (one Idle frame each, stamped). */
const CROWD_SPECIES = [
    'Pikachu', 'Eevee', 'Meowth', 'Psyduck', 'Machop', 'Marill',
    'Jigglypuff', 'Teddiursa', 'Phanpy', 'Wooper', 'Zigzagoon', 'Shinx',
    'Bidoof', 'Pidgey', 'Rattata', 'Oddish', 'Poliwag', 'Sentret',
] as const;
const CROWD_ANIMATIONS = ['Idle'] as const;

/** The hosts on the north apron: Marowak by the gong, Hitmonchan calling the gates. */
const HOSTS = ['Marowak', 'Hitmonchan'] as const;

/**
 * Design-space room the overlay takes (`colosseum-hud.component`): the top
 * bar, and between bouts the phase panel down the right (it was a 380 px
 * band along the bottom, which held the pit to 1.5x; down the side the pit
 * gets the full height).
 */
export const HUD_TOP_PX = 72;
/** The placement panel's column on the right (design px), kept clear of the pit. */
export const PLACEMENT_PANEL_PX = 440;
/** The ring texture and the darkness outside the bowl. */
const DARK_HEX = `#${ARENA_DARK.map(c => c.toString(16).padStart(2, '0')).join('')}`;
export const HUD_SCOREBOARD_PX = 96;
/** The kit and log panels' width, on the right, which the camera keeps clear of. */
export const HUD_SIDE_PANEL_PX = 560;
/** The hop-in's order panel, over the scoreboard, while the bout waits on it. */
export const HUD_HOP_PANEL_PX = 400;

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

interface HostBody {
    driver: PMDAnimationDriver;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
}

/** One stand's crowd, stamped into one texture that sways and cheers as a stand. */
interface CrowdStrip {
    stand: Stand;
    image: Phaser.GameObjects.RenderTexture;
    baseY: number;
    bodies: number;
}

/** One loaded crowd species: its Idle atlas, read for a frame per facing. */
interface CrowdSheet {
    atlas: string;
}

export class ColosseumScene extends BaseScene {
    private readonly runService = inject(ColosseumRunService);
    private readonly hud = inject(ColosseumHudStore);
    private readonly placement = inject(ColosseumPlacementStore);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly particleLoader = inject(ParticleLoaderService);
    private readonly assets = inject(AssetService);
    private readonly music = inject(MusicService);
    private readonly trans = inject(TranslationService);
    private readonly battleSfx = inject(BattleSfxService);

    private returnTo: string = Scenes.DistrictNorth;
    private visitId = 0;
    private reducedMotion = false;
    private layout: ArenaLayout | null = null;
    private propObjects: Phaser.GameObjects.GameObject[] = [];
    private paint: Phaser.GameObjects.Image | null = null;
    private startLines: Phaser.GameObjects.Image[] = [];
    private crowdSheets: CrowdSheet[] | null = null;
    private crowd: CrowdStrip[] = [];
    private hosts: HostBody[] = [];
    /** The action camera's current zoom step and when it last changed. */
    private actionZoom = 0;
    private actionZoomAt = 0;
    private presenter: ColosseumPresenter | null = null;
    private stagedMatchupId: string | null = null;
    private boutRunning = false;
    private speed: ColosseumSpeed = BALANCE.colosseumPresenter.soloSpeed as ColosseumSpeed;
    private forcedTier: DegradeTier | null = null;
    private unbindHud: (() => void) | null = null;
    private lastFrameStats: PresenterFrameStats | null = null;
    private syncing: Promise<void> = Promise.resolve();
    /** The hop-in prompt the bout is paused on: its resolver and its choices. */
    private hopWait: { resolve: (choice: HopOrderChoice | string | null) => void; choices: HopMoveChoice[] } | null = null;
    /** The placement phase's drawing: the area, then the cursor on top. */
    private placeGrid: Phaser.GameObjects.Graphics | null = null;
    private placeCursor: Phaser.GameObjects.Graphics | null = null;
    private drawnEdit: FormationEdit | null = null;
    /** The staged line-up: fighter ids per side, in matchup order. */
    private stagedIds: Record<ColosseumSide, string[]> = { red: [], blue: [] };

    constructor() {
        super(Scenes.Colosseum);
    }

    protected override onInit(data?: object): void {
        const from = (data as ColosseumSceneData | undefined)?.from;
        this.returnTo = from && from !== Scenes.Colosseum ? from : Scenes.DistrictNorth;
    }

    protected override onPreload(): void {
        this.particleLoader.preloadManifest(this);
        const keys = new Set<string>(arenaLayout(16, 10).props.map(p => p.key));
        keys.add('Festival_Koi_Flag.None');
        for (const key of keys) {
            if (!this.textures.exists(key)) this.load.image(key, this.assets.getAssetUrl(`objects/${key}.png`));
        }
    }

    private visitActive(visit: number): boolean {
        return visit === this.visitId && this.scene.isActive();
    }

    protected override async onCreate(): Promise<void> {
        const visit = ++this.visitId;
        this.reducedMotion = prefersReducedMotion();
        this.particleLoader.initFromCache(this);
        this.cameras.main.setBackgroundColor(DARK_HEX);
        this.unbindHud = this.hud.bind({
            buyIn: amount => this.act(() => this.runService.buyIn(amount)),
            bet: (side, stake) => this.bet(side, stake),
            spoils: (pick, replace) => this.act(() => this.runService.spoils(pick, replace)),
            buyStall: (pick, replace) => this.act(() => this.runService.buyStall(pick, replace)),
            leaveStall: () => this.act(() => this.runService.leaveStall()),
            acceptFinale: () => this.act(() => this.runService.acceptFinale()),
            cashOut: () => this.act(() => this.runService.cashOut()),
            continueAfterSettle: () => {
                this.hud.setSettled(null);
                this.hud.setStage('ready');
                this.queueSync();
            },
            setSpeed: speed => this.setSpeed(speed),
            leave: () => this.leave(),
            hopClaim: id => this.answerHop(id),
            hopOrder: choice => this.answerHop(choice),
            hopPreview: (marks, selected) => this.presenter?.setMarks(marks, selected),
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
        this.input.keyboard?.on('keydown-ESC', () => {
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

        await this.runService.enter();
        if (!this.visitActive(visit)) return;
        const r = this.runService.receipt();
        const pit = this.pitFor(r && !r.paid ? this.runService.currentRow()?.matchup ?? null : null);
        this.buildArena(pit.w, pit.h);
        this.presenter = this.makePresenter();
        void this.spawnCrowd(visit);
        this.hud.setStage('ready');
        await this.sync();
    }

    protected override onUpdate(time: number, delta: number): void {
        this.presenter?.update(time, delta);
        this.refitOnViewChange();
        this.drawPlacement(time);
        if (this.boutRunning && this.hud.stage() === 'watching') this.trackAction(time, delta);
    }

    protected override onShutdown(): void {
        this.placement.close(null);
        this.placeGrid = null;
        this.placeCursor = null;
        this.drawnEdit = null;
        this.presenter?.stop();
        this.presenter?.destroy();
        this.presenter = null;
        this.propObjects = [];
        this.paint = null;
        this.startLines = [];
        this.crowdSheets = null;
        this.crowd = [];
        this.hosts = [];
        this.layout = null;
        this.stagedMatchupId = null;
        this.boutRunning = false;
        this.hopWait = null;
        this.unbindHud?.();
        this.unbindHud = null;
    }

    // ─── The arena ─────────────────────────────────────────────────────────

    private pitFor(matchup: ColosseumMatchup | null): { w: number; h: number } {
        if (matchup) return matchup.pit;
        const [w, h] = BALANCE.colosseum.ladder[0]!.pit;
        return { w, h };
    }

    private buildArena(pitW: number, pitH: number): void {
        if (this.layout && this.layout.pit.w === pitW && this.layout.pit.h === pitH) return;
        this.layout = arenaLayout(pitW, pitH);
        this.paintGround(this.layout);
        this.placeProps(this.layout.props);
        this.stampCrowd();
        this.placeHosts();
        this.frameCamera(false);
    }

    /** The painted ground, one texture per pit size, cached for the session. */
    private paintGround(layout: ArenaLayout): void {
        this.paint?.destroy();
        for (const line of this.startLines) line.destroy();
        const key = `colosseum-ground-${layout.pit.w}x${layout.pit.h}`;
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
        let phase = 0;
        for (const p of props) {
            if (!this.textures.exists(p.key)) continue;
            const img = this.add.image(p.x, p.y, p.key).setOrigin(0.5, 1).setDepth(DEPTH.prop + p.y / 10_000);
            if (p.tint) img.setTint(p.tint);
            if (p.flipX) img.setFlipX(true);
            this.propObjects.push(img);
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

    /** Load the crowd's and the hosts' sheets once a visit, then fill the stands. */
    private async spawnCrowd(visit: number): Promise<void> {
        const load = async (species: string) => {
            try {
                const info = getPMDSpriteInfo(species);
                return await this.pokemonLoader.loadPokemon(this, info.spriteId, species, { animations: CROWD_ANIMATIONS });
            } catch {
                return null;
            }
        };
        const [crowd, hosts] = await Promise.all([
            Promise.all(CROWD_SPECIES.map(load)),
            Promise.all(HOSTS.map(load)),
        ]);
        if (!this.visitActive(visit)) return;
        this.crowdSheets = crowd
            .map(manager => (manager ? { atlas: manager.getAnimTextureKey('Idle') } : null))
            .filter((sheet): sheet is CrowdSheet => !!sheet && this.textures.exists(sheet.atlas));
        this.hosts = [];
        for (const manager of hosts) {
            if (!manager) continue;
            const driver = new PMDAnimationDriver(this, manager, undefined, 'intended-only');
            const { sprite, shadow } = driver.initSprites(0, 0);
            driver.ensureAnimations();
            this.hosts.push({ driver, sprite, shadow });
        }
        this.stampCrowd();
        this.placeHosts();
    }

    /**
     * Fill every tier: each body is one Idle frame stamped into its tier's
     * texture, front to back, the back tiers a touch smaller and dimmer. A
     * tier is then one image, so a bowl of hundreds costs a few dozen draws
     * and its sheets can be swept by the next scene without a frame to lose.
     */
    private stampCrowd(): void {
        for (const strip of this.crowd) strip.image.destroy();
        this.crowd = [];
        const layout = this.layout;
        const sheets = this.crowdSheets;
        if (!layout || !sheets || sheets.length === 0) return;
        const P = BALANCE.colosseumPresenter;
        let phase = 0;
        // One texture per stand, not per tier: a tier's texture has to reach
        // a body's height above its row, so per-tier textures overlapped
        // and doubled the pixels drawn each frame (2–4 ms at a Finale).
        for (const stand of ['north', 'south', 'west', 'east'] as const) {
            const bodies = layout.strips
                .filter(strip => strip.stand === stand)
                .flatMap(strip => crowdSlots(strip, P.crowdSpacingPx).map(slot => ({ ...slot, row: strip.row })))
                .sort((a, b) => a.y - b.y || a.x - b.x);
            if (bodies.length === 0) continue;
            // Tight: a body reaches ~16 px either side and ~36 px above its feet.
            const x0 = Math.min(...bodies.map(b => b.x)) - 20;
            const y0 = Math.min(...bodies.map(b => b.y)) - 40;
            const x1 = Math.max(...bodies.map(b => b.x)) + 20;
            const y1 = Math.max(...bodies.map(b => b.y)) + 6;
            const rt = this.add.renderTexture(x0, y0, Math.ceil(x1 - x0), Math.ceil(y1 - y0)).setOrigin(0, 0);
            rt.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
            const dir = PMD_DIRECTIONS.indexOf(STAND_FACING[stand]);
            for (const body of bodies) {
                const sheet = sheets[body.pick % sheets.length]!;
                const frame = this.crowdFrame(sheet.atlas, dir);
                if (!frame) continue;
                // Each tier back a touch smaller and dimmer than the one in front.
                const scale = 1 - body.row * P.crowdRowShrink;
                const shade = 1 - body.row * P.crowdRowDim;
                const tint = Phaser.Display.Color.GetColor(255 * shade, 248 * shade, 236 * shade);
                rt.stamp(this.crowdShadowTexture(), undefined, body.x - x0, body.y - y0, { alpha: 0.4, scale });
                rt.stamp(sheet.atlas, frame, body.x - x0, body.y - y0 - 9 * scale, { scale, tint });
            }
            rt.render();
            // North sits behind everything in the pit; south in front of its apron.
            rt.setDepth(DEPTH.crowd + y1 / 10_000);
            this.crowd.push({ stand, image: rt, baseY: y0, bodies: bodies.length });
            if (!this.reducedMotion) {
                // Each stand sways on its own beat: the bowl never moves as one.
                phase += 0.61;
                this.tweens.add({
                    targets: rt,
                    y: y0 - 1.5,
                    duration: 360 + ((phase * 977) % 200),
                    yoyo: true,
                    repeat: -1,
                    ease: 'Sine.easeInOut',
                    delay: (phase * 433) % 400,
                });
            }
        }
    }

    /** The Idle frame for a facing, or the first direction the sheet has. */
    private crowdFrame(atlas: string, dir: number): string | null {
        for (const d of [dir, 0]) {
            const name = `Idle-Anim_${String(Math.max(0, d)).padStart(3, '0')}_000.png`;
            if (this.textures.getFrame(atlas, name)) return name;
        }
        return null;
    }

    /** A small soft shadow under each body, generated once. */
    private crowdShadowTexture(): string {
        const key = 'colosseum-crowd-shadow';
        if (this.textures.exists(key)) return key;
        const g = this.make.graphics({ x: 0, y: 0 }, false);
        g.fillStyle(0x000000, 1);
        g.fillEllipse(8, 3, 16, 6);
        g.generateTexture(key, 16, 6);
        g.destroy();
        return key;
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

    /** The stands cheer: a wave round the bowl (or one stand), higher for a bigger moment. */
    private cheer(share: number, stand?: Stand): void {
        if (this.reducedMotion) return;
        let delay = 0;
        for (const strip of this.crowd) {
            if (stand && strip.stand !== stand) continue;
            this.time.delayedCall(delay, () => {
                if (!strip.image.active) return;
                this.tweens.add({
                    targets: strip.image,
                    y: strip.baseY - 2 - Math.round(5 * share),
                    duration: 140,
                    yoyo: true,
                    repeat: 1,
                    ease: 'Quad.easeOut',
                });
            });
            delay += 90;
        }
        if (stand || !this.layout) return;
        this.hosts.forEach((host, i) => {
            const spot = this.layout!.hosts[i];
            if (!host.sprite.active || !spot) return;
            this.tweens.add({ targets: host.sprite, y: spot.y - 15, duration: 140, yoyo: true, ease: 'Quad.easeOut' });
        });
    }

    // ─── Camera ────────────────────────────────────────────────────────────

    /**
     * Fit the camera: between bouts the pit, the apron and the front tiers
     * above the betting panel; while a bout plays the pit and its apron under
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
     * The screen the camera may use, in design px: under the top bar, above
     * the scoreboard while a bout plays (and above the hop-in's order panel
     * while the bout waits on it), and left of the right-hand panel whenever
     * one is up (the phase panel between bouts, the kit or the log).
     */
    private view(stage: 'ready' | 'watching'): { x: number; y: number; w: number; h: number } {
        const watching = stage === 'watching';
        const side = !watching || this.hud.panel() !== null ? HUD_SIDE_PANEL_PX : 0;
        const bottom = watching ? HUD_SCOREBOARD_PX + (this.hud.hop() ? HUD_HOP_PANEL_PX : 0) : 16;
        return { x: 0, y: HUD_TOP_PX, w: 1920 - side, h: 1080 - HUD_TOP_PX - bottom };
    }

    private watchView(): { x: number; y: number; w: number; h: number } {
        return this.view('watching');
    }

    /** The camera's room changed (a panel opened or closed): re-fit. */
    private viewKey = '';
    private refitOnViewChange(): void {
        const key = `${this.hud.stage()}:${this.hud.panel()}:${this.hud.hop() ? 1 : 0}`;
        if (key === this.viewKey) return;
        const first = this.viewKey === '';
        this.viewKey = key;
        if (!first && this.layout && !this.boutRunning) this.frameCamera(true);
        // While a bout runs the action camera re-fits on its own next frame.
        if (this.boutRunning) this.actionZoomAt = 0;
    }

    private cameraFit(stage: 'ready' | 'watching' | 'placing'): { zoom: number; centerX: number; centerY: number } {
        const layout = this.layout!;
        // The pit and its apron, the hosts' row included (owner 2026-10-26:
        // "zoom in more"; the stands show at the edges, the fighters are the
        // subject). Between bouts a tile more, for the line-up at the gates;
        // while placing, the pit itself, beside the placement panel.
        const margin = stage === 'ready' ? APRON + 1 : APRON;
        const world = {
            x: (layout.pit.x - margin) * TILE,
            y: (layout.pit.y - margin) * TILE,
            w: (layout.pit.w + margin * 2) * TILE,
            h: (layout.pit.h + margin * 2) * TILE,
        };
        const view =
            stage === 'placing'
                ? { x: 0, y: HUD_TOP_PX, w: 1920 - PLACEMENT_PANEL_PX, h: 1080 - HUD_TOP_PX - 16 }
                : this.view(stage);
        return fitCamera(world, view, BALANCE.colosseumPresenter.zoomSteps);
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
        const hostsFit = fitCamera(withHosts, this.watchView(), P.zoomSteps);
        const actionFit = fitCamera(actionOnly, this.watchView(), P.zoomSteps);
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
        const target = fitCamera(rect, this.watchView(), [this.actionZoom]);
        const k = Math.min(1, delta / 260);
        cam.centerOn(cam.midPoint.x + (target.centerX - cam.midPoint.x) * k, cam.midPoint.y + (target.centerY - cam.midPoint.y) * k);
    }

    // ─── The run ───────────────────────────────────────────────────────────

    private makePresenter(): ColosseumPresenter {
        const layout = this.layout!;
        const visit = this.visitId;
        return new ColosseumPresenter(
            this,
            { pokemonLoader: this.pokemonLoader, isActive: () => this.visitActive(visit) },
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
            this.stagedMatchupId = null;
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

    /** Bring the sand in line with the receipt: reveal, replay, or rest. */
    private async sync(): Promise<void> {
        if (this.boutRunning || this.hud.stage() === 'settled' || !this.presenter) return;
        const phase = this.runService.phase();
        if (phase === 'bout') {
            await this.playSealedBout();
            return;
        }
        if (phase === 'bet') {
            const row = this.runService.currentRow();
            if (row && row.matchup.id !== this.stagedMatchupId) await this.reveal(row.matchup);
        }
        this.frameCamera(true);
    }

    /** Both sides walk out to their gates for the scouting look. */
    private async reveal(matchup: ColosseumMatchup): Promise<void> {
        this.ensurePit(matchup.pit);
        this.frameCamera(true);
        // Red fights from the west gate and Blue from the east, always: the
        // sides line up where they will fight.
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
        this.stagedMatchupId = matchup.id;
        this.stagedIds = {
            red: opening.filter(e => plan.sides.get(e.id) === 'red').map(e => e.id),
            blue: opening.filter(e => plan.sides.get(e.id) === 'blue').map(e => e.id),
        };
        this.startLinesFor(plan);
        await this.presenter!.stage(plan);
        this.cheer(0.5);
    }

    /**
     * Lock a bet: first the placement phase (doc 64 §1.6), where the player
     * arranges the side they backed, then the sealed bet with that
     * formation. Back from the placement returns to the bet panel with
     * nothing staked.
     */
    private async bet(side: ColosseumSide, stake: number): Promise<boolean> {
        const row = this.runService.currentRow();
        if (!row || !this.presenter) return false;
        await this.syncing;
        if (this.stagedMatchupId !== row.matchup.id) await this.reveal(row.matchup);
        if (!this.scene.isActive()) return false;
        const edit = openFormation(side, row.matchup[side].length, row.matchup.pit);
        this.hud.setStage('placing');
        this.frameCamera(true);
        const labels = row.matchup[side].map(f =>
            this.trans.instant('story.colosseum.place.fighter', { species: f.species, level: f.level }),
        );
        const line = this.runService.currentLine();
        const outcome = await this.placement.open(edit, labels, {
            line: line ? line[side] : 0,
            price: (tiles, opts) =>
                this.runService.priceFormation(side, tiles, { ...opts, cancelled: () => opts.cancelled() || !this.scene.isActive() }),
        });
        this.restageDefault(side, edit);
        if (!this.scene.isActive()) return false;
        if (!outcome) {
            this.hud.setStage('ready');
            this.frameCamera(true);
            return false;
        }
        const ok = await this.runService.placeBet(side, stake, outcome.tiles);
        if (ok && outcome.tiles) this.showFormation(side, outcome.tiles);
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

    /** Stand the backed side on `tiles` (the sealed bout re-stages from its plan anyway). */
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
     * tile grid, the held fighter's home tile, and the cursor, a thick gold
     * frame on a dark keyline that pulses (still under reduced motion), and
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
            g.lineStyle(1, 0xffffff, 0.35);
            for (let x = area.x0; x <= area.x1 + 1; x++) g.lineBetween(px(x), py(area.y0), px(x), py(area.y1 + 1));
            for (let y = area.y0; y <= area.y1 + 1; y++) g.lineBetween(px(area.x0), py(y), px(area.x1 + 1), py(y));
            g.lineStyle(3, tint, 0.95);
            g.strokeRect(px(area.x0), py(area.y0), (area.x1 - area.x0 + 1) * TILE, (area.y1 - area.y0 + 1) * TILE);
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
        const pulse = this.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(time / 160);
        const x = px(edit.cursor.x);
        const y = py(edit.cursor.y);
        c.lineStyle(6, CURSOR_KEYLINE, 0.9);
        c.strokeRect(x - 1, y - 1, TILE + 2, TILE + 2);
        c.lineStyle(4, CURSOR_GOLD, pulse);
        c.strokeRect(x, y, TILE, TILE);
        // Corner ticks outside the frame: the cursor reads even over a body.
        c.fillStyle(CURSOR_GOLD, pulse);
        const k = 6;
        for (const [cx, cy, sx, sy] of [
            [x - 4, y - 4, 1, 1],
            [x + TILE + 4, y - 4, -1, 1],
            [x - 4, y + TILE + 4, 1, -1],
            [x + TILE + 4, y + TILE + 4, -1, -1],
        ] as const) {
            c.fillRect(Math.min(cx, cx + sx * k), cy - (sy < 0 ? 2 : 0), k, 2);
            c.fillRect(cx - (sx < 0 ? 2 : 0), Math.min(cy, cy + sy * k), 2, k);
        }
    }

    /**
     * Play the open bet's sealed bout, then settle it (once). A bout whose
     * hop-in bell rings plays LIVE (`openLiveBout`): each turn is simulated
     * as it comes, so it can wait on the player's order first; any other
     * bout plays its sealed plan. Both are the same `ColosseumSim` run from
     * the same seed with the same saved orders, so the settle (which re-runs
     * the plan) agrees with what was shown.
     */
    private async playSealedBout(): Promise<void> {
        const plan = this.runService.openBoutPlan();
        const bet = this.runService.receipt()?.bet;
        if (!plan || !bet) {
            // The row left the bank (a new build mid-run): settle as a push.
            if (bet) await this.runService.settle(bet.seed);
            return;
        }
        const bell = this.runService.hopInBellTurn();
        const live = bell !== null ? this.runService.openLiveBout() : null;
        if (live && bell !== null) {
            await this.playBout({ matchup: plan.matchup, opening: live.opening, sides: live.sides, backed: plan.backed }, this.liveSource(live, bet.seed, bell), false);
        }
        else await this.playBout(plan, planSource(plan), false);
        const settled = await this.runService.settle(bet.seed);
        if (settled) {
            const last = this.runService.receipt()?.last ?? null;
            this.hud.setSettled(last);
            this.hud.setStage('settled');
        } else {
            this.hud.setStage('ready');
        }
        this.presenter?.setPilot(null);
        this.frameCamera(true);
    }

    /**
     * A live bout's turns. Before the bell's turn it asks which fighter to
     * take (once: the answer is saved); from then on, before each turn the
     * pilot acts, it asks for the order and saves it, and only then steps.
     * A reload finds both saved and replays them without asking again.
     */
    private liveSource(live: LiveBout, seed: number, bell: number): TurnSource {
        return async () => {
            if (live.sim.result) return null;
            const turn = live.nextTurn();
            if (turn >= bell && !this.runService.receipt()?.bet?.hop) {
                const id = await this.askClaim(live, turn);
                if (!this.boutRunning) return null;
                await this.runService.answerHopIn(seed, id);
                const pilot = this.runService.receipt()?.bet?.hop?.id ?? null;
                this.presenter?.setPilot(pilot);
                this.hud.appendLog([
                    pilot
                        ? this.logWriter!.line(turn, 'hopClaim', { who: this.logRoster.get(pilot)?.label ?? pilot }, live.sides.get(pilot))
                        : this.logWriter!.line(turn, 'hopDecline'),
                ]);
            }
            const hop = this.runService.receipt()?.bet?.hop;
            if (hop?.id) {
                this.presenter?.setPilot(live.sim.entities.find(e => e.id === hop.id && e.stats.hp > 0) ? hop.id : null);
                const saved = hop.orders.some(o => o.turn === turn);
                if (turn >= hop.at && !saved && live.sim.actsNextTurn(hop.id)) {
                    const action = await this.askOrder(live, hop.id, turn);
                    if (!this.boutRunning) return null;
                    const order = orderFor(turn, action);
                    await this.runService.saveHopOrder(seed, order);
                    if (order.auto) this.hud.appendLog([this.logWriter!.line(turn, 'hopAuto')]);
                }
            }
            return live.step();
        };
    }

    private fighterView(live: LiveBout, id: string): HopFighterView {
        const e = live.sim.entities.find(f => f.id === id)!;
        return { id, species: e.speciesName, label: this.logRoster.get(id)?.label ?? e.speciesName, hp: e.stats.hp, maxHp: e.stats.maxHp };
    }

    /** The bell: pause, list the backed side's standing fighters, wait for the pick. */
    private askClaim(live: LiveBout, turn: number): Promise<string | null> {
        const backed = this.runService.receipt()?.bet?.side;
        const r = this.runService.receipt();
        const fighters = live.sim.entities
            .filter(e => e.stats.hp > 0 && live.sides.get(e.id) === backed)
            .map(e => this.fighterView(live, e.id));
        if (!r || fighters.length === 0) return Promise.resolve(null);
        return new Promise(resolve => {
            this.hopWait = { resolve: v => resolve(typeof v === 'string' && fighters.some(f => f.id === v) ? v : null), choices: [] };
            this.hud.setHop({ phase: 'claim', turn, left: hopInsLeft(r), fighters });
        });
    }

    /** The pilot's turn: pause, offer its four moves and their targets, wait. */
    private askOrder(live: LiveBout, id: string, turn: number): Promise<EntityAction | null> {
        const entity = live.sim.entities.find(e => e.id === id)!;
        const side = live.sides.get(id);
        const foes = live.sim.entities.filter(e => e.stats.hp > 0 && live.sides.get(e.id) !== side);
        const choices = hopMoveChoices(entity, foes, live.sim.context);
        const moves = choices.map(c => ({
            move: c.move,
            usable: c.usable,
            ...(c.pp !== undefined ? { pp: c.pp } : {}),
            self: c.self,
            targets: c.targets.map(t => ({ ...this.fighterView(live, t.id), reach: t.reach, distance: t.distance })),
        }));
        return new Promise(resolve => {
            this.hopWait = {
                choices,
                resolve: v => {
                    if (v === 'wait') resolve({ type: 'wait' });
                    else if (v && typeof v === 'object') {
                        const c = choices[v.move];
                        if (!c || !c.usable) return resolve(null);
                        if (c.self || v.target === null) {
                            resolve({ type: 'attack', moveName: c.move, direction: entity.direction });
                            return;
                        }
                        resolve(c.targets[v.target]?.action ?? null);
                    } else resolve(null);
                },
            };
            this.hud.setHop({ phase: 'order', turn, pilot: this.fighterView(live, id), moves });
        });
    }

    /** The HUD answered the hop-in prompt the bout is waiting on. */
    private answerHop(choice: HopOrderChoice | string | null): void {
        const wait = this.hopWait;
        if (!wait) return;
        this.hopWait = null;
        this.hud.setHop(null);
        this.presenter?.setMarks([], null);
        wait.resolve(choice);
    }

    private logWriter: LogWriter | null = null;
    private logRoster: ReadonlyMap<string, LogFighter> = new Map();

    private async playBout(staging: BoutStaging & Pick<ColosseumBoutPlan, 'matchup'>, source: TurnSource, exhibition: boolean): Promise<PresenterFrameStats | null> {
        const presenter = this.presenter;
        if (!presenter) return null;
        this.boutRunning = true;
        try {
            const bodies = staging.opening.length;
            this.ensurePit(staging.matchup.pit);
            this.hud.setStage('watching');
            this.hud.startBout();
            this.logRoster = logRoster(staging.opening, staging.sides);
            this.logWriter = new LogWriter(this.logRoster);
            this.frameCamera(true);
            this.startLinesFor(staging);
            await this.presenter!.stage(staging);
            this.presenter!.resetFrameStats();
            this.presenter!.setPilot(this.runService.receipt()?.bet?.hop?.id ?? null);
            const turnLimit = colosseumTurnLimit(bodies);
            const title = this.boutTitle(staging.matchup);
            const kitSides = exhibition ? [] : (['red', 'blue'] as const).filter(side => side === staging.backed && (this.runService.receipt()?.run.kit.length ?? 0) > 0);
            this.hud.appendLog(kitSides.map(side => this.logWriter!.line(0, 'kit', { n: this.runService.receipt()?.run.kit.length ?? 0, side }, side)));
            const publish = (turn: number) => {
                const summary = this.presenter!.sideSummary();
                const watch: ColosseumWatch = {
                    title,
                    turn,
                    turnLimit,
                    backed: staging.backed ?? null,
                    ...summary,
                    speed: this.speed,
                    exhibition,
                };
                this.hud.setWatch(watch);
                return summary;
            };
            const first = publish(0);
            this.hud.pushSample({ turn: 0, red: first.red, blue: first.blue });
            this.cheer(0.6);
            let lastStanding = { red: first.red.standing, blue: first.blue.standing };
            let lastTurn = 0;
            const result = await this.presenter!.play(source, {
                onTurn: turn => {
                    // The sim's last step ends the bout before it writes the
                    // turn's marker, so that batch carries no number: it is
                    // the turn after the one before.
                    lastTurn = turn > 0 ? turn : lastTurn + 1;
                    publish(lastTurn);
                },
                onTurnPlayed: (events: readonly ColosseumEvent[]) => {
                    const s = publish(lastTurn);
                    this.hud.pushSample({ turn: lastTurn, red: s.red, blue: s.blue });
                    this.hud.appendLog(this.logWriter!.turn(events, lastTurn));
                    // A KO: that side's fans gasp, the other stand cheers.
                    if (s.red.standing < lastStanding.red) this.cheer(0.35, 'south');
                    if (s.blue.standing < lastStanding.blue) this.cheer(0.35, 'north');
                    lastStanding = { red: s.red.standing, blue: s.blue.standing };
                },
            });
            if (result) {
                publish(lastTurn);
                this.presenter!.celebrate(result.winner);
            }
            this.cheer(0.9);
            this.lastFrameStats = this.presenter!.frameStats();
            return this.lastFrameStats;
        } finally {
            this.boutRunning = false;
            if (this.hopWait) this.answerHop(null);
        }
    }

    private boutTitle(matchup: ColosseumMatchup): string {
        if (matchup.bout >= FINALE_BOUT) return this.trans.instant('story.colosseum.title.finale');
        return this.trans.instant('story.colosseum.title.bout', { n: matchup.bout + 1 });
    }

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
     * Play bout `bout` of the card drawn by `seed` as an exhibition: no
     * Poké, no receipt (`__pmdTestApi.colosseumExhibition`, the Finale
     * showcase). Resolves with the presenter's frame report.
     */
    async debugColosseumExhibition(bout: number, seed: number): Promise<PresenterFrameStats | null> {
        if (this.boutRunning || this.runService.phase() === 'bout') return null;
        const row = this.runService.previewRow(bout, seed);
        if (!row) return null;
        const plan = planBout(row.matchup, seed, {});
        const stats = await this.playBout(plan, planSource(plan), true);
        this.stagedMatchupId = null;
        this.hud.setWatch(null);
        this.hud.setStage('ready');
        this.frameCamera(true);
        return stats;
    }

    debugColosseumState() {
        const r = this.runService.receipt();
        const sealed = this.runService.phase() === 'bout' ? this.runService.openBoutPlan() : null;
        return {
            money: this.runService.money(),
            phase: this.runService.phase(),
            run: r
                ? {
                      id: r.id,
                      rev: r.rev,
                      bout: r.run.bout,
                      purse: r.run.purse,
                      paid: r.paid,
                      bet: r.bet ? { side: r.bet.side, stake: r.bet.stake, seed: r.bet.seed } : null,
                      last: r.last,
                  }
                : null,
            /** The sealed bout's winner, read from the service's own plan (null: a draw or no bout). */
            sealedWinner: sealed ? sealed.result.winner : null,
            stage: this.hud.stage(),
            boutRunning: this.boutRunning,
            speed: this.speed,
            tier: this.presenter?.tier ?? null,
            pit: this.layout ? { w: this.layout.pit.w, h: this.layout.pit.h } : null,
            crowd: this.crowd.reduce((n, strip) => n + strip.bodies, 0),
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
