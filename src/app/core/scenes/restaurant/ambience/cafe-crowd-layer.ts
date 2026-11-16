import type Phaser from 'phaser';
import { getDish } from '../../../../shared/config/recipes.config';
import { CUSTOMER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { CutsceneStage, stageDirection } from '../../../../features/dungeon/lib/cutscene/cutscene-stage';
import type { PokemonLoaderService } from '../../../../features/dungeon/lib/dungeon-player/pokemon-loader.service';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import type { AssetService } from '../../../services/asset.service';
import { sortMonByFeet } from '../../../../features/town/scenes/district/district-plumbing';
import { customerLooks } from '../cosmetics/customer-looks';
import { CustomerBubbles, dishIconKey, loadDishIcons } from '../customers/customer-bubbles';
import type { BubbleContent } from '../customers/customer-bubbles';
import { TABLE_TOP_LIFT, TableTops } from '../customers/table-tops';
import { poseCustomer, seatFacing, type CustomerBody } from '../customers/customer-pose';
import { WALK_SPACING_PX } from '../customers/customer-layer';
import { WalkSpacing, type WalkPoint } from '../customers/walk-spacing';
import { applyCustomerShadow, customerShadow, tableDepth } from '../customers/seated-shadow';
import type { RestaurantLayout } from '../restaurant-map';
import { cellCentre, unitsToWorld } from '../restaurant-map';
import { CROWD_TICK_HZ, CafeCrowd } from './cafe-crowd';
import type { CrowdCue, CrowdGuest, CrowdParty, CrowdRoom } from './cafe-crowd';

/** The two services a `DistrictScene` holds that drawing a Pokémon needs (`CustomerLayer`'s reason). */
interface SceneServices {
    pokemonLoader?: PokemonLoaderService;
    assetService?: AssetService;
}

export interface CafeCrowdDeps {
    scene: Phaser.Scene;
    room: CrowdRoom;
    layout: RestaurantLayout;
    phase: () => LightingPhase;
    storyText: (key: string) => string;
    reducedMotion: boolean;
    rng: () => number;
    seatTaken?: (cell: number) => boolean;
    tableBusy?: (station: number) => boolean;
    /** The first party id: looks hash off it, so each visit dresses its own crowd. */
    firstId?: number;
}

const TICK_MS = 1000 / CROWD_TICK_HZ;
/**
 * The most ticks one frame catches up. A tab coming back from the
 * background does not fast-forward a minute of lunch in one frame: Phaser's
 * loop is parked while hidden anyway, and this bounds the frame after.
 */
const MAX_CATCH_UP_TICKS = 5;
/** A plate on a table while its party eats, world px. */
const PLATE_W = 7;
const PLATE_H = 3;

const guestKey = (party: CrowdParty, index: number) => `${party.id}:${index}`;

/** A pair walks in one behind the other: the second is not in the room until their turn. */
export function guestShown(party: CrowdParty, guest: CrowdGuest): boolean {
    return party.beat !== 'entering' || guest.delay === 0;
}

/**
 * The idle café drawn (`cafe-crowd.ts` decides; this draws). Every guest is a
 * `CutsceneStage` actor posed by `poseCustomer` and dressed by
 * `customerLooks`, their bubbles are `CustomerBubbles`, all exactly as the
 * shift's `CustomerLayer` does it, and a plate sits on the table while a
 * party eats.
 *
 * Cheap by construction: a handful of bodies at most, the cast's three
 * animations loaded once (`CUSTOMER_ANIMATIONS`, the shift's set, so a
 * service that follows reuses the same managers), the plates redrawn only
 * when somebody starts or stops eating, and nothing at all while the tab is
 * hidden. The scene calls `update` from its frame loop and only while no
 * shift is running.
 */
export class CafeCrowdLayer {
    private readonly scene: Phaser.Scene;
    private readonly crowd: CafeCrowd;
    private readonly stage?: CutsceneStage;
    private readonly bubbles: CustomerBubbles;
    private readonly plates: TableTops;
    private readonly bodies = new Map<string, CustomerBody>();
    private readonly spawning = new Set<string>();
    /** Each guest's position one tick back, for interpolating between ticks as the shift does. */
    private readonly prev = new Map<CrowdGuest, { x: number; y: number }>();
    /** Each walking guest's trail, so a pair whose routes meet is drawn one behind the other (the shift's rule). */
    private readonly spacing = new WalkSpacing(WALK_SPACING_PX);
    private acc = 0;
    private castReady = false;
    private platesDrawn = '';
    private destroyed = false;

    constructor(private readonly deps: CafeCrowdDeps) {
        this.scene = deps.scene;
        const services = deps.scene as unknown as SceneServices;
        if (services.pokemonLoader) this.stage = new CutsceneStage(this.scene, services.pokemonLoader);
        this.bubbles = new CustomerBubbles(this.scene, {
            zoom: () => this.scene.cameras.main?.zoom ?? deps.layout.zoom,
            reducedMotion: deps.reducedMotion,
        });
        this.plates = new TableTops(this.scene);
        this.crowd = new CafeCrowd(deps.room, {
            rng: deps.rng,
            phase: deps.phase,
            seatTaken: deps.seatTaken,
            tableBusy: deps.tableBusy,
            firstId: deps.firstId,
        });
        this.crowd.prefill();
        loadDishIcons(this.scene, services.assetService, deps.room.menu);
        void this.preload();
    }

    /** Guests in the room now (`__pmdTestApi.cafeCrowd`). */
    guestCount(): number {
        return this.crowd.guests().length;
    }

    /** Once a frame, `deltaMs` since the last. */
    update(deltaMs: number): void {
        if (this.destroyed) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        this.acc = Math.min(this.acc + deltaMs, TICK_MS * MAX_CATCH_UP_TICKS);
        while (this.acc >= TICK_MS) {
            this.acc -= TICK_MS;
            this.prev.clear();
            for (const guest of this.crowd.guests()) this.prev.set(guest, { x: guest.x, y: guest.y });
            this.crowd.step();
        }
        this.render(this.acc / TICK_MS);
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.bubbles.destroy();
        this.stage?.destroyAll();
        this.bodies.clear();
        this.spawning.clear();
        this.prev.clear();
        this.spacing.clear();
        this.plates.destroy();
    }

    private async preload(): Promise<void> {
        await this.stage
            ?.ensureLoaded(this.deps.room.cast.map(species => ({ species, animations: CUSTOMER_ANIMATIONS })))
            .catch(() => undefined);
        this.castReady = true;
    }

    private render(alpha: number): void {
        const live = new Set<string>();
        const liveBubbles = new Set<string>();
        for (const party of this.crowd.parties) {
            const shown = party.members.flatMap((guest, index) => (guestShown(party, guest) ? [{ guest, index }] : []));
            const drawn = this.spacing.place(
                shown.map(({ guest, index }) => {
                    const from = this.prev.get(guest) ?? guest;
                    return {
                        key: guestKey(party, index),
                        at: unitsToWorld(from.x + (guest.x - from.x) * alpha, from.y + (guest.y - from.y) * alpha),
                        walking: guest.x !== from.x || guest.y !== from.y,
                    };
                }),
            );
            shown.forEach(({ guest, index }, i) => {
                const key = guestKey(party, index);
                live.add(key);
                const body = this.bodyFor(key, party, index, guest);
                if (!body) return;
                this.place(body, party, guest, drawn[i]);
                if (guest.cue) {
                    liveBubbles.add(key);
                    this.bubbles.show(key, this.bubbleContent(guest.cue), body.actor.sprite);
                }
            });
        }
        for (const [key, body] of this.bodies) {
            if (live.has(key)) continue;
            this.stage?.remove(body.actor);
            this.bodies.delete(key);
        }
        this.spacing.sweep(live);
        this.bubbles.sweep(liveBubbles);
        this.drawPlates();
    }

    private bodyFor(key: string, party: CrowdParty, index: number, guest: CrowdGuest): CustomerBody | null {
        const body = this.bodies.get(key);
        if (body) return body;
        if (!this.stage || !this.castReady || this.spawning.has(key)) return null;
        this.spawning.add(key);
        void this.stage
            .spawn(guest.species, unitsToWorld(guest.x, guest.y), { facing: 'down' })
            .then(actor => {
                this.spawning.delete(key);
                if (!actor) return;
                if (this.destroyed || !this.crowd.parties.includes(party)) {
                    this.stage?.remove(actor);
                    return;
                }
                sortMonByFeet(actor.sprite, actor.shadow);
                // The shift's wardrobe rule, hashed off this party (never an RNG draw).
                actor.driver.setAccessories(customerLooks(party, index, {}));
                this.bodies.set(key, { actor, facing: 'down', mode: 'idle' });
            })
            .catch(() => this.spawning.delete(key));
        return null;
    }

    /** Pose and facing from the guest's tick; drawn at `at` (`WalkSpacing`'s spot while walking). */
    private place(body: CustomerBody, party: CrowdParty, guest: CrowdGuest, at: WalkPoint): void {
        const from = this.prev.get(guest) ?? guest;
        const { sprite, shadow } = body.actor;
        sprite.setPosition(at.x, at.y);
        shadow.setPosition(at.x, at.y);
        // The body by its feet; its shadow by `customerShadow` (under the table once seated).
        const depth = sortMonByFeet(sprite);

        const dx = guest.x - from.x;
        const dy = guest.y - from.y;
        const moving = dx !== 0 || dy !== 0;
        const seated = !moving && guest.path.length === 0 && party.beat !== 'entering' && party.beat !== 'leaving';
        const table = seated ? this.deps.room.grid.stations[party.table].c : -1;
        applyCustomerShadow(shadow, customerShadow(depth, seated ? tableDepth(table, this.deps.layout.w) : null));
        let facing = body.facing;
        if (moving) facing = stageDirection(dx, dy);
        else if (seated) facing = seatFacing(this.deps.layout.w, guest.seat, table);
        poseCustomer(body, moving ? 'walk' : seated && party.beat === 'eat' ? 'eat' : 'idle', facing);
    }

    private bubbleContent(cue: CrowdCue): BubbleContent {
        const t = this.deps.storyText;
        if (cue.kind === 'order') {
            return {
                signature: `order:${cue.dish}`,
                text: () => {
                    const dish = getDish(cue.dish);
                    return dish ? t(dish.nameKey) : cue.dish;
                },
                iconKey: dishIconKey(cue.dish),
            };
        }
        return { signature: `remark:${cue.key}`, text: () => t(cue.key) };
    }

    /** A plate per guest while their party eats — full, then empty while they linger. */
    private drawPlates(): void {
        const settled = this.crowd.parties.filter(party => party.beat === 'eat' || party.beat === 'linger');
        const signature = settled.map(party => `${party.id}${party.beat}`).join(',');
        if (signature === this.platesDrawn) return;
        this.platesDrawn = signature;
        this.plates.clear();
        const { layout, room } = this.deps;
        for (const party of settled) {
            const g = this.plates.at(room.grid.stations[party.table].c, layout.w);
            const centre = cellCentre(layout.w, room.grid.stations[party.table].c);
            const table = { x: centre.x, y: centre.y - TABLE_TOP_LIFT };
            for (const guest of party.members) {
                const seat = cellCentre(layout.w, guest.seat);
                // On the table's edge nearest the seat.
                const x = table.x + (seat.x - table.x) * 0.3;
                const y = table.y + (seat.y - table.y) * 0.3;
                g.fillStyle(0xf4f1ea, 1).fillEllipse(x, y, PLATE_W, PLATE_H);
                g.lineStyle(0.5, 0x7a746a, 1).strokeEllipse(x, y, PLATE_W, PLATE_H);
                if (party.beat === 'eat') g.fillStyle(0xd2733a, 1).fillEllipse(x, y - 0.4, PLATE_W - 3, PLATE_H - 1);
            }
        }
    }
}
