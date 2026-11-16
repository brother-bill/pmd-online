import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../../../shared/config/recipes.config';
import { CUSTOMER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { chatBubbleAnchor } from '../../../../features/multiplayer/lib/chat/bubble-anchor';
import { CutsceneStage, stageDirection } from '../../../../features/dungeon/lib/cutscene/cutscene-stage';
import type { PokemonLoaderService } from '../../../../features/dungeon/lib/dungeon-player/pokemon-loader.service';
import type { CustomerMember, CustomerState, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { AssetService } from '../../../services/asset.service';
import { DISTRICT_DEPTHS, sortMonByFeet } from '../../../../features/town/scenes/district/district-plumbing';
import { applyLooks } from '../cosmetics';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { cellCentre, unitsToWorld } from '../restaurant-map';
import { bubbleSignature, bubblesFor, customerEvents, patienceFor } from './customer-cues';
import type { BubbleCue, PatienceCue } from './customer-cues';
import { CustomerBubbles, dishIconKey, loadDishIcons } from './customer-bubbles';
import { poseCustomer, seatFacing, type CustomerBody } from './customer-pose';
import { KITCHEN_TEXT_PX } from '../kitchen-text';
import { TABLE_TOP_LIFT, TableTops } from './table-tops';
import { WalkSpacing, type WalkPoint } from './walk-spacing';
import { applyCustomerShadow, customerShadow, tableDepth } from './seated-shadow';

/**
 * The two services this layer needs that `KitchenLayerContext` does not
 * carry: the sprite loader (customers are Pokémon) and the asset URLs (dish
 * icons are item textures). Every `DistrictScene` holds both, so they are
 * read off the scene rather than widening R2's context from inside R5's
 * lane — the consolidation pass is the place to promote them into it. A
 * scene without them (a spec's stub) simply draws no customers.
 */
interface SceneServices {
    pokemonLoader?: PokemonLoaderService;
    assetService?: AssetService;
}

/** Over every body (the actor band sorts inside 25–30), under the walk-up prompt. */
const METER_DEPTH = DISTRICT_DEPTHS.stationLabel + 2;
const POP_DEPTH = DISTRICT_DEPTHS.stationLabel + 6;
/** Plates and coins on a table top: over the table, under every body that stands in front of it. */

const METER_BAR_W = 12;
const METER_BAR_H = 2;
const FACE_R = 3.5;
/** Bar fill per stage — the face and the bar's LENGTH carry the meaning; colour only repeats it (§6.3). */
const STAGE_FILL = [0x5ec46a, 0xf2c14e, 0xe0533d] as const;
const FACE_FILL = [0xfff3c4, 0xfff3c4, 0xffc2b0] as const;
const INK = 0x1d1f3e;

const COIN_POP_MS = 900;
const DIRTY_PLATES_DRAWN = 4;
/**
 * How far behind the member ahead a walking member is drawn, world px
 * (`walk-spacing.ts`). Under a cell (16 px), so two neighbouring seats are
 * already that far apart and sitting down never jumps. Drawing geometry, not
 * tuning: the machine's positions are untouched. The idle crowd draws with it too.
 */
export const WALK_SPACING_PX = 12;

/** A member's identity across ticks: its group and its seat in the group. */
const memberKey = (group: number, index: number) => `${group}:${index}`;

/**
 * Customers drawn from the machine's state (doc 45 §4.3, R5).
 *
 * Every customer is a `CutsceneStage` actor — the stage gives the sprite
 * plumbing (spawn, the shared per-species manager, facing) — but the
 * POSITIONS come from `KitchenState.customers` each frame, interpolated
 * between the last two applied ticks exactly as the chefs are. `walkTo` /
 * `walkPath` are never used: they tween on their own clock and would drift
 * from the simulation every client is running.
 *
 * What is on screen is decided in `customer-cues.ts`, which is pure; this
 * file only draws it:
 *
 * - a body per member — walking, standing in the queue, seated facing their
 *   table, `Eat` while they eat (an `Idle` sheet sits still, §4.3);
 * - the `!` wave over a seated group, the order bubble (the dish's keyed
 *   name with its icon beside it) over each member until their dish lands,
 *   and a cross line on the way out after storming off;
 * - a patience meter — a face and a bar — over the table (over the head in
 *   the queue);
 * - the tab while they eat, a coin pop with what a served dish paid, and the
 *   dirty plates they leave for someone to bus.
 *
 * The six species of a service (§2.6) are preloaded with the named
 * `CUSTOMER_ANIMATIONS` set on the first frame, which is the countdown.
 */
export class CustomerLayer implements KitchenLayer {
    private readonly scene: Phaser.Scene;
    private readonly stage?: CutsceneStage;
    private readonly assets?: AssetService;
    private readonly bodies = new Map<string, CustomerBody>();
    private readonly spawning = new Set<string>();
    private readonly bubbles: CustomerBubbles;
    private readonly pops = new Set<Phaser.GameObjects.GameObject>();
    private readonly meters: Phaser.GameObjects.Graphics;
    private readonly tables: TableTops;
    private readonly spacing = new WalkSpacing(WALK_SPACING_PX);
    private preloaded = false;
    /**
     * The cast's managers are in. Spawning waits for it, so every actor of a
     * species shares the ONE manager the preload made (a spawn racing the
     * preload would load a second).
     */
    private castReady = false;
    /** The last state diffed for events — every applied tick is diffed exactly once. */
    private lastDiffed?: KitchenState;
    private destroyed = false;

    constructor(private readonly context: KitchenLayerContext) {
        this.scene = context.scene;
        const services = context.scene as unknown as SceneServices;
        if (services.pokemonLoader) this.stage = new CutsceneStage(this.scene, services.pokemonLoader);
        this.assets = services.assetService;
        this.bubbles = new CustomerBubbles(this.scene, {
            zoom: () => this.scene.cameras.main?.zoom ?? this.context.layout.zoom,
            reducedMotion: this.context.reducedMotion,
        });
        this.meters = this.scene.add.graphics().setDepth(METER_DEPTH);
        this.tables = new TableTops(this.scene);
    }

    render(state: KitchenState, prev: KitchenState, alpha: number): void {
        if (this.destroyed) return;
        if (!this.preloaded) {
            this.preloaded = true;
            void this.preload(state);
        }
        if (state !== this.lastDiffed) {
            // Diffed against the last state SEEN, not `prev`: a frame that
            // caught up several ticks would otherwise skip the ones between.
            // States are never mutated (`stepKitchen` returns a new one), so
            // holding the reference is holding that tick.
            const events = customerEvents(this.context.grid, this.lastDiffed ?? prev, state);
            this.lastDiffed = state;
            for (const { table, order } of events.served) this.coinPop(table, order.pay + order.tip);
        }

        const before = new Map(prev.customers.map(group => [group.id, group]));
        const live = new Set<string>();
        const liveBubbles = new Set<string>();
        // In the phone's Glance two bubbles over neighbouring stools ran into
        // one another; the bar's chips carry every order there.
        const glance = this.context.glance();
        for (const group of state.customers) {
            const was = before.get(group.id);
            const cues = bubblesFor(group, state.orders);
            const drawn = this.spacing.place(
                group.members.map((member, index) => {
                    const from = was?.members[index] ?? member;
                    return {
                        key: memberKey(group.id, index),
                        at: interpolated(from, member, alpha),
                        walking: member.x !== from.x || member.y !== from.y,
                    };
                }),
            );
            group.members.forEach((member, index) => {
                const key = memberKey(group.id, index);
                live.add(key);
                const body = this.bodyFor(key, group, index, member, state);
                if (!body) return;
                this.place(body, group, member, was?.members[index] ?? member, drawn[index]);
                const cue = cues[index];
                if (cue && !glance) {
                    liveBubbles.add(key);
                    this.bubbles.show(key, this.bubbleContent(cue), body.actor.sprite);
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
        this.drawMeters(state);
        this.drawTables(state);
    }

    destroy(): void {
        this.destroyed = true;
        this.bubbles.destroy();
        for (const pop of this.pops) pop.destroy();
        this.pops.clear();
        this.stage?.destroyAll();
        this.bodies.clear();
        this.spawning.clear();
        this.spacing.clear();
        this.meters.destroy();
        this.tables.destroy();
    }

    // ─── loading ───

    /**
     * The whole service's cast is known at tick 0 — the schedule is in the
     * state — so it loads during the countdown, not as each group walks in.
     * The dish icons ride along: they are small item textures, one per menu dish.
     */
    private async preload(state: KitchenState): Promise<void> {
        const species = [...new Set(state.schedule.flatMap(arrival => arrival.species))];
        loadDishIcons(this.scene, this.assets, state.menu);
        await this.stage
            ?.ensureLoaded(species.map(name => ({ species: name, animations: CUSTOMER_ANIMATIONS })))
            .catch(() => undefined);
        this.castReady = true;
    }

    // ─── bodies ───

    /** The member's body, spawning it on first sight. Null while its sheet loads (or if it never does). */
    private bodyFor(
        key: string,
        group: CustomerState,
        index: number,
        member: CustomerMember,
        state: KitchenState,
    ): CustomerBody | null {
        const body = this.bodies.get(key);
        if (body) return body;
        if (!this.stage || !this.castReady || this.spawning.has(key)) return null;
        this.spawning.add(key);
        const at = unitsToWorld(member.x, member.y);
        void this.stage
            .spawn(member.species, at, { facing: 'down' })
            .then(actor => {
                this.spawning.delete(key);
                if (!actor) return;
                if (this.destroyed) {
                    actor.destroy();
                    return;
                }
                sortMonByFeet(actor.sprite, actor.shadow);
                applyLooks(actor, group, index, state);
                this.bodies.set(key, { actor, facing: 'down', mode: 'idle' });
            })
            .catch(() => this.spawning.delete(key));
        return null;
    }

    /**
     * Facing and animation from the machine — never from a tween — at `at`:
     * the machine's position, or a walking member's spot behind the one ahead
     * (`WalkSpacing`).
     */
    private place(body: CustomerBody, group: CustomerState, to: CustomerMember, from: CustomerMember, at: WalkPoint): void {
        const { sprite, shadow } = body.actor;
        sprite.setPosition(at.x, at.y);
        shadow.setPosition(at.x, at.y);
        // The body by its feet; its shadow by `customerShadow` (under the table once seated).
        const depth = sortMonByFeet(sprite);

        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const moving = dx !== 0 || dy !== 0;
        const seated = !moving && to.seat >= 0 && group.table >= 0 && to.path.length === 0;
        const table = seated ? this.context.grid.stations[group.table].c : -1;
        applyCustomerShadow(shadow, customerShadow(depth, seated ? tableDepth(table, this.context.layout.w) : null));
        let facing = body.facing;
        if (moving) facing = stageDirection(dx, dy);
        // Seated: face the table they are eating at.
        else if (seated) facing = seatFacing(this.context.layout.w, to.seat, table);
        poseCustomer(body, moving ? 'walk' : group.phase === 'eating' ? 'eat' : 'idle', facing);
    }

    // ─── bubbles ───

    private bubbleContent(cue: BubbleCue): { signature: string; text: () => string; iconKey?: string } {
        return {
            signature: bubbleSignature(cue),
            text: () => this.bubbleText(cue),
            iconKey: cue.kind === 'order' ? dishIconKey(cue.dish) : undefined,
        };
    }

    /**
     * The order bubble's text is the dish's own name key — the key the
     * announcer's `story.restaurant.customer.line.order` nests (§6.2: the
     * bubble and the live region say the same thing).
     */
    private bubbleText(cue: BubbleCue): string {
        const t = this.context.storyText;
        switch (cue.kind) {
            case 'wave':
                return t('story.restaurant.customer.bubble.wave');
            case 'cross':
                return t('story.restaurant.customer.bubble.cross');
            case 'order': {
                const dish = getDish(cue.dish);
                const name = dish ? t(dish.nameKey) : cue.dish;
                // A steak says how it is wanted, as the ticket does.
                return cue.done ? t('story.restaurant.hud.dishDone', { dish: name, done: t(cue.done) }) : name;
            }
        }
    }

    // ─── meters, tables, coins ───

    /** A face and a bar per waiting group: over its table once seated, over its head in the queue. */
    private drawMeters(state: KitchenState): void {
        const g = this.meters;
        g.clear();
        const relaxed = (BALANCE.restaurant.assist.patience[state.assists.patience] ?? 1) === 0;
        for (const group of state.customers) {
            const cue = patienceFor(group, relaxed);
            if (!cue) continue;
            const anchor = this.meterAnchor(group);
            if (anchor) drawMeter(g, anchor.x, anchor.y, cue);
        }
    }

    private meterAnchor(group: CustomerState): { x: number; y: number } | null {
        if (group.table >= 0) {
            const at = cellCentre(this.context.layout.w, this.context.grid.stations[group.table].c);
            return { x: at.x, y: at.y - 5 - TABLE_TOP_LIFT };
        }
        const lead = this.bodies.get(memberKey(group.id, 0));
        if (!lead || !lead.actor.sprite.visible) return null;
        const at = chatBubbleAnchor(lead.actor.sprite);
        return { x: at.x, y: at.y + 4 };
    }

    /** Dirty plates on every table (the machine's `count`), and the tab while a group eats. */
    private drawTables(state: KitchenState): void {
        this.tables.clear();
        const { grid, layout } = this.context;
        for (const t of grid.tables) {
            const cell = state.cells[t];
            if (!cell) continue;
            const g = this.tables.at(grid.stations[t].c, layout.w);
            const centre = cellCentre(layout.w, grid.stations[t].c);
            const at = { x: centre.x, y: centre.y - TABLE_TOP_LIFT };
            const plates = Math.min(DIRTY_PLATES_DRAWN, cell.count);
            for (let i = 0; i < plates; i++) {
                const y = at.y + 3 - i * 1.5;
                g.fillStyle(0xf4f1ea, 1).fillEllipse(at.x - 3, y, 8, 3.5);
                g.lineStyle(0.5, 0x7a746a, 1).strokeEllipse(at.x - 3, y, 8, 3.5);
            }
            // The leftovers on the top plate, so a stack reads as DIRTY without colour alone.
            if (plates > 0) g.fillStyle(0x9a6b3e, 1).fillCircle(at.x - 2, at.y + 3 - (plates - 1) * 1.5, 0.8);
        }
        for (const group of state.customers) {
            if (group.phase !== 'eating' || group.table < 0) continue;
            const g = this.tables.at(grid.stations[group.table].c, layout.w);
            const centre = cellCentre(layout.w, grid.stations[group.table].c);
            const at = { x: centre.x, y: centre.y - TABLE_TOP_LIFT };
            g.fillStyle(0xf2c14e, 1).lineStyle(0.5, 0x7a5a1a, 1);
            for (const [dx, dy] of [[4, 3], [5.5, 1.5]] as const) {
                g.fillCircle(at.x + dx, at.y + dy, 1.6);
                g.strokeCircle(at.x + dx, at.y + dy, 1.6);
            }
        }
    }

    /** What a served dish paid, rising off its table (reduced motion: it stays put, then goes). */
    private coinPop(station: number, amount: number): void {
        const at = cellCentre(this.context.layout.w, this.context.grid.stations[station]?.c ?? 0);
        const label = this.context
            .text(at.x, at.y - 8, this.context.storyText('story.restaurant.customer.bubble.paid', { amount: String(amount) }), KITCHEN_TEXT_PX.label, {
                color: '#ffd84a',
                stroke: '#3a2a0a',
                strokeThickness: 2,
            })
            .setOrigin(0.5, 1)
            .setDepth(POP_DEPTH);
        this.pops.add(label);
        const done = () => {
            this.pops.delete(label);
            label.destroy();
        };
        if (this.context.reducedMotion) {
            this.scene.time.delayedCall(COIN_POP_MS, done);
            return;
        }
        this.scene.tweens.add({
            targets: label,
            y: label.y - 8,
            alpha: 0,
            duration: COIN_POP_MS,
            ease: 'Quad.easeOut',
            onComplete: done,
        });
    }
}

/** A member's world position between two applied ticks. */
function interpolated(from: CustomerMember, to: CustomerMember, alpha: number): WalkPoint {
    const a = Math.min(1, Math.max(0, alpha));
    return unitsToWorld(from.x + (to.x - from.x) * a, from.y + (to.y - from.y) * a);
}

/**
 * The meter: a face (content / impatient / cross by its MOUTH) then a bar
 * whose length is the patience left. Colour repeats the stage and is never
 * the only way to read it (§6.3, WCAG 1.4.1).
 */
function drawMeter(g: Phaser.GameObjects.Graphics, cx: number, cy: number, cue: PatienceCue): void {
    const faceX = cx - (METER_BAR_W + FACE_R * 2 + 1) / 2 + FACE_R;
    const barX = faceX + FACE_R + 1;
    const barY = cy - METER_BAR_H / 2;

    g.fillStyle(INK, 0.85).fillRect(barX - 0.5, barY - 0.5, METER_BAR_W + 1, METER_BAR_H + 1);
    g.fillStyle(STAGE_FILL[cue.stage], 1).fillRect(barX, barY, Math.max(0.5, METER_BAR_W * cue.fraction), METER_BAR_H);

    g.fillStyle(FACE_FILL[cue.stage], 1).fillCircle(faceX, cy, FACE_R);
    g.lineStyle(0.75, INK, 1).strokeCircle(faceX, cy, FACE_R);
    g.fillStyle(INK, 1);
    g.fillRect(faceX - 1.6, cy - 1.4, 0.9, 0.9);
    g.fillRect(faceX + 0.7, cy - 1.4, 0.9, 0.9);
    g.lineStyle(0.75, INK, 1);
    g.beginPath();
    switch (cue.stage) {
        case 0: // a smile
            g.moveTo(faceX - 1.5, cy + 0.6);
            g.lineTo(faceX - 0.5, cy + 1.6);
            g.lineTo(faceX + 0.5, cy + 1.6);
            g.lineTo(faceX + 1.5, cy + 0.6);
            break;
        case 1: // a flat line
            g.moveTo(faceX - 1.5, cy + 1.3);
            g.lineTo(faceX + 1.5, cy + 1.3);
            break;
        case 2: // a frown, and cross brows
            g.moveTo(faceX - 1.5, cy + 2);
            g.lineTo(faceX - 0.5, cy + 1);
            g.lineTo(faceX + 0.5, cy + 1);
            g.lineTo(faceX + 1.5, cy + 2);
            g.moveTo(faceX - 2, cy - 2.6);
            g.lineTo(faceX - 0.6, cy - 1.9);
            g.moveTo(faceX + 2, cy - 2.6);
            g.lineTo(faceX + 0.6, cy - 1.9);
            break;
    }
    g.strokePath();
}
