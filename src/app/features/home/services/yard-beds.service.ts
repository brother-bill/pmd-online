import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import {
    FLOWER_ROW_SEED_GENES,
    flowerColour,
    flowerColourKey,
    flowerSpeciesKey,
    flowerSpeciesOf,
    type FlowerColour,
    type FlowerSpecies,
} from '../../../shared/config/flower-genetics';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { isConvertedFurniture } from '../../../shared/config/furniture-old.config';
import { asCrop, asFlower } from '../../../shared/lib/garden/garden';
import { seedBagPlacement, seedBagToken } from '../../../shared/lib/garden/garden-tools';
import {
    EXTERIOR_ID,
    cellKey,
    footprintCells,
    footprintSize,
    type Cell,
    type PlacedItem,
    type PlacementReason,
    type RoomLayout,
} from '../../../shared/lib/home-layout/placement';
import type { GardenSeedBag } from '../../../shared/types/records/garden';
import { yardRefusalKey } from '../lib/garden-verbs';
import type { BedNews, YardBeds } from '../view-3d/rooms/pack-yard-plot';
import { GardenService } from './garden.service';
import { HomeEditorStore } from './home-editor.store';

/** What of the garden can be brought out into the yard. */
export interface BedRow {
    /** A seed bag, something in storage, or what still stands where the yard does not show it. */
    readonly kind: 'seed' | 'owned' | 'away';
    readonly key: string;
    readonly furnitureId: string;
    readonly name: string;
    readonly count: number;
    /** What it grows into, for its picture. */
    readonly flower: { readonly species: FlowerSpecies; readonly colour: FlowerColour } | null;
    readonly from: { readonly bag: number } | { readonly roomId: string; readonly id: string } | null;
}

/** The one in hand, as the panel and the buttons over it show it. */
export interface BedHeld {
    readonly name: string;
    readonly turns: boolean;
    /** It has not been planted or put down yet. */
    readonly fresh: boolean;
    /** It is planted rather than set down. */
    readonly plant: boolean;
    /** Why it may not be moved at all; it can still be put away. */
    readonly fast: string | null;
    /** Why it may not stand where it is held. */
    readonly trouble: string | null;
    /** What it has grown or was bred into, which storage does not keep. */
    readonly grown: boolean;
}

interface Ground {
    /** The cells nothing may be put on: the house and Sudowoodo's shop where they stand now. */
    readonly blocked: () => ReadonlySet<string>;
    /** As much of the yard as this camp shows. */
    readonly shown: (room: RoomLayout) => RoomLayout;
}

const BAG_ID = 'seed-bag';

/**
 * The garden beds while the yard is furnished (owner 2026-12-26: "I should be
 * able to garden in the new system too"): taken up, moved, turned, put away
 * and planted. What may stand where, what a plant keeps and what each move
 * writes is `HomeEditorStore`'s and `GardenService`'s, as it always was; this
 * only drives them. Every bed put down is saved at once.
 */
@Injectable({ providedIn: 'root' })
export class YardBedsService implements YardBeds {
    private readonly store = inject(HomeEditorStore);
    private readonly garden = inject(GardenService);
    private readonly translations = inject(TranslationService);

    private readonly ground = signal<Ground | null>(null);
    private readonly bags = signal<readonly GardenSeedBag[]>([]);
    /** A seed bag in hand, and where. */
    private readonly bag = signal<{ readonly index: number; readonly bag: GardenSeedBag; readonly cell: Cell } | null>(null);
    /** One chosen that may not be lifted, and why. */
    private readonly fast = signal<{ readonly roomId: string; readonly item: PlacedItem; readonly why: string } | null>(null);
    private readonly refusal = signal<string | null>(null);
    private readonly undoable = signal(false);
    private view: ((news: BedNews) => void) | null = null;
    /** Where the last one was put down: the next of a row goes beside it. */
    private last: Cell | null = null;

    readonly busy = computed(() => this.store.saving());
    readonly canUndo = computed(() => this.undoable() && this.store.canUndo());
    /** What was refused last, in words. */
    readonly refused = this.refusal.asReadonly();

    private readonly item = computed<PlacedItem | null>(() => {
        if (!this.ground()) return null;
        const bag = this.bag();
        if (bag) return seedBagPlacement(bag.bag, bag.cell, '', BAG_ID);
        return this.fast()?.item ?? this.store.heldItem();
    });

    private readonly reason = computed<PlacementReason | null>(() => {
        const item = this.item();
        if (!item || this.fast()) return null;
        if (this.bag()) {
            const yard = this.yard();
            const result = yard && this.garden.fits(yard, item);
            return !result || result.ok ? null : result.reason;
        }
        const result = this.store.validity();
        return !result || result.ok ? null : result.reason;
    });

    readonly inHand = computed<BedHeld | null>(() => {
        const item = this.item();
        const def = item && getFurnitureDef(item.furnitureId);
        if (!item || !def) return null;
        const reason = this.reason();
        const fresh = !this.fast() && !this.store.liftedItem();
        return {
            name: this.nameOf(item),
            turns: !this.bag() && !this.fast() && def.rotations > 1,
            fresh,
            plant: fresh && !!(asFlower(item) ?? asCrop(item)),
            fast: this.fast()?.why ?? null,
            trouble: reason && this.t(yardRefusalKey(reason)),
            grown: !fresh && this.hasGrown(item),
        };
    });

    readonly rows = computed<readonly BedRow[]>(() => {
        const ground = this.ground();
        if (!ground) return [];
        const bags = new Map<string, BedRow>();
        this.bags().forEach((bag, index) => {
            const key = `seed/${seedBagToken(bag)}`;
            const had = bags.get(key);
            const colour = flowerColour(bag.species, bag.genes);
            bags.set(key, had ? { ...had, count: had.count + 1 } : {
                kind: 'seed', key, count: 1, from: { bag: index },
                furnitureId: seedBagPlacement(bag, { x: 0, y: 0 }, '', '').furnitureId,
                name: this.t('story.home.garden.ledger.seed-bag', { species: this.t(flowerSpeciesKey(bag.species)), colour: this.t(flowerColourKey(colour)) }),
                flower: { species: bag.species, colour },
            });
        });
        const owned = this.store.catalogue()
            .filter(({ def }) => def.outdoors && !isConvertedFurniture(def.id))
            .map(({ furnitureId, def, owned: count }): BedRow => {
                const species = flowerSpeciesOf(furnitureId);
                const genes = FLOWER_ROW_SEED_GENES[furnitureId];
                return { kind: 'owned', key: `owned/${furnitureId}`, furnitureId, name: this.t(def.nameKey), count, from: null, flower: species && genes ? { species, colour: flowerColour(species, genes) } : null };
            });
        const away = this.store.rooms().flatMap(room => {
            const seen = room.id === EXTERIOR_ID ? new Set(ground.shown(room).placed) : null;
            return room.placed.filter(item => !seen?.has(item)).map((item): BedRow => ({
                kind: 'away', key: `away/${item.instanceId}`, furnitureId: item.furnitureId, name: this.nameOf(item), count: 1,
                flower: this.flowerOf(item), from: { roomId: room.id, id: item.instanceId },
            }));
        }).filter(({ furnitureId }) => getFurnitureDef(furnitureId));
        return [...bags.values(), ...owned, ...away];
    });

    /** While the yard is furnished; the rooms were read when the camp was. */
    async open(ground: Ground): Promise<void> {
        this.ground.set(ground);
        this.undoable.set(false);
        this.last = null;
        await Promise.all([this.store.refreshCatalogue(), this.readBags()]);
    }

    close(): void {
        this.putBack();
        this.ground.set(null);
        this.refusal.set(null);
        this.undoable.set(false);
    }

    // ─── what the view asks (`YardBeds`) ───

    held(): ReturnType<YardBeds['held']> {
        const item = this.item();
        // One that stands indoors is not in the view.
        if (!item || (this.fast() && this.fast()!.roomId !== EXTERIOR_ID)) return null;
        return { id: item.instanceId, x: item.x, y: item.y, fits: this.reason() === null, fast: this.fast() !== null };
    }

    drawn(): RoomLayout | null {
        const yard = this.yard();
        const ground = this.ground();
        if (!yard || !ground) return null;
        const item = this.fast() ? null : this.item();
        const room = ground.shown(yard);
        return item ? { ...room, placed: [...room.placed, item] } : room;
    }

    watch(view: ((news: BedNews) => void) | null): void {
        this.view = view;
    }

    moveBy(cols: number, rows: number): void {
        const item = this.item();
        const yard = this.yard();
        const def = item && getFurnitureDef(item.furnitureId);
        if (!item || !yard || !def || this.busy()) return;
        const fast = this.fast();
        if (fast) {
            this.refusal.set(fast.why);
            return;
        }
        const { w, h } = footprintSize(def, item);
        this.refusal.set(null);
        this.hold({ x: Math.max(0, Math.min(yard.w - w, item.x + cols)), y: Math.max(0, Math.min(yard.h - h, item.y + rows)) });
        this.view?.('moved');
    }

    /** Down where it is held, and saved; false, and still in hand, where it may not stand. */
    async setDown(): Promise<boolean> {
        const item = this.item();
        const reason = this.reason();
        const bag = this.bag();
        if (!item || this.busy() || this.fast() || reason) return false;
        const at = { x: item.x, y: item.y };
        const lifted = this.origin;
        if (bag) {
            const planted = await this.garden.plantSeedBag(bag.index, EXTERIOR_ID, bag.cell);
            if (!planted.ok) {
                this.refusal.set(this.t(yardRefusalKey(planted.reason)));
                return false;
            }
            this.bag.set(null);
            this.undoable.set(false);
            await this.readBags();
        } else if (lifted && lifted.roomId === EXTERIOR_ID && lifted.item.x === at.x && lifted.item.y === at.y && lifted.item.rot === item.rot && (lifted.item.heading ?? null) === (item.heading ?? null)) {
            this.putBack();
            return true;
        } else {
            if (!(await this.store.place())) {
                this.repeatRefusal();
                return false;
            }
            this.undoable.set(true);
            this.store.select(null);
        }
        this.origin = null;
        this.last = at;
        this.refusal.set(null);
        this.view?.('ground');
        return true;
    }

    /** Let go of it: back where it stood, into its bag or into storage. */
    putBack(): void {
        if (!this.item()) return;
        this.bag.set(null);
        this.fast.set(null);
        this.origin = null;
        this.store.select(null);
        this.refusal.set(null);
        this.view?.('looks');
    }

    // ─── what the panel asks ───

    /** Take up one that stands in the yard. */
    takeUp(id: string): boolean {
        return this.lift(EXTERIOR_ID, id) && (this.view?.('moved'), true);
    }

    /** Take one of the list in hand, as near to there as it fits. */
    take(row: BedRow, near: Cell | null): boolean {
        if (this.busy()) return false;
        if (this.item()) this.putBack();
        this.refusal.set(null);
        this.readGround();
        const { from } = row;
        if (from && 'roomId' in from) {
            if (!this.lift(from.roomId, from.id)) return false;
            // Chosen where it stands, only to be put away.
            if (this.fast()) return true;
            this.showYard();
        } else if (from) {
            const bag = this.bags()[from.bag];
            if (!bag) return false;
            this.bag.set({ index: from.bag, bag, cell: { x: 0, y: 0 } });
        } else {
            this.showYard();
            this.store.select(row.furnitureId);
            if (this.store.heldFurnitureId() !== row.furnitureId) {
                this.repeatRefusal();
                return false;
            }
        }
        this.settleNear(this.last ?? near);
        this.view?.('looks');
        return true;
    }

    turn(): void {
        if (!this.inHand()?.turns || this.busy()) return;
        this.store.rotate();
        this.view?.('looks');
    }

    /** Into storage, or back into its bag; false where there is no room for it. */
    async putAway(): Promise<boolean> {
        const held = this.inHand();
        if (!held || this.busy()) return false;
        if (held.fresh) {
            this.putBack();
            return true;
        }
        const fast = this.fast();
        if (fast && !this.pointAt(fast.roomId, fast.item)) return false;
        const stored = await this.store.putAway();
        if (stored) {
            this.fast.set(null);
            this.origin = null;
            this.undoable.set(true);
            this.refusal.set(null);
            this.view?.('ground');
        } else {
            this.repeatRefusal();
        }
        this.showYard();
        return stored;
    }

    async undo(): Promise<boolean> {
        if (!this.canUndo() || this.busy()) return false;
        this.putBack();
        const undone = await this.store.undo();
        this.undoable.set(false);
        if (undone) this.refusal.set(null);
        else this.repeatRefusal();
        this.view?.('ground');
        return undone;
    }

    // ─── internals ───

    /** Where the one in hand was lifted from. */
    private origin: { readonly roomId: string; readonly item: PlacedItem } | null = null;

    private yard(): RoomLayout | undefined {
        return this.store.rooms().find(({ id }) => id === EXTERIOR_ID);
    }

    private async readBags(): Promise<void> {
        this.bags.set(await this.garden.seedBags());
    }

    /** The house and the shop may have been moved since the camp last looked. */
    private readGround(): void {
        const ground = this.ground();
        if (ground) this.store.setBlockedGround(ground.blocked());
    }

    private showYard(): void {
        const index = this.store.rooms().findIndex(({ id }) => id === EXTERIOR_ID);
        if (index !== this.store.activeRoomIndex()) this.store.selectRoom(index);
    }

    /** The store's cursor on that piece, in its room. */
    private pointAt(roomId: string, item: PlacedItem): boolean {
        const index = this.store.rooms().findIndex(({ id }) => id === roomId);
        const def = getFurnitureDef(item.furnitureId);
        if (index < 0 || !def) return false;
        if (index !== this.store.activeRoomIndex()) this.store.selectRoom(index);
        return footprintCells(def, item).some(cell => {
            this.store.setCursor(cell);
            return this.store.itemUnderCursor()?.instanceId === item.instanceId;
        });
    }

    private lift(roomId: string, id: string): boolean {
        if (this.busy()) return false;
        if (this.item()) this.putBack();
        this.refusal.set(null);
        this.readGround();
        const item = this.store.rooms().find(room => room.id === roomId)?.placed.find(each => each.instanceId === id);
        const def = item && getFurnitureDef(item.furnitureId);
        if (!item || !def || !this.pointAt(roomId, item)) return false;
        if (this.store.lift()) {
            this.origin = { roomId, item };
            return true;
        }
        this.repeatRefusal();
        this.fast.set({ roomId, item, why: this.refusal() ?? '' });
        return true;
    }

    private hold(cell: Cell): void {
        const bag = this.bag();
        if (bag) this.bag.set({ ...bag, cell });
        else this.store.setCursor(cell);
    }

    /** Hold it where it fits nearest to there; where it fits nowhere, right there, which says why. */
    private settleNear(near: Cell | null): void {
        const yard = this.yard();
        if (!yard) return;
        const from = near ?? { x: Math.floor(yard.w / 2), y: Math.floor(yard.h / 2) + 3 };
        const cells = Array.from({ length: yard.w * yard.h }, (_, i) => ({ x: i % yard.w, y: Math.floor(i / yard.w) }));
        const far = (cell: Cell): number => Math.hypot(cell.x - from.x, cell.y - from.y);
        cells.sort((a, b) => far(a) - far(b));
        const closed = this.store.closedGround();
        const clear = (): boolean => {
            const item = this.item();
            const def = item && getFurnitureDef(item.furnitureId);
            return !item || !def || !footprintCells(def, item).some(({ x, y }) => closed.has(cellKey(x, y)));
        };
        // It may stand over the furniture out there, but does not come out onto it by itself while there is room.
        for (const over of [false, true]) {
            for (const cell of cells) {
                this.hold(cell);
                const reason = this.reason();
                if (!reason && (over || clear())) return;
                if (reason === 'slots-full') {
                    this.hold(cells[0]);
                    return;
                }
            }
        }
        this.hold(cells[0]);
    }

    private flowerOf(item: PlacedItem): BedRow['flower'] {
        const flower = asFlower(item);
        return flower ? { species: flower.species, colour: flowerColour(flower.species, flower.state.genes) } : null;
    }

    private nameOf(item: PlacedItem): string {
        const flower = this.flowerOf(item);
        if (flower) return this.t('story.home.garden.status.flower-name', { species: this.t(flowerSpeciesKey(flower.species)), colour: this.t(flowerColourKey(flower.colour)) });
        return this.t(getFurnitureDef(item.furnitureId)?.nameKey ?? item.furnitureId);
    }

    /** Has it anything a new one from storage would not have? */
    private hasGrown(item: PlacedItem): boolean {
        const { state } = item;
        if (!state) return false;
        return (state.stage ?? 'seed') !== 'seed' || (state.genes ?? '') !== (FLOWER_ROW_SEED_GENES[item.furnitureId] ?? state.genes ?? '');
    }

    /** The store says why in its own line; it is shown here. */
    private repeatRefusal(): void {
        const said = this.store.announcement();
        if (said?.tone !== 'refusal') return;
        this.refusal.set(this.t(said.key, { ...said.params, ...(said.itemKey && { item: this.t(said.itemKey) }) }));
    }

    private t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
