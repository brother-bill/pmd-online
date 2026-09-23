import { inject } from '@angular/core';
import { utcDayKey } from '@singularity/pmd-contracts';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from '../district/district.scene';
import type { DistrictStationDef } from '../district/district-stations';
import type { DistrictDescriptor } from '../district/district-descriptor';
import { districtCacheKey } from '../district/district-descriptor';
import type { MapPoint } from '../district/district-map';
import { TableProp } from '../hub-world/table-prop';
import { buildInteriorSet, INTERIOR_DEPTHS } from '../plot/interior-set';
import type { InteriorSet } from '../plot/interior-set';
import { atlasSwatch } from '../../../shared/config/swatch-registry';
import type { SwatchRef } from '../../../shared/config/swatch-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import type { CellKind } from '../../../shared/config/restaurant/blueprints';
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padVector } from '../../../shared/lib/input/gamepad-poll';
import { gridOf, kitchenHash } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { chefCell } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import { parseKitchenIntent } from '../../../shared/lib/kitchen/kitchen-parse';
import type { PmdRosterEntry } from '../../services/database/database.service';
import type { PeerPresence } from '../../services/party/party-session.service';
import type { RestaurantStart } from '../../services/restaurant/restaurant-lobby';
import { RestaurantLobbyDialogComponent } from '../../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import type { RestaurantLobbyDialogData } from '../../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import { dailySpecial } from './daily-special';
import { KitchenLoopback } from './kitchen-loopback';
import { keyVector, moveDirFor } from './kitchen-move-input';
import { KitchenView } from './kitchen-view';
import type { KitchenLayer, KitchenLayerContext } from './kitchen-layers';
import { createStationsLayer } from './stations';
import { createCustomersLayer } from './customers';
import { createRadioLayer } from './radio';
import {
    DEFAULT_PALETTE_DUNGEON,
    ROOM_CELL_PX,
    paletteFor,
    restaurantDescriptor,
    restaurantLayout,
    restaurantMap,
    nearestLobbyCell,
    restaurantStations,
    standOnCell,
} from './restaurant-map';
import type { RestaurantLayout, RestaurantPalette, RestaurantStationKey } from './restaurant-map';

/** Scene data: which room to draw. Everything is optional — the Grounds' door passes only `from`. */
export interface RestaurantSceneData {
    from?: string;
    /** Layout to stand in (R3's lobby picks it). Default: the Diner. */
    blueprintId?: string;
    /** Dungeon whose walls and floor paint the room. Default: Tiny Woods. */
    paletteDungeon?: string;
    /**
     * A service the lobby dealt for a DIFFERENT room than the one on screen
     * (R3): the scene rebuilds in the chosen layout and palette, then starts it.
     */
    pendingStart?: KitchenSetup;
}

/** What `__pmdTestApi.restaurantState()` returns — a copy, never the live state (doc 45 §8.5). */
export interface RestaurantStateSnapshot {
    phase: KitchenState['phase'] | 'lobby';
    tick: number;
    hash: number;
    desyncs: number;
    isHost: boolean;
    blueprintId: string;
    palette: string;
    chefs: KitchenState['chefs'];
    orders: KitchenState['orders'];
    score: KitchenState['score'];
    served: number;
    lost: number;
    /** Customers the machine is simulating right now (drawn by R5). */
    customers: number;
}

const DEFAULT_BLUEPRINT = 'diner';

/**
 * The blueprint's static cells, as flat colour — what the room IS before
 * anything is on its counters. R4's `stations/` layer draws the real station
 * art over these; until it lands they are what makes the Diner read as a
 * kitchen and a dining room rather than a floor with walls.
 */
const CELL_FILL: Partial<Record<CellKind, { fill: number; edge: number }>> = {
    counter: { fill: 0xb88a5a, edge: 0x6e4a2a },
    stoveSlot: { fill: 0xb88a5a, edge: 0x6e4a2a },
    boardSlot: { fill: 0xb88a5a, edge: 0x6e4a2a },
    pass: { fill: 0xc9a06a, edge: 0x6e4a2a },
    crate: { fill: 0x9a6b3e, edge: 0x4f3219 },
    stove: { fill: 0x3d3f46, edge: 0x1d1e22 },
    board: { fill: 0xe0c89a, edge: 0x6e4a2a },
    rack: { fill: 0xd7dde2, edge: 0x6c747a },
    sink: { fill: 0x7fa6c2, edge: 0x3b5566 },
    bin: { fill: 0x55605a, edge: 0x2a302c },
    press: { fill: 0xe6b64a, edge: 0x7a5a1a },
    table: { fill: 0x8d6e4a, edge: 0x53381f },
};
const WALL_FLAT = 0x6b5a48;
const PATH_TINT = { colour: 0x5a3a28, alpha: 0.18 };
const SEAT_COLOUR = 0x7a5536;
const DOORMAT_COLOUR = 0x3a2c20;

/**
 * Spinda's Café (doc 45 §4.1) — one scene, two modes.
 *
 * **Lobby.** The ordinary district walker in a generated room: the chosen
 * blueprint drawn in a cleared dungeon's walls and floor, Spinda at the
 * front of the room, the chef's table at the back, presence ghosts for
 * anybody else in the party who walked in, and the door out onto the Guild
 * Grounds. The district plumbing does all of it; this file states the room
 * (`restaurant-map.ts`) and what the two walk-ups do.
 *
 * **Service.** The walker's body and the presence ghosts are SUSPENDED —
 * presence at a 3 s cadence is far too slow to draw a teammate chopping —
 * and every chef, own included, is drawn by `KitchenView` from the
 * machine's state. The machine is stepped by `KitchenLoopback`, this client
 * being the host (solo only in R2; R6's transport replaces the loopback).
 * Moving is the walker's own three input worlds reduced to the wire's `mv`
 * (`kitchen-move-input.ts`); the two layer slots R4 and R5 fill
 * (`stations/`, `customers/`) are built here and handed the same frames.
 * At `ended` the walker is put back where the machine left the chef.
 *
 * R2's chef's table starts a solo quick-start service directly; R3's lobby
 * dialog replaces that one call, and R7's results replace "the walker comes
 * back". Spinda answers with the feature's `.soon` line until R7 gives her
 * her own dialog.
 */
export class RestaurantScene extends DistrictScene {
    protected override readonly resolvesDescriptorLate = true;

    private readonly dungeonLoader = inject(DungeonLoaderService);

    private blueprintId = DEFAULT_BLUEPRINT;
    private palette: RestaurantPalette = paletteFor(DEFAULT_PALETTE_DUNGEON);
    private layout: RestaurantLayout = restaurantLayout(DEFAULT_BLUEPRINT);
    private leaderDexId = '0001';
    /** A service to start as soon as the rebuilt room is ready (`RestaurantSceneData.pendingStart`). */
    private pendingStart?: KitchenSetup;

    private roomSet?: InteriorSet;
    private roomObjects: Phaser.GameObjects.GameObject[] = [];
    private chefTable?: TableProp;

    /** The running service, if any. */
    private kitchen?: KitchenLoopback;
    /** The last service to end, kept so its final state stays readable (results, tests). */
    private lastKitchen?: KitchenLoopback;
    private view?: KitchenView;
    private layers: KitchenLayer[] = [];
    private lastMove: KitchenDir = 0;
    private moveKeys?: {
        left: Phaser.Input.Keyboard.Key[];
        right: Phaser.Input.Keyboard.Key[];
        up: Phaser.Input.Keyboard.Key[];
        down: Phaser.Input.Keyboard.Key[];
    };
    private readonly onVisibility = () => {
        if (!this.kitchen) return;
        if (document.visibilityState === 'hidden') this.kitchen.pause();
        else this.kitchen.resume();
    };

    constructor() {
        super(restaurantDescriptor(restaurantLayout(DEFAULT_BLUEPRINT)));
    }

    protected override onInit(data?: object): void {
        const visit = (data ?? {}) as RestaurantSceneData;
        this.blueprintId = visit.blueprintId ?? DEFAULT_BLUEPRINT;
        this.palette = paletteFor(visit.paletteDungeon ?? DEFAULT_PALETTE_DUNGEON);
        this.pendingStart = visit.pendingStart;
    }

    protected override resetVisitState(): void {
        this.roomSet = undefined;
        this.roomObjects = [];
        this.chefTable = undefined;
        this.kitchen = undefined;
        this.view = undefined;
        this.layers = [];
        this.lastMove = 0;
    }

    /**
     * The room is generated, not fetched: compile the blueprint, put its map
     * in the tilemap cache under the layout's own key, and hand the district
     * the descriptor. The base class then finds the map already cached and
     * queues nothing.
     */
    protected override async resolveDescriptor(): Promise<DistrictDescriptor> {
        this.layout = restaurantLayout(this.blueprintId);
        const descriptor = restaurantDescriptor(this.layout);
        this.cache.tilemap.add(districtCacheKey(descriptor), { data: restaurantMap(this.layout) });
        return descriptor;
    }

    protected override onLeaderResolved(leaderDexId: string, _leader?: PmdRosterEntry): void {
        this.leaderDexId = leaderDexId;
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return restaurantStations(this.layout);
    }

    protected override decorateStation(station: DistrictStationDef, point: MapPoint): void {
        if (station.key !== 'chef-table') return;
        this.chefTable = new TableProp(this, point.x, point.y);
    }

    protected override async onDistrictCreate(): Promise<void> {
        this.drawRoom();
        this.frameRoom();
        await this.createStations();
        // The palette's atlas LAST and un-awaited: the room is complete in
        // flat colour, and a dungeon atlas is a real download (the plot's
        // `loadSwatchAtlases` rule). It redraws in place when it lands.
        void this.loadPalette();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        this.installMoveKeys();
        const tick = () => this.tickService();
        this.events.on('update', tick);
        document.addEventListener('visibilitychange', this.onVisibility);
        this.events.once('shutdown', () => {
            this.events.off('update', tick);
            document.removeEventListener('visibilitychange', this.onVisibility);
        });
        const pending = this.pendingStart;
        this.pendingStart = undefined;
        if (pending) await this.startService(pending);
    }

    // ─── the room ───

    /**
     * Fixed camera framing the whole room (§4.4): the district camera
     * follows the walker inside its bounds, so bounds exactly one viewport
     * big, centred on the room, pin it — the room sits in the middle of the
     * screen whatever the walker does.
     */
    private frameRoom(): void {
        const camera = this.cameras.main;
        const viewW = camera.width / this.layout.zoom;
        const viewH = camera.height / this.layout.zoom;
        const roomW = this.layout.w * ROOM_CELL_PX;
        const roomH = this.layout.h * ROOM_CELL_PX;
        camera.setBounds(
            (roomW - Math.max(viewW, roomW)) / 2,
            (roomH - Math.max(viewH, roomH)) / 2,
            Math.max(viewW, roomW),
            Math.max(viewH, roomH),
        );
    }

    /**
     * Walls and floor through `interior-set.ts` (the palette's swatches),
     * then the blueprint over it: the interior set knows one shape of room —
     * a back wall on row 0 and a door at the bottom middle — so the rest of
     * a blueprint's walls, its real door, the aisle and the station blocks
     * are drawn here from the same swatch.
     */
    private drawRoom(): void {
        this.roomSet?.destroy();
        for (const object of this.roomObjects) object.destroy();
        this.roomObjects = [];
        const { w, h, kinds, door } = this.layout;
        this.roomSet = buildInteriorSet({
            scene: this,
            room: {
                id: `restaurant-${this.blueprintId}`,
                w,
                h,
                wallpaper: this.palette.wallpaper,
                floor: this.palette.floor,
                placed: [],
            },
            originX: 0,
            originY: 0,
            debug: false,
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            nameOf: def => this.storyText(def.nameKey),
            atlasKey: tileset => this.dungeonLoader.atlasKey(tileset),
            reducedMotion: prefersReducedMotion(),
        });

        const wallFrame = this.atlasFrame(this.palette.wallpaper, 'wall');
        const blocks = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer);
        this.roomObjects.push(blocks);
        kinds.forEach((kind, c) => {
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (kind === 'wall') {
                // Row 0 is the interior set's own back wall.
                if (y === 0) return;
                this.roomObjects.push(
                    wallFrame
                        ? this.add
                              .image(x, y, wallFrame.key, wallFrame.frame)
                              .setOrigin(0)
                              .setDisplaySize(ROOM_CELL_PX, ROOM_CELL_PX)
                              .setDepth(INTERIOR_DEPTHS.wallSkin)
                        : this.add
                              .rectangle(x, y, ROOM_CELL_PX, ROOM_CELL_PX, WALL_FLAT)
                              .setOrigin(0)
                              .setDepth(INTERIOR_DEPTHS.wallSkin),
                );
                return;
            }
            if (c === door) {
                blocks.fillStyle(DOORMAT_COLOUR, 1).fillRect(x, y + 2, ROOM_CELL_PX, ROOM_CELL_PX - 4);
                return;
            }
            if (kind === 'path') {
                blocks.fillStyle(PATH_TINT.colour, PATH_TINT.alpha).fillRect(x, y + 3, ROOM_CELL_PX, ROOM_CELL_PX - 6);
                return;
            }
            if (kind === 'seat') {
                blocks.fillStyle(SEAT_COLOUR, 1).fillCircle(x + 8, y + 8, 4.5);
                return;
            }
            const fill = CELL_FILL[kind];
            if (!fill) return;
            blocks.fillStyle(fill.fill, 1).fillRect(x, y, ROOM_CELL_PX, ROOM_CELL_PX);
            // A highlight edge along the top, the §4.5 primitive idiom, so a
            // row of counters reads as a row of counters and not one slab.
            blocks.lineStyle(1, fill.edge, 1).strokeRect(x + 0.5, y + 0.5, ROOM_CELL_PX - 1, ROOM_CELL_PX - 1);
            blocks.fillStyle(0xffffff, 0.18).fillRect(x + 1, y + 1, ROOM_CELL_PX - 2, 2);
        });
        // The interior set painted ITS door at the bottom middle; on a layout
        // whose door is elsewhere that cell is wall, and was just redrawn as
        // one above. On the Terrace the two agree.
    }

    /** The still atlas frame a swatch draws from, if its atlas is in — `interior-set.ts`'s own rule. */
    private atlasFrame(
        ref: SwatchRef | undefined,
        section: 'wall' | 'floor',
    ): { key: string; frame: string } | null {
        const atlas = atlasSwatch(ref);
        if (!atlas) return null;
        const key = this.dungeonLoader.atlasKey(atlas.tileset);
        if (!this.textures.exists(key)) return null;
        const frame = `tileset_${atlas.variant}_${section}_0`;
        return this.textures.get(key).has(frame) ? { key, frame } : null;
    }

    /** Fetch the palette's atlas (one per dungeon) and redraw in it when it lands. */
    private async loadPalette(): Promise<void> {
        const tileset = atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.tileset;
        if (!tileset) return;
        if (this.textures.exists(this.dungeonLoader.atlasKey(tileset))) return;
        if (this.dungeonLoader.get(tileset)?.state === 'error') return;
        const loaded = await this.dungeonLoader.load(this, tileset).catch(() => undefined);
        if (!loaded || !this.scene.isActive()) return;
        this.drawRoom();
    }

    // ─── the walk-ups ───

    protected override async openStation(key: string): Promise<void> {
        if (this.kitchen) return;
        switch (key as RestaurantStationKey) {
            case 'chef-table':
                await this.openChefTable();
                return;
            case 'spinda':
                await this.openSpinda();
                return;
        }
    }

    /**
     * The chef's table (R3): the lobby dialog — Solo, or sit with the party,
     * pick, veto, ready — closes with the start payload every chef read off
     * the same `started`, and the room deals it.
     */
    private async openChefTable(): Promise<void> {
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantLobbyDialogComponent, RestaurantLobbyDialogData>(
            RestaurantLobbyDialogComponent,
            {
                data: {
                    selfSpecies: this.leaderDexId,
                    blueprintId: this.blueprintId,
                    palette: this.palette.dungeonId,
                },
            },
        );
        const start = (await firstValueFrom(ref.closed)) as RestaurantStart | undefined;
        this.dialogBusy = false;
        if (!start || !this.scene.isActive()) return;
        await this.dealStart(start);
    }

    /**
     * Start what the lobby dealt. A chef the roster does not name (a
     * spectator) has nothing to start until R6 lets them watch. A card for a
     * different layout or palette rebuilds the room first — the district is
     * generated from the layout, so a restart IS the redraw — and the service
     * starts once the new room is standing (`pendingStart`).
     */
    private async dealStart(start: RestaurantStart): Promise<void> {
        const { setup } = start;
        if (!setup.chefs.some(chef => chef.peer === this.session.selfId)) return;
        if (setup.blueprintId !== this.blueprintId || start.palette !== this.palette.dungeonId) {
            const data: RestaurantSceneData = {
                blueprintId: setup.blueprintId,
                paletteDungeon: start.palette,
                pendingStart: setup,
            };
            this.scene.restart(data);
            return;
        }
        await this.startService(setup);
    }

    /** Spinda keeps the feature's placeholder line until R7 gives her records and appliances. */
    private async openSpinda(): Promise<void> {
        this.dialogBusy = true;
        await this.dialogService.confirm(
            {
                title: this.storyText('story.square.restaurant.name'),
                body: this.storyText('story.square.restaurant.soon'),
                confirmLabel: this.storyText('story.square.soon.ok'),
                cancelLabel: this.storyText('story.square.soon.close'),
            },
            { disableClose: false },
        );
        this.dialogBusy = false;
    }

    /** No walk-up prompt over a running kitchen: E and Space belong to the stations then. */
    protected override promptTargets() {
        return this.kitchen ? [] : super.promptTargets();
    }

    /** Ghosts are presence-driven, and presence is far too slow for a service (§4.1). */
    protected override peersHere(): PeerPresence[] {
        return this.kitchen ? [] : super.peersHere();
    }

    protected override canDepart(_name: string): boolean {
        return !this.kitchen;
    }

    // ─── the service ───

    /** The setup a solo quick-start sends (§3.8's `start`, with one chef). */
    private quickStartSetup(): KitchenSetup {
        const blueprint = this.layout.blueprint;
        const special = dailySpecial(utcDayKey(new Date())).id;
        const species = (DUNGEON_SPAWN_TABLES[this.palette.dungeonId] ?? []).map(entry => entry.species);
        return {
            // Outside the machine, so a wall-clock seed is fine: it is sent
            // (or, solo, handed) to every reducer once and never re-derived.
            seed: (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0,
            blueprintId: blueprint.id,
            menu: [...blueprint.defaultMenu],
            chefs: [{ peer: this.session.selfId, species: this.leaderDexId }],
            special: blueprint.defaultMenu.includes(special) ? special : undefined,
            species,
        };
    }

    /** Start a service from a setup. Public for the lobby (R3) to call with its own. */
    async startService(setup: KitchenSetup = this.quickStartSetup()): Promise<void> {
        if (this.kitchen || !this.player?.sprite) return;
        const kitchen = new KitchenLoopback(setup, () => performance.now());
        this.kitchen = kitchen;
        this.lastMove = 0;
        this.enterServiceMode();

        const view = new KitchenView(this, this.pokemonLoader);
        this.view = view;
        const context: KitchenLayerContext = {
            scene: this,
            grid: gridOf(kitchen.state),
            layout: this.layout,
            self: kitchen.self,
            reducedMotion: prefersReducedMotion(),
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            storyText: (key, params) => this.storyText(key, params),
            submit: intent => this.submitIntent(intent),
            inputCaptured: () => this.isUiCaptured(),
        };
        this.layers = [
            createStationsLayer(context),
            createCustomersLayer(context),
            createRadioLayer(context, this.musicService),
        ];
        await view.mount(kitchen.state);
    }

    /** One of the local chef's intents, as if pressed (`__pmdTestApi.restaurantIntent`). */
    submitIntent(intent: KitchenIntent): boolean {
        if (!this.kitchen || this.kitchen.ended) return false;
        this.kitchen.submit(intent);
        return true;
    }

    /** Walker off, ghosts gone, the chef's table put away: the machine owns the room now. */
    private enterServiceMode(): void {
        const body = this.player.sprite.body as Phaser.Physics.Arcade.Body | undefined;
        body?.setVelocity(0, 0);
        if (body) body.enable = false;
        this.player.inputLocked = true;
        this.setPlayerVisible(false);
        this.destroyGhosts();
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.interactPrompt?.setVisible(false);
    }

    /** Once a frame: read the stick, step the machine, draw it. */
    private tickService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.readMove(kitchen);
        kitchen.advance();
        const alpha = kitchen.alpha();
        this.view?.render(kitchen.state, kitchen.prev, alpha);
        for (const layer of this.layers) layer.render(kitchen.state, kitchen.prev, alpha);
        // The hidden walker rides along with the chef, so presence, the
        // camera follow and anything else that asks "where is the player"
        // keep a true answer through the service.
        const at = this.view?.bodyAt(kitchen.self);
        if (at) this.player.sprite.setPosition(at.x, at.y);
        if (kitchen.ended) this.endService();
    }

    /** Arrows / WASD, then the stick (pad or touch deck) — the walker's own precedence. */
    private readMove(kitchen: KitchenLoopback): void {
        let dir: KitchenDir = 0;
        if (!this.isUiCaptured() && this.moveKeys) {
            const held = (keys: Phaser.Input.Keyboard.Key[]) => keys.some(key => key.isDown);
            const v = keyVector({
                left: held(this.moveKeys.left),
                right: held(this.moveKeys.right),
                up: held(this.moveKeys.up),
                down: held(this.moveKeys.down),
            });
            if (v.x === 0 && v.y === 0) {
                const stick = padVector(activeGamepad());
                dir = moveDirFor(stick.x, stick.y);
            } else {
                dir = moveDirFor(v.x, v.y);
            }
        }
        // `mv` is superseded — only a CHANGE is worth a message (§3.3).
        if (dir === this.lastMove) return;
        this.lastMove = dir;
        const chef = kitchen.state.chefs[kitchen.self];
        if (!chef) return;
        kitchen.submit({ kind: 'mv', d: dir, x: chef.x, y: chef.y });
    }

    /**
     * The same keys the walker reads. `addKey` hands back the walker's own
     * `Key` objects (Phaser keeps one per code), so this captures nothing the
     * walker had not already captured.
     */
    private installMoveKeys(): void {
        const kb = this.input.keyboard;
        if (!kb) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        this.moveKeys = {
            left: [kb.addKey(K.LEFT), kb.addKey(K.A)],
            right: [kb.addKey(K.RIGHT), kb.addKey(K.D)],
            up: [kb.addKey(K.UP), kb.addKey(K.W)],
            down: [kb.addKey(K.DOWN), kb.addKey(K.S)],
        };
    }

    /**
     * Doors closed: the walker comes back on the cell the machine left the
     * chef on — a chef cell is always chef floor, which the lobby walks, and
     * the walker's 16 px feet fill it exactly.
     */
    private endService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.lastKitchen = kitchen;
        this.kitchen = undefined;
        const chef = kitchen.state.chefs[kitchen.self];
        for (const layer of this.layers) layer.destroy();
        this.layers = [];
        this.view?.destroy();
        this.view = undefined;

        const sprite = this.player?.sprite;
        const body = sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (sprite && body && chef) {
            const cell = nearestLobbyCell(this.layout, chefCell({ w: this.layout.w }, chef));
            const at = standOnCell(this.layout.w, cell);
            body.enable = true;
            body.reset(at.x, at.y);
        }
        this.setPlayerVisible(true);
        this.player.inputLocked = false;
        const station = this.districtStations().find(row => row.key === 'chef-table');
        if (station) this.decorateStation(station, this.stationPoint(station));
    }

    // ─── debug hooks (doc 45 §8.5) ───

    /** `__pmdTestApi.restaurantState()`: a copy of the service on screen, or the lobby. */
    debugRestaurantState(): RestaurantStateSnapshot {
        const kitchen = this.kitchen ?? this.lastKitchen;
        const state = kitchen?.state;
        return structuredClone({
            phase: state ? state.phase : 'lobby',
            tick: state?.tick ?? 0,
            hash: state ? kitchenHash(state) : 0,
            desyncs: 0,
            isHost: true,
            blueprintId: state?.blueprintId ?? this.blueprintId,
            palette: this.palette.dungeonId,
            chefs: state?.chefs ?? [],
            orders: state?.orders ?? [],
            score: state?.score ?? {
                takings: 0,
                tips: 0,
                combo: 0,
                bestCombo: 0,
                served: 0,
                lost: 0,
                burnt: 0,
                perDish: {},
                stars: 0,
                tally: { species: {}, strokes: 0, bussed: 0, courses: 0, critic: 0 },
            },
            served: state?.score.served ?? 0,
            lost: state?.score.lost ?? 0,
            customers: state?.customers.length ?? 0,
        });
    }

    /** `__pmdTestApi.restaurantIntent()`: untrusted input, parsed like a wire payload. */
    debugRestaurantIntent(raw: unknown): boolean {
        const intent = parseKitchenIntent(raw);
        return intent ? this.submitIntent(intent) : false;
    }

    protected override onShutdown(): void {
        for (const layer of this.layers) layer.destroy();
        this.layers = [];
        this.view?.destroy();
        this.view = undefined;
        this.kitchen = undefined;
        this.roomSet?.destroy();
        this.roomSet = undefined;
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.moveKeys = undefined;
        super.onShutdown();
    }
}
