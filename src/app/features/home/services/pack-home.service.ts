import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { LIB_STORAGE } from '@singularity/ngx-utils';

import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { isCraftOnly } from '../../../shared/config/craft-recipes.config';
import { prizeWallOf } from '../../../shared/config/pack-prizes.config';
import { takePrize } from '../lib/furniture-conversion';
import { PACK_HOME_MOST, emptyPackHome, readPackHome, type KeptRoom, type PackHome } from '../view-3d/rooms/pack-home';
import { BIG_HOME } from '../view-3d/rooms/pack-room';
import { HomeService } from './home.service';

/** Whether a developer furnishes with everything there is, on this browser. */
const EVERY_PIECE_KEY = 'pmd.devTools.everyPiece.v1';

/**
 * The home of the art packs as it is saved: the rooms the player built, what
 * stands in them, the furniture they own and what they are after in the shop
 * (`pack-home.ts`). `load` it before showing a home or the shop; everything
 * it answers is of the save that was loaded.
 */
@Injectable({ providedIn: 'root' })
export class PackHomeService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly crashes = inject(CrashReportService);
    private readonly visitors = inject(HomeService);
    private readonly record = signal<PackHome>(emptyPackHome());
    /** Changes still on their way to the save: what they wrote is shown already. */
    private writing = 0;

    readonly home = this.record.asReadonly();
    /** What the player has to furnish with; for a developer who asked for it, all there is (`useEveryPiece`). */
    readonly owned = computed<Readonly<Record<string, number>>>(() => ({ ...this.every(), ...this.record().owned }));
    private readonly storage = inject(LIB_STORAGE);
    private readonly every = signal<Readonly<Record<string, number>> | null>(null);

    async load(): Promise<PackHome> {
        const { placed } = await this.save.getHome();
        const home = readPackHome(placed);
        if (!this.writing) this.record.set(home);
        if (isDevMode() && !this.every() && this.storage.getItem(EVERY_PIECE_KEY)) {
            try {
                await this.useEveryPiece(true);
            } catch (error) {
                this.crashes.reportRejection('PackHomeService.everyPiece')(error);
            }
        }
        return home;
    }

    /**
     * Dev tools (owner 2026-12-24: "grant all the furniture, walls,
     * decorations"): furnish with every piece, wall and floor there is, on
     * this browser until it is switched off. Thousands of them would not fit
     * a save, so none is written to it. Answers how many there are.
     */
    async useEveryPiece(on: boolean): Promise<number> {
        if (!on || !isDevMode()) {
            this.storage.removeItem?.(EVERY_PIECE_KEY);
            this.every.set(null);
            return 0;
        }
        const { everyPiece } = await import('./every-piece');
        const all = await everyPiece();
        this.storage.setItem(EVERY_PIECE_KEY, '1');
        this.every.set(all);
        return Object.keys(all).length;
    }

    readonly hasEveryPiece = computed(() => this.every() !== null);

    /**
     * Change it, here at once and in the save behind every write before it.
     * The save's own copy is what changes, never the one shown here: a change
     * made before `load`, or after another tab's, loses nothing. The change is
     * handed the old home's rooms as they are stored too, but not when it is
     * tried on the one shown here.
     */
    async update(change: (home: PackHome, rooms?: readonly Record<string, unknown>[]) => PackHome): Promise<void> {
        this.record.update(home => change(home));
        this.writing++;
        let kept: PackHome | null = null;
        try {
            const saved = await this.save.changeHomeIfOwned(({ placed = [], rooms }) => {
                kept = change(readPackHome(placed), rooms ?? []);
                const { id } = kept;
                return { placed: [...placed.filter(each => each['id'] !== id), { ...kept }] };
            });
            if (!saved) throw new Error('the save was replaced while its home was changed');
        } finally {
            this.writing--;
            if (this.writing === 0) {
                if (kept) this.record.set(kept);
                else await this.load().catch(() => undefined);
            }
        }
        this.sync.markDirty();
    }

    /** The same, for a caller that does not wait: a write that failed is reported. */
    change(change: (home: PackHome) => PackHome): void {
        this.update(change).catch(this.crashes.reportRejection('PackHomeService.change'));
    }

    /** Keep a room's plan, or its furniture (null: as it comes). */
    keepRoom(id: string, { plan, pieces }: { readonly plan?: KeptRoom['plan']; readonly pieces?: KeptRoom['pieces'] | null }): void {
        const short = (value: number): number => Math.round(value * 1000) / 1000;
        this.update(home => {
            const was = home.rooms[id] ?? {};
            const kept = pieces === undefined ? was.pieces : pieces?.map(piece => ({ ...piece, x: short(piece.x), y: short(piece.y), z: short(piece.z), turn: short(piece.turn) }));
            return { ...home, rooms: { ...home.rooms, [id]: { ...((plan ?? was.plan) && { plan: plan ?? was.plan }), ...(kept && { pieces: kept }) } } };
        }).then(() => {
            // Visitors are given the home as it now is in the save.
            if (id === BIG_HOME.id) this.visitors.markDirty();
        }).catch(this.crashes.reportRejection('PackHomeService.keepRoom'));
    }

    /** Whether the player owns as many kinds of furniture as a home keeps; more of a kind they have always fits. */
    fullFor(ware: string): boolean {
        const { owned } = this.record();
        return !owned[ware] && Object.keys(owned).length >= PACK_HOME_MOST.wares;
    }

    count(ware: string): number {
        return this.owned()[ware] ?? 0;
    }

    /** Take a prize of the packs home (`PACK_PRIZES`), once however often it is asked. */
    async takePrize(prize: string): Promise<void> {
        const home = await this.load();
        if (takePrize(home, prize) !== home) await this.update(each => takePrize(each, prize));
    }

    /** Take home some that were made; false, and nothing changed, without space for another kind. */
    async add(ware: string, count: number): Promise<boolean> {
        await this.load();
        if (this.fullFor(ware)) return false;
        await this.update(home => withMore(home, ware, count));
        return true;
    }

    /** Pay for one and take it home; false, and nothing changed, for a player who is short or has no space for another kind, and for what is no shop's to sell. */
    async buy(ware: string, price: number): Promise<boolean> {
        if (prizeWallOf(ware) || isCraftOnly(ware) || this.fullFor(ware)) return false;
        if (!(await this.save.spendMoney(price))) return false;
        try {
            await this.update(home => withMore(home, ware, 1));
        } catch (error) {
            // Not taken home, so not paid for.
            await this.save.earnMoney(price);
            throw error;
        }
        return true;
    }
}

function withMore(home: PackHome, ware: string, count: number): PackHome {
    return { ...home, owned: { ...home.owned, [ware]: (home.owned[ware] ?? 0) + count } };
}
