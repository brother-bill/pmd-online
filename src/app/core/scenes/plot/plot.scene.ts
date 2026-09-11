import { inject, isDevMode } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BaseScene } from '../base/base.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { AssetService } from '../../services/asset.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { SaveService } from '../../services/save/save.service';
import { MusicService } from '../../services/music/music.service';
import { PartySessionService } from '../../services/party/party-session.service';
import { HubMenuService } from '../../services/hub-menu/hub-menu.service';
import { TranslationService } from '@singularity/ngx-utils';
import { PLOT_BGM } from '../../../shared/config/music-registry';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { addCrispText } from '../../../shared/lib/canvas-text/canvas-text';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type {
    StoryTextData,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';

/** Walk-up interaction radius in pixels (hub STATION_RADIUS sibling). */
const INTERACT_RADIUS = 48;

/** Interior overlay sits above every map/prop depth (guild-induction precedent). */
const INTERIOR_DEPTH = 7500;

/** Named walk-up anchors on the plot map's "Stations" object layer. */
type PlotAnchorKey = 'door' | 'sign' | 'pond';

/**
 * T2a — the west-road plot (doc 22 §1–§3): the ground the player will
 * build a home on. This ticket ships the scene, the map, the tier-0
 * campsite (tent + interim interior) and the way back to the square.
 * Furniture/placement (T2b) and visiting (T2c) are separate tickets —
 * deliberately NO ghosts and no editor here.
 *
 * Every coordinate is a first pass picked against the generated map —
 * re-pick with the dev click logger when the map gets real art.
 */
export class PlotScene extends BaseScene {
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly save = inject(SaveService);
    private readonly musicService = inject(MusicService);
    private readonly session = inject(PartySessionService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly trans = inject(TranslationService);

    private player!: HubWorldPlayer;
    private obstacles!: Phaser.Physics.Arcade.StaticGroup;
    private playerCollider?: Phaser.Physics.Arcade.Collider;
    private exitOverlap?: Phaser.Physics.Arcade.Collider;
    private mapWidthPx = 0;
    private mapHeightPx = 0;

    /** Fixed camera zoom — same PMD framing as the hub. */
    private static readonly PLOT_ZOOM = 4;
    /** Position broadcast tick (hub PRESENCE_SEND_MS sibling). */
    private static readonly PRESENCE_SEND_MS = 50;

    /**
     * First-pass anchors; points on the map's "Stations" layer override
     * them (same contract as the hub's applyStationAnchors).
     */
    private readonly anchors: Record<PlotAnchorKey, { x: number; y: number }> = {
        door: { x: 136, y: 344 },
        sign: { x: 168, y: 264 },
        pond: { x: 448, y: 356 },
    };
    private spawnPoint = { x: 600, y: 248 };
    private homePoints: { x: number; y: number }[] = [];
    /** East-edge return rect; an "Exits" rect named 'hub' overrides it. */
    private hubExitRect = { x: 628, y: 208, w: 12, h: 64 };

    private interactPrompt?: Phaser.GameObjects.Text;
    private nearestAnchor: PlotAnchorKey | null = null;
    private dialogBusy = false;
    private departing = false;
    private lastPresenceSync = 0;

    /** Tent interior state (interim primitive set, doc 22 §3.2). */
    private interiorOpen = false;
    private interiorEnteredAt = 0;
    private interiorSet?: { destroy(): void };

    constructor() {
        super(Scenes.Plot);
    }

    /** Placeholder markers show only under ?debug (fleet acceptance rule). */
    private get debugMarkers(): boolean {
        return new URLSearchParams(window.location.search).has('debug');
    }

    override onPreload(): void {
        // The plot reuses the hub's image-as-tileset; the texture normally
        // already exists because the plot is only reachable through the hub.
        if (!this.textures.exists('tiles')) {
            this.load.image('tiles', this.assetService.getAssetUrl('feature/hub-world/5327.png'));
        }
        // Authored in-repo (agents cannot upload to the CDN's hand-managed
        // feature/ prefix). TODO: move to feature/plot/plot.json on the CDN
        // once the operator uploads it alongside real art.
        this.load.tilemapTiledJSON('plot-map', 'maps/plot.json');
        this.load.image('plot-tent', this.assetService.getAssetUrl('objects/Tent.Flip.png'));
        this.load.image('plot-fence', this.assetService.getAssetUrl('objects/Fence.Flip.png'));
        this.load.image('plot-sign', this.assetService.getAssetUrl('objects/Sign.None.png'));
    }

    override async onCreate(): Promise<void> {
        // Scene instances are reused across transitions (remove: false) —
        // reset per-visit state or a second visit arrives pre-departed
        this.departing = false;
        this.dialogBusy = false;
        this.interiorOpen = false;
        this.interiorSet = undefined;
        this.exitOverlap = undefined;
        this.playerCollider = undefined;
        this.nearestAnchor = null;

        // Hold the scene invisible until staged (hub anti-pop-in pattern)
        this.cameras.main.setAlpha(0);
        this.cameras.main.setZoom(PlotScene.PLOT_ZOOM);

        this.musicService.play(PLOT_BGM, { crossfadeMs: 600, fadeInMs: 600 });

        const map = this.make.tilemap({ key: 'plot-map' });
        this.mapWidthPx = map.widthInPixels;
        this.mapHeightPx = map.heightInPixels;
        const tileset = map.addTilesetImage('pokemon-square-base', 'tiles');
        if (!tileset) {
            console.error('[Plot] tileset not found');
            return;
        }
        map.createLayer('Below Player', tileset, 0, 0);
        map.createLayer('Above Player', tileset, 0, 0);

        this.applyAnchors(map);
        this.applyExitAnchors(map);

        const leader = await this.save.getLeader();
        const leaderDexId = String(leader?.dexNo ?? 0).padStart(4, '0');
        this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            this.spawnPoint.x,
            this.spawnPoint.y,
            leaderDexId,
        ]);
        await this.waitForPlayerInitialization();
        if (!this.scene.isActive()) return;

        this.createColliders(map);
        this.physics.world.setBounds(0, 0, this.mapWidthPx, this.mapHeightPx);
        this.setupCamera();
        this.createProps();
        this.createExit();

        if (isDevMode()) this.setupDevControls();

        // Any open dialog owns input (the Tab menu only exists in the hub,
        // but keep the same gate shape so a future overlay can't walk us)
        this.player.isUiCaptured = () =>
            this.dialogService.hasOpenDialogs() || this.hubMenu.open();

        this.interactPrompt = this.addPlotText(0, 0, '', 12, { color: '#ffd54f' })
            .setOrigin(0.5, 1)
            // Above the interior overlay so "[E] Leave" survives inside
            .setDepth(INTERIOR_DEPTH + 20)
            .setVisible(false);

        this.input.keyboard?.on('keydown-E', () => this.interact());
        this.input.keyboard?.on('keydown-SPACE', () => this.interact());
        let prevPadInteract = false;
        this.events.on('update', () => {
            const pressed = padButtonPressed(activeGamepad(), 2);
            if (pressed && !prevPadInteract) this.interact();
            prevPadInteract = pressed;
        });
        this.events.on('update', () => this.updatePrompt());
        this.events.on('postupdate', () => {
            const sprite = this.player?.sprite;
            if (sprite && this.interactPrompt?.visible) {
                this.interactPrompt.setPosition(sprite.x, sprite.y - 24);
            }
        });
        // Presence: peers see us on the plot, never as a hub ghost (doc 10 §2)
        this.events.on('update', () => this.syncPresence());

        this.cameras.main.setAlpha(1);
        this.cameras.main.fadeIn(400, 0, 0, 0);
    }

    // ─── map plumbing ───

    private applyAnchors(map: Phaser.Tilemaps.Tilemap): void {
        const layer = map.getObjectLayer('Stations');
        if (!layer) return;
        this.homePoints = [];
        for (const obj of layer.objects) {
            if (typeof obj.x !== 'number' || typeof obj.y !== 'number') continue;
            const point = { x: Math.round(obj.x), y: Math.round(obj.y) };
            if (obj.name === 'spawn') this.spawnPoint = point;
            else if (obj.name.startsWith('home-')) this.homePoints.push(point);
            else if (obj.name in this.anchors) this.anchors[obj.name as PlotAnchorKey] = point;
        }
    }

    private applyExitAnchors(map: Phaser.Tilemaps.Tilemap): void {
        const layer = map.getObjectLayer('Exits');
        if (!layer) return;
        for (const obj of layer.objects) {
            if (obj.name === 'hub' && typeof obj.x === 'number' && typeof obj.y === 'number') {
                this.hubExitRect = {
                    x: obj.x,
                    y: obj.y,
                    w: obj.width ?? 12,
                    h: obj.height ?? 64,
                };
            }
        }
    }

    /** Object-layer colliders, same shapes the hub map uses. */
    private createColliders(map: Phaser.Tilemaps.Tilemap): void {
        this.obstacles = this.physics.add.staticGroup();
        const layer = map.getObjectLayer('obstacles');
        for (const object of layer?.objects ?? []) {
            let collider: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle;
            if (object.ellipse) {
                const radius = object.width ? object.width / 2 : 32;
                collider = this.add.circle(object.x! + radius, object.y! + radius, radius, 0xff0000, 0);
                this.physics.add.existing(collider, true);
                (collider.body as Phaser.Physics.Arcade.StaticBody).setCircle(radius);
            } else {
                collider = this.add.rectangle(
                    object.x! + (object.width ?? 0) / 2,
                    object.y! + (object.height ?? 0) / 2,
                    object.width!,
                    object.height!,
                    0xff0000,
                    0,
                );
                this.physics.add.existing(collider, true);
            }
            this.obstacles.add(collider);
        }
        if (this.player?.sprite) {
            this.playerCollider = this.physics.add.collider(this.player.sprite, this.obstacles);
        }
    }

    private setupCamera(): void {
        const camera = this.cameras.main;
        camera.setBounds(0, 0, this.mapWidthPx, this.mapHeightPx);
        // Variable physics step for smooth lerp-follow (hub setupCamera note)
        this.physics.world.fixedStep = false;
        if (this.player?.sprite) {
            camera.startFollow(this.player.sprite, true, 0.1, 0.1);
            camera.setZoom(PlotScene.PLOT_ZOOM);
            camera.roundPixels = true;
        }
    }

    // ─── set dressing (first pass; real art replaces all of this) ───

    private createProps(): void {
        // Your plot's fence — real prop art tiled along the map's fence
        // colliders, with the gate gap left open (doc 22 §3.1)
        const fenceRuns: { x: number; y: number; horizontal: boolean; len: number }[] = [
            { x: 96, y: 308, horizontal: true, len: 64 },
            { x: 192, y: 308, horizontal: true, len: 80 },
            { x: 100, y: 312, horizontal: false, len: 120 },
            { x: 268, y: 312, horizontal: false, len: 120 },
            { x: 104, y: 428, horizontal: true, len: 168 },
        ];
        for (const run of fenceRuns) {
            for (let d = 0; d < run.len; d += 16) {
                const x = run.horizontal ? run.x + d + 8 : run.x;
                const y = run.horizontal ? run.y : run.y + d + 8;
                this.add.image(x, y, 'plot-fence').setDisplaySize(16, 16).setDepth(8);
            }
        }

        // Tier 0 — the campsite tent at the 'door' anchor
        this.add
            .image(this.anchors.door.x, this.anchors.door.y - 10, 'plot-tent')
            .setDisplaySize(48, 40)
            .setDepth(8);

        // The repainted sign at the road/plot junction
        this.add
            .image(this.anchors.sign.x, this.anchors.sign.y - 6, 'plot-sign')
            .setDisplaySize(16, 16)
            .setDepth(8);

        // Model homes — authored, non-interactive neighbour silhouettes.
        // No art exists yet: primitive shapes + a ?debug-only marker.
        const homes = this.add.graphics().setDepth(8);
        for (const home of this.homePoints) {
            homes.fillStyle(0x4a4441, 1);
            homes.fillRect(home.x - 42, home.y - 18, 84, 52);
            homes.fillStyle(0x6b3f2e, 1);
            homes.fillTriangle(
                home.x - 48, home.y - 14,
                home.x + 48, home.y - 14,
                home.x, home.y - 46,
            );
            homes.fillStyle(0x2c2622, 1);
            homes.fillRect(home.x - 8, home.y + 10, 16, 24);
        }
        if (this.debugMarkers && this.homePoints.length > 0) {
            const mid = this.homePoints[Math.floor(this.homePoints.length / 2)];
            this.addPlotText(mid.x, 56, 'PLACEHOLDER — model homes (art TBD)', 8, {
                color: '#8892a8',
            })
                .setOrigin(0.5, 1)
                .setDepth(50);
        }
    }

    // ─── walk-up interactions ───

    private anchorLabel(key: PlotAnchorKey): string {
        switch (key) {
            case 'door':
                return this.storyText('story.home.plot.tent');
            case 'sign':
                return this.storyText('story.home.plot.sign.label');
            case 'pond':
                return this.storyText('story.home.plot.pond.label');
        }
    }

    private updatePrompt(): void {
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;
        if (this.interiorOpen) {
            this.nearestAnchor = null;
            this.interactPrompt
                .setText(`[E] ${this.storyText('story.home.plot.leave')}`)
                .setVisible(true);
            return;
        }
        let nearest: PlotAnchorKey | null = null;
        let nearestDist = INTERACT_RADIUS;
        for (const key of Object.keys(this.anchors) as PlotAnchorKey[]) {
            const anchor = this.anchors[key];
            const dist = Phaser.Math.Distance.Between(sprite.x, sprite.y, anchor.x, anchor.y);
            if (dist < nearestDist) {
                nearest = key;
                nearestDist = dist;
            }
        }
        this.nearestAnchor = nearest;
        if (nearest) {
            this.interactPrompt.setText(`[E] ${this.anchorLabel(nearest)}`).setVisible(true);
        } else {
            this.interactPrompt.setVisible(false);
        }
    }

    private interact(): void {
        if (this.dialogBusy || this.departing || this.dialogService.hasOpenDialogs()) return;
        if (this.interiorOpen) {
            // The keypress that opened the tent must not instantly close it
            if (Date.now() - this.interiorEnteredAt > 400) void this.leaveTent();
            return;
        }
        switch (this.nearestAnchor) {
            case 'door':
                void this.enterTent();
                return;
            case 'sign':
                void this.sayLines(['story.home.plot.sign.1']);
                return;
            case 'pond':
                void this.sayLines(['story.home.plot.pond.1']);
                return;
        }
    }

    /** Keyed, cast-less flavor lines through the story dialog. */
    private async sayLines(keys: string[]): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
                StoryTextDialogComponent,
                {
                    data: { lines: keys.map(key => this.storyText(key)) },
                    disableClose: true,
                    backdropClass: 'cdk-overlay-transparent-backdrop',
                },
            );
            await firstValueFrom(ref.closed);
        } finally {
            this.dialogBusy = false;
        }
    }

    // ─── tier 0: the tent interior (interim primitive set) ───

    private async enterTent(): Promise<void> {
        if (this.interiorOpen) return;
        this.dialogBusy = true;
        this.player.inputLocked = true;
        await this.fadeOut(300);
        this.player.sprite?.setVisible(false);
        this.player.shadow?.setVisible(false);
        this.interiorSet = this.buildTentInterior();
        this.interiorOpen = true;
        this.interiorEnteredAt = Date.now();
        this.dialogBusy = false;
        this.cameras.main.fadeIn(300, 0, 0, 0);
    }

    private async leaveTent(): Promise<void> {
        if (!this.interiorOpen) return;
        this.dialogBusy = true;
        await this.fadeOut(300);
        this.interiorSet?.destroy();
        this.interiorSet = undefined;
        this.interiorOpen = false;
        this.player.sprite?.setVisible(true);
        this.player.shadow?.setVisible(true);
        this.player.inputLocked = false;
        this.dialogBusy = false;
        this.cameras.main.fadeIn(300, 0, 0, 0);
    }

    /**
     * PLACEHOLDER SET (guild-induction buildInterior precedent): canvas
     * walls, a bedroll, a lamp — marked on screen under ?debug only.
     * Replace with a Tiled interior when tent art lands (doc 22 §3.2).
     */
    private buildTentInterior(): { destroy(): void } {
        const camera = this.cameras.main;
        const cx = camera.midPoint.x;
        const cy = camera.midPoint.y;
        const viewW = camera.width / camera.zoom;
        const viewH = camera.height / camera.zoom;
        const objects: Phaser.GameObjects.GameObject[] = [];

        // Void surround + canvas walls + groundsheet
        objects.push(
            this.add.rectangle(cx, cy, viewW + 8, viewH + 8, 0x0a0c14).setDepth(INTERIOR_DEPTH),
        );
        const floorW = Math.round(viewW * 0.5);
        const floorH = Math.round(viewH * 0.5);
        objects.push(
            this.add
                .rectangle(cx, cy - 4, floorW + 16, floorH + 20, 0xa8743c)
                .setDepth(INTERIOR_DEPTH + 1),
        );
        objects.push(
            this.add.rectangle(cx, cy, floorW, floorH, 0xd9b06a).setDepth(INTERIOR_DEPTH + 2),
        );
        // Bedroll + lamp (a campsite is a bed and a light, doc 22 §3.2)
        objects.push(
            this.add
                .rectangle(cx - floorW / 4, cy + 6, 28, 16, 0x5a7a52)
                .setDepth(INTERIOR_DEPTH + 3),
        );
        const lamp = this.add.graphics().setDepth(INTERIOR_DEPTH + 3);
        lamp.fillStyle(0xffd76a, 1);
        lamp.fillCircle(cx + floorW / 3, cy - floorH / 4, 3);
        objects.push(lamp);

        if (this.debugMarkers) {
            objects.push(
                this.addPlotText(
                    cx,
                    cy - floorH / 2 - 14,
                    'PLACEHOLDER SET — tent interior (needs art)',
                    8,
                    { color: '#8892a8' },
                )
                    .setOrigin(0.5, 1)
                    .setDepth(INTERIOR_DEPTH + 4),
            );
        }
        return {
            destroy() {
                for (const o of objects) o.destroy();
            },
        };
    }

    // ─── the way home ───

    private createExit(): void {
        this.attachExitOverlap();
    }

    /** (Re)attach the east-exit overlap — the leader sprite can be rebuilt. */
    private attachExitOverlap(): void {
        this.exitOverlap?.destroy();
        const rect = this.hubExitRect;
        const zone = this.add.zone(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w, rect.h);
        this.physics.add.existing(zone, true);
        if (this.player?.sprite) {
            this.exitOverlap = this.physics.add.overlap(this.player.sprite, zone, () =>
                this.maybeDepartToHub(),
            );
        }
    }

    private maybeDepartToHub(): void {
        if (this.departing || this.interiorOpen || this.dialogBusy) return;
        if (this.dialogService.hasOpenDialogs()) return;
        // Walking INTO the exit (rightward) departs; standing in it doesn't.
        // Input intent, not body velocity — at the map's east wall Arcade
        // zeroes velocity.x every step (hub west-exit twin).
        if (!this.player?.isMoving || !this.player.direction.includes('right')) return;
        this.departing = true;
        this.player.inputLocked = true;
        this.cameras.main.fadeOut(300, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            // The hub is always registered — the plot is only reachable
            // through it (dungeon.scene uses the same key-only return)
            this.transitionToKey(Scenes.HubWorld, { from: 'plot' });
        });
    }

    // ─── presence (doc 10 §2): report the plot, render no ghosts (T2c) ───

    private syncPresence(): void {
        if (!this.session.isActive()) return;
        const now = Date.now();
        if (now - this.lastPresenceSync < PlotScene.PRESENCE_SEND_MS) return;
        this.lastPresenceSync = now;
        const sprite = this.player?.sprite;
        if (sprite) {
            this.session.updateLocalStatus({
                location: 'plot',
                x: Math.round(sprite.x),
                y: Math.round(sprite.y),
                dir: this.player.direction,
                mv: this.player.isMoving ? 1 : 0,
            });
        }
    }

    // ─── helpers ───

    private fadeOut(ms: number): Promise<void> {
        return new Promise(resolve => {
            this.cameras.main.fadeOut(ms, 0, 0, 0);
            this.cameras.main.once(
                Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
                () => resolve(),
            );
        });
    }

    /** One story key to prose (missing keys render AS the key, doc 14 §3). */
    private storyText(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Crisp world-space text at the plot's fixed zoom (hub addHubText twin). */
    private addPlotText(
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
    ): Phaser.GameObjects.Text {
        const scale = sizeWorldPx / 16;
        return addCrispText(this, x, y, text, {
            fontSize: '16px',
            resolution: Math.max(
                1,
                Math.round(PlotScene.PLOT_ZOOM * scale * (window.devicePixelRatio || 1)),
            ),
            stroke: '#1d1f3e',
            strokeThickness: 3,
            ...overrides,
        }).setScale(scale);
    }

    private async waitForPlayerInitialization(): Promise<void> {
        const maxWait = 5000;
        const pollInterval = 50;
        let waited = 0;
        while (!this.player?.sprite && waited < maxWait) {
            if (!this.scene.isActive()) return;
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            waited += pollInterval;
        }
        if (!this.player?.sprite && this.scene.isActive()) {
            throw new Error('Plot player sprite failed to initialize');
        }
    }

    private setupDevControls(): void {
        // Coordinate picker (hub setupDevControls twin) — every anchor on
        // this map is a first pass, so keep the click logger handy
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            const p = this.player?.sprite;
            console.info(
                `[Plot dev] click { x: ${Math.round(pointer.worldX)}, y: ${Math.round(pointer.worldY)} }` +
                    (p ? ` | player { x: ${Math.round(p.x)}, y: ${Math.round(p.y)} }` : ''),
            );
        });
    }

    protected override onShutdown(): void {
        this.interiorSet?.destroy();
        this.interiorSet = undefined;
        this.interiorOpen = false;
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
    }
}
