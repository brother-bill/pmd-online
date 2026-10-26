import Phaser from 'phaser';
import { inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_BGM } from '../../../shared/config/music-registry';
import { AppEvents } from '../../../shared/events';
import { Tile, TerrainType } from '../../../shared/lib/dungeon-mystery';
import { SimpleDungeonRenderer } from '../../../shared/lib/dungeon/dungeon-renderer/simple-dungeon-renderer';
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { ParticleLoaderService } from '../../../shared/lib/dungeon/particle/particle-loader.service';
import { playParticleEvent } from '../../../shared/lib/dungeon/particle/play-particle-event';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { ColosseumSim, colosseumTurnLimit } from '../../../shared/lib/colosseum/colosseum-sim';
import { FINALE_BOUT } from '../../../shared/lib/colosseum/colosseum-run';
import type { ColosseumMatchup, ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import { AssetService } from '../../services/asset.service';
import { MusicService } from '../../services/music/music.service';
import {
    ColosseumRunService,
    planBout,
    type ColosseumBoutPlan,
} from '../../services/colosseum/colosseum-run.service';
import { ColosseumHudStore } from '../../services/colosseum/colosseum-hud.store';
import { BaseScene } from '../base/base.scene';
import { ColosseumPresenter, type ColosseumSpeed, type PresenterFrameStats } from './colosseum-presenter';
import { TILE, arenaLayout, fitCamera, pickSeats, type ArenaLayout, type PropPlacement, type Seat } from './colosseum-layout';
import type { DegradeTier } from './colosseum-degrade';

/**
 * Marowak's Colosseum, phase 1 (doc 64 §10): a solo run over a pit.
 *
 * The arena is placeholder art built from SHIPPED pieces, never boxes: the
 * pit and its terraces are a dungeon floor tileset (`GreatCanyon`'s sand
 * and red rock), the crowd is real PMD sprites, and the dressing is CDN
 * objects — braziers, torches, rim flags, team banners, gate statues, the
 * gong and its drums. Phase 2's PixelLab arena replaces the tiles and props;
 * the presenter and the HUD seam stay.
 *
 * Every Poké step goes through `ColosseumRunService` (one save transaction
 * each); this scene keeps the sand in step with the receipt and plays the
 * sealed bout through `ColosseumPresenter`.
 */

export interface ColosseumSceneData {
    /** Scene key to return to. Defaults to the Guild Grounds. */
    from?: string;
}

/** The pit's tileset: sand floor, red canyon rock. */
export const COLOSSEUM_TILESET = 'GreatCanyon';

/** The live crowd's species: small and common (Idle sheets only; the cheer is a tween). */
const CROWD_SPECIES = [
    'Pikachu', 'Eevee', 'Meowth', 'Psyduck', 'Machop', 'Marill',
    'Jigglypuff', 'Teddiursa', 'Phanpy', 'Wooper', 'Zigzagoon', 'Shinx',
] as const;
const CROWD_ANIMATIONS = ['Idle'] as const;

/** The hosts on the north terrace: Marowak by the gong, Hitmonchan calling the gates. */
const HOSTS = [
    { species: 'Marowak', dx: -1 },
    { species: 'Hitmonchan', dx: 1 },
] as const;

/** Design-space heights the overlay takes (`colosseum-hud.component`). */
export const HUD_TOP_PX = 72;
export const HUD_PANEL_PX = 380;
export const HUD_SCOREBOARD_PX = 96;

const DEPTH = {
    floor: 0,
    glow: 5,
    prop: 30,
    crowd: 40,
} as const;

interface CrowdBody {
    species: string;
    driver: PMDAnimationDriver;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    seat: Seat | null;
    baseY: number;
}

export class ColosseumScene extends BaseScene {
    private readonly runService = inject(ColosseumRunService);
    private readonly hud = inject(ColosseumHudStore);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly particleLoader = inject(ParticleLoaderService);
    private readonly dungeonLoader = inject(DungeonLoaderService);
    private readonly assets = inject(AssetService);
    private readonly music = inject(MusicService);
    private readonly trans = inject(TranslationService);

    private returnTo: string = Scenes.DistrictNorth;
    private visitId = 0;
    private reducedMotion = false;
    private layout: ArenaLayout | null = null;
    private arenaRenderer: SimpleDungeonRenderer | null = null;
    private propObjects: Phaser.GameObjects.GameObject[] = [];
    private crowd: CrowdBody[] = [];
    private hosts: CrowdBody[] = [];
    private presenter: ColosseumPresenter | null = null;
    private stagedMatchupId: string | null = null;
    private boutRunning = false;
    private speed: ColosseumSpeed = BALANCE.colosseumPresenter.soloSpeed as ColosseumSpeed;
    private forcedTier: DegradeTier | null = null;
    private unbindHud: (() => void) | null = null;
    private lastFrameStats: PresenterFrameStats | null = null;
    private syncing: Promise<void> = Promise.resolve();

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
        this.cameras.main.setBackgroundColor('#2a140d');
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
        });
        this.hud.setStage('loading');
        this.onBus(AppEvents.PLAY_PARTICLE, data => {
            const cam = this.cameras.main;
            void playParticleEvent(this, this.particleLoader, data, { x: cam.midPoint.x, y: cam.midPoint.y });
        });
        this.input.keyboard?.on('keydown-ESC', () => {
            if (!this.boutRunning && this.hud.stage() !== 'loading') this.leave();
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

        const tileset = await this.dungeonLoader.load(this, COLOSSEUM_TILESET);
        if (!this.visitActive(visit)) return;
        if (!tileset) throw new Error(`Colosseum tileset missing: ${COLOSSEUM_TILESET}`);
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
    }

    protected override onShutdown(): void {
        this.presenter?.stop();
        this.presenter?.destroy();
        this.presenter = null;
        this.arenaRenderer?.destroy();
        this.arenaRenderer = null;
        this.propObjects = [];
        this.crowd = [];
        this.hosts = [];
        this.layout = null;
        this.stagedMatchupId = null;
        this.boutRunning = false;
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
        const { cells, gridW, gridH } = this.layout;
        // The canyon goes on past the rim: rock out to the edge of the
        // widest view either framing shows, so the bowl never floats in a
        // void (sized from the smaller of the two fits' zooms).
        const pad = this.rockPadding();
        const tiles: Tile[][] = [];
        for (let x = -pad.x; x < gridW + pad.x; x++) {
            const column: Tile[] = [];
            for (let y = -pad.y; y < gridH + pad.y; y++) {
                const tile = new Tile();
                const floor = cells[x]?.[y] === 'floor';
                tile.terrain_flags.terrain_type = floor ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
                tile.room_index = floor ? 0 : 0xff;
                column.push(tile);
            }
            tiles.push(column);
        }
        this.arenaRenderer?.destroy();
        this.arenaRenderer = new SimpleDungeonRenderer(
            this,
            gridW + pad.x * 2,
            gridH + pad.y * 2,
            COLOSSEUM_TILESET,
            this.dungeonLoader.atlasKey(COLOSSEUM_TILESET),
        );
        this.arenaRenderer.renderTiles(tiles);
        this.arenaRenderer.moveTo(-pad.x * TILE, -pad.y * TILE);
        this.placeProps(this.layout.props);
        this.seatCrowd();
        this.frameCamera(false);
    }

    /** Rock tiles beyond the rim, per side, to fill the canvas at either framing. */
    private rockPadding(): { x: number; y: number } {
        const layout = this.layout!;
        let x = 2;
        let y = 2;
        // Every framing this pit uses: how far its view reaches past the grid.
        for (const stage of ['ready', 'watching'] as const) {
            const fit = this.cameraFit(stage);
            const halfW = 1920 / 2 / fit.zoom;
            const halfH = 1080 / 2 / fit.zoom;
            const left = -(fit.centerX - halfW);
            const right = fit.centerX + halfW - layout.gridW * TILE;
            const top = -(fit.centerY - halfH);
            const bottom = fit.centerY + halfH - layout.gridH * TILE;
            x = Math.max(x, Math.ceil(Math.max(left, right) / TILE) + 1);
            y = Math.max(y, Math.ceil(Math.max(top, bottom) / TILE) + 1);
        }
        return { x, y };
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

    private crowdCount(bodies: number): number {
        const P = BALANCE.colosseumPresenter;
        return bodies >= P.crowdLargeFromBodies ? P.crowdLiveLarge : P.crowdLive;
    }

    private async spawnCrowd(visit: number): Promise<void> {
        const loads = await Promise.all(
            [...CROWD_SPECIES, ...HOSTS.map(h => h.species)].map(async species => {
                try {
                    const info = getPMDSpriteInfo(species);
                    const manager = await this.pokemonLoader.loadPokemon(this, info.spriteId, species, {
                        animations: CROWD_ANIMATIONS,
                    });
                    return { species, manager };
                } catch {
                    return { species, manager: null };
                }
            }),
        );
        if (!this.visitActive(visit)) return;
        const bySpecies = new Map<string, (typeof loads)[number]['manager']>(loads.map(l => [l.species, l.manager]));
        const make = (species: string): CrowdBody | null => {
            const manager = bySpecies.get(species);
            if (!manager) return null;
            const driver = new PMDAnimationDriver(this, manager, undefined, 'intended-only');
            const { sprite, shadow } = driver.initSprites(0, 0);
            driver.ensureAnimations();
            sprite.setName(`colosseum-crowd-${species}`);
            return { species, driver, sprite, shadow, seat: null, baseY: 0 };
        };
        const total = BALANCE.colosseumPresenter.crowdLive;
        for (let i = 0; i < total; i++) {
            const body = make(CROWD_SPECIES[(i * 5) % CROWD_SPECIES.length]!);
            if (body) this.crowd.push(body);
        }
        for (const host of HOSTS) {
            const body = make(host.species);
            if (body) this.hosts.push(body);
        }
        this.seatCrowd();
    }

    /** Put the crowd on this layout's seats (fewer bodies at 30v30, §3.7). */
    private seatCrowd(bodies = 0): void {
        const layout = this.layout;
        if (!layout) return;
        const count = Math.min(this.crowd.length, this.crowdCount(bodies));
        const seats = pickSeats(layout, count);
        this.crowd.forEach((body, i) => {
            const seat = seats[i] ?? null;
            body.seat = seat;
            const visible = !!seat;
            body.sprite.setVisible(visible);
            body.shadow.setVisible(visible);
            if (!seat) return;
            const x = seat.tx * TILE + TILE / 2;
            const y = seat.ty * TILE + TILE / 2 - 2;
            body.baseY = y;
            body.sprite.setPosition(x, y).setDepth(DEPTH.crowd + y / 10_000);
            body.shadow.setPosition(x, y).setDepth(DEPTH.crowd + y / 10_000 - 0.00005);
            body.driver.setIdle(seat.facing);
        });
        // The hosts stand either side of the gong on the north terrace.
        const gong = layout.props.find(p => p.role === 'gong');
        if (gong) {
            HOSTS.forEach((host, i) => {
                const body = this.hosts[i];
                if (!body) return;
                const x = gong.x + host.dx * TILE;
                const y = gong.y - TILE / 2;
                body.baseY = y;
                body.sprite.setPosition(x, y).setDepth(DEPTH.crowd + y / 10_000);
                body.shadow.setPosition(x, y).setDepth(DEPTH.crowd + y / 10_000 - 0.00005);
                body.driver.setIdle('down');
            });
        }
    }

    /** A wave of cheers: some of the crowd hop, staggered (reduced motion: none). */
    private cheer(share: number, stand?: Seat['stand']): void {
        if (this.reducedMotion) return;
        let delay = 0;
        for (const body of this.crowd) {
            if (!body.seat || !body.sprite.visible) continue;
            if (stand && body.seat.stand !== stand) continue;
            if (Math.random() > share) continue;
            this.time.delayedCall(delay, () => {
                if (!body.sprite.active) return;
                // A jump on the spot: the body leaves its shadow, which
                // shrinks a touch under it, then both settle back.
                this.tweens.add({
                    targets: body.sprite,
                    y: body.baseY - 7,
                    duration: 150,
                    yoyo: true,
                    repeat: 1,
                    ease: 'Quad.easeOut',
                });
                this.tweens.add({
                    targets: body.shadow,
                    scaleX: body.shadow.scaleX * 0.8,
                    scaleY: body.shadow.scaleY * 0.8,
                    duration: 150,
                    yoyo: true,
                    repeat: 1,
                    ease: 'Quad.easeOut',
                });
            });
            delay += 40;
        }
    }

    // ─── Camera ────────────────────────────────────────────────────────────

    /**
     * Fit the camera: the pit and its front terrace above the betting panel,
     * or the whole bowl under the scoreboard while a bout plays.
     */
    private frameCamera(animate: boolean): void {
        if (!this.layout) return;
        const fit = this.cameraFit(this.hud.stage() === 'watching' ? 'watching' : 'ready');
        const cam = this.cameras.main;
        if (!animate || this.reducedMotion) {
            cam.setZoom(fit.zoom);
            cam.centerOn(fit.centerX, fit.centerY);
            return;
        }
        cam.zoomTo(fit.zoom, 500, 'Sine.easeInOut', true);
        cam.pan(fit.centerX, fit.centerY, 500, 'Sine.easeInOut', true);
    }

    private cameraFit(stage: 'ready' | 'watching'): { zoom: number; centerX: number; centerY: number } {
        const layout = this.layout!;
        const watching = stage === 'watching';
        // The pit and its front terrace (the first crowd row, the braziers):
        // the stands behind fill whatever the screen shows beyond it, and a
        // Finale's fighters stay big enough to read (zoom 1.5, not 1).
        const margin = 2;
        // Between bouts the frame also takes in the north terrace's gong and
        // its hosts (and the row above them, where their heads reach), so the
        // top bar never sits over Marowak; while a bout plays the camera
        // closes in on the pit and the stands run on past the frame.
        const gong = layout.props.find(p => p.role === 'gong');
        const north = !watching && gong ? Math.max(margin, layout.pit.y - (Math.floor(gong.y / TILE) - 1)) : margin;
        const world = {
            x: (layout.pit.x - margin) * TILE,
            y: (layout.pit.y - north) * TILE,
            w: (layout.pit.w + margin * 2) * TILE,
            h: (layout.pit.h + north + margin) * TILE,
        };
        const view = watching
            ? { x: 0, y: HUD_TOP_PX, w: 1920, h: 1080 - HUD_TOP_PX - HUD_SCOREBOARD_PX }
            : { x: 0, y: HUD_TOP_PX, w: 1920, h: 1080 - HUD_TOP_PX - HUD_PANEL_PX };
        return fitCamera(world, view, BALANCE.colosseumPresenter.zoomSteps);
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
    private ensurePit(pit: { w: number; h: number }, bodies: number): void {
        const changed = !this.layout || this.layout.pit.w !== pit.w || this.layout.pit.h !== pit.h;
        if (changed) {
            this.presenter?.destroy();
            this.buildArena(pit.w, pit.h);
            this.presenter = this.makePresenter();
            this.stagedMatchupId = null;
        }
        this.seatCrowd(bodies);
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
        const bodies = matchup.red.length + matchup.blue.length;
        this.ensurePit(matchup.pit, bodies);
        this.frameCamera(true);
        // The reveal stands Red at the west gate; the sealed seed may swap
        // ends at the lock, and the walk-out then shows it.
        const sim = new ColosseumSim(matchup, { seed: 0, gates: 'redWest' });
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
        await this.presenter!.stage(plan);
        this.cheer(0.5);
    }

    private async bet(side: ColosseumSide, stake: number): Promise<boolean> {
        const ok = await this.runService.placeBet(side, stake);
        if (ok) this.queueSync();
        return ok;
    }

    /** Play the open bet's sealed bout, then settle it (once). */
    private async playSealedBout(): Promise<void> {
        const plan = this.runService.openBoutPlan();
        const bet = this.runService.receipt()?.bet;
        if (!plan || !bet) {
            // The row left the bank (a new build mid-run): settle as a push.
            if (bet) await this.runService.settle(bet.seed);
            return;
        }
        await this.playPlan(plan, false);
        const settled = await this.runService.settle(bet.seed);
        if (settled) {
            const last = this.runService.receipt()?.last ?? null;
            this.hud.setSettled(last);
            this.hud.setStage('settled');
        } else {
            this.hud.setStage('ready');
        }
        this.frameCamera(true);
    }

    private async playPlan(plan: ColosseumBoutPlan, exhibition: boolean): Promise<PresenterFrameStats | null> {
        const presenter = this.presenter;
        if (!presenter) return null;
        this.boutRunning = true;
        try {
            const bodies = plan.opening.length;
            this.ensurePit(plan.matchup.pit, bodies);
            this.hud.setStage('watching');
            this.frameCamera(true);
            await this.presenter!.stage(plan);
            this.presenter!.resetFrameStats();
            const turnLimit = colosseumTurnLimit(bodies);
            const title = this.boutTitle(plan.matchup);
            const publish = (turn: number) =>
                this.hud.setWatch({
                    title,
                    turn,
                    turnLimit,
                    backed: plan.backed ?? null,
                    ...this.presenter!.sideSummary(),
                    speed: this.speed,
                    exhibition,
                });
            publish(0);
            this.cheer(0.6);
            let lastStanding = { red: bodies, blue: bodies };
            const result = await this.presenter!.play(plan, turn => {
                publish(turn);
                const s = this.presenter!.sideSummary();
                // A KO: that side's fans gasp, the other stand cheers.
                if (s.red.standing < lastStanding.red) this.cheer(0.35, 'south');
                if (s.blue.standing < lastStanding.blue) this.cheer(0.35, 'north');
                lastStanding = { red: s.red.standing, blue: s.blue.standing };
            });
            publish(result.turns);
            this.cheer(0.9);
            this.lastFrameStats = this.presenter!.frameStats();
            return this.lastFrameStats;
        } finally {
            this.boutRunning = false;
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
        const stats = await this.playPlan(plan, true);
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
            crowd: this.crowd.filter(b => b.sprite.visible).length,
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
