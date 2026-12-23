import { Injectable, computed, inject, signal } from '@angular/core';

import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { emptyPackHome, readPackHome, type KeptRoom, type PackHome } from '../view-3d/rooms/pack-home';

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
    private readonly record = signal<PackHome>(emptyPackHome());
    /** What else is in the save's list, not ours to lose. */
    private others: readonly Record<string, unknown>[] = [];

    readonly home = this.record.asReadonly();
    readonly owned = computed(() => this.record().owned);

    async load(): Promise<PackHome> {
        const { placed = [] } = await this.save.getHome();
        const home = readPackHome(placed);
        this.others = placed.filter(each => each['id'] !== home.id);
        this.record.set(home);
        return home;
    }

    /** Change it, here at once and in the save behind every write before it. */
    async update(change: (home: PackHome) => PackHome): Promise<void> {
        this.record.update(change);
        await this.save.updateHomeIfOwned({ placed: [...this.others, { ...this.record() }] }, () => true);
        this.sync.markDirty();
    }

    /** The same, for a caller that does not wait: a write that failed is reported. */
    change(change: (home: PackHome) => PackHome): void {
        this.update(change).catch(this.crashes.reportRejection('PackHomeService.change'));
    }

    /** Keep a room's plan, or its furniture (null: as it comes). */
    keepRoom(id: string, { plan, pieces }: { readonly plan?: KeptRoom['plan']; readonly pieces?: KeptRoom['pieces'] | null }): void {
        const short = (value: number): number => Math.round(value * 1000) / 1000;
        this.change(home => {
            const was = home.rooms[id] ?? {};
            const kept = pieces === undefined ? was.pieces : pieces?.map(piece => ({ ...piece, x: short(piece.x), y: short(piece.y), z: short(piece.z), turn: short(piece.turn) }));
            return { ...home, rooms: { ...home.rooms, [id]: { ...((plan ?? was.plan) && { plan: plan ?? was.plan }), ...(kept && { pieces: kept }) } } };
        });
    }

    count(ware: string): number {
        return this.record().owned[ware] ?? 0;
    }

    /** Pay for one and take it home; false, and nothing changed, for a player who is short. */
    async buy(ware: string, price: number): Promise<boolean> {
        if (!(await this.save.spendMoney(price))) return false;
        await this.update(home => ({ ...home, owned: { ...home.owned, [ware]: (home.owned[ware] ?? 0) + 1 } }));
        return true;
    }
}
