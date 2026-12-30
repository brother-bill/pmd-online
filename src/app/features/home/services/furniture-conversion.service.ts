import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { furnitureConverts } from '../../../shared/config/pack-assets';
import { craftingRecordOf } from '../../../shared/lib/records/crafting-records';
import { FurnitureTransferJournal } from '../../../shared/lib/save-repair/furniture-transfer.journal';
import { emptyFishingRecord } from '../../../shared/lib/fishing-records/fishing-records';
import { emptyYardRecords } from '../../../shared/lib/minigames/yard-tickets';
import { hasTable, standTables, tableStands } from '../lib/crafting-table';
import { convert, craftedBefore, lostRecipes, oldPieces, type Counts, type Due } from '../lib/furniture-conversion';
import { FurnitureConversionDialogComponent } from '../ui/dialog/furniture-conversion-dialog/furniture-conversion-dialog.component';
import { PackHomeService } from './pack-home.service';

const addTickets = <T extends { readonly tickets: number }>(record: T, tickets: number): T => ({ ...record, tickets: record.tickets + tickets });

/**
 * Turns the old furniture of the save at hand into the packs'
 * (`furniture-conversion.ts`), pays what goes with it and tells the player.
 * Town asks for it on every quiet entry, so a save is converted however it
 * came to this device, and so is a piece that arrives later.
 */
@Injectable({ providedIn: 'root' })
export class FurnitureConversionService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(PackHomeService);
    private readonly journal = inject(FurnitureTransferJournal);
    private readonly dialogs = inject(DialogService);

    /** `alive`: whoever asked is still there to be told, and the save is still theirs. */
    async run(alive: () => boolean = () => true): Promise<void> {
        if (!furnitureConverts()) return;
        await this.convert();
        const { due } = (await this.homes.load()).converted;
        if (!due.length || !alive()) return;
        for (const each of due) if (!(await this.pay(each, alive))) return;
        if (!alive()) return;
        await firstValueFrom(this.dialogs.open<FurnitureConversionDialogComponent, readonly Due[]>(FurnitureConversionDialogComponent, { data: due }).closed, { defaultValue: undefined });
        const told = new Set(due.map(({ id }) => id));
        await this.homes.update(home => ({ ...home, converted: { ...home.converted, due: home.converted.due.filter(({ id }) => !told.has(id)) } }));
    }

    /** An old piece a prize wall handed over just now: its new one is at home at once, and there is nothing to tell. */
    async arrived(old: string): Promise<void> {
        if (!furnitureConverts()) return;
        const before = new Set((await this.homes.load()).converted.due.map(({ id }) => id));
        await this.convert();
        const plain = (each: Due): boolean => !before.has(each.id) && !each.money && !each.yard && !each.fishing && Object.keys(each.from).join() === old;
        if (!(await this.homes.load()).converted.due.some(plain)) return;
        await this.homes.update(home => ({ ...home, converted: { ...home.converted, due: home.converted.due.filter(each => !plain(each)) } }));
    }

    /** Whether the Workshop shelf has no Crafting Table to sell to this player. */
    async hasTable(): Promise<boolean> {
        const [home, { rooms }] = await Promise.all([this.homes.load(), this.save.getHome()]);
        return hasTable(home, await this.haveOf(rooms));
    }

    /** Whether the player has a Crafting Table and has put none out, so it is nowhere to be seen. */
    async tableWaits(): Promise<boolean> {
        return (await this.hasTable()) && !tableStands(this.homes.home());
    }

    /** All the player has that is converted or paid back, as `convert` counts it. */
    private async haveOf(rooms: Awaited<ReturnType<SaveService['getHome']>>['rooms']): Promise<Counts> {
        const [bag, storage, town] = await Promise.all([this.save.getBag({ converted: true }), this.save.getStorage({ converted: true }), this.save.getTownRecords()]);
        const pieces = oldPieces(rooms, [...bag, ...storage]);
        const { known } = craftingRecordOf(town.crafting);
        return { ...pieces, ...lostRecipes(known), ...craftedBefore(known, pieces) };
    }

    private async convert(): Promise<void> {
        // A piece on its way between storage and a room is in both for a moment: next time, then.
        const { rooms, terrain } = await this.save.getHome();
        if ((await this.journal.pending()).length) return;
        const have = await this.haveOf(rooms);
        if ((await this.journal.pending()).length) return;
        const home = await this.homes.load();
        if (convert(home, have) === home) return;
        // Nothing moved since the rooms were read, or nothing is written.
        await this.homes.update((each, now = rooms) => (JSON.stringify(now ?? []) === JSON.stringify(rooms ?? []) ? standTables(each, convert(each, have), { rooms, terrain }) : each));
    }

    /** Pays one conversion, each kind once however often it is asked; false when the save is no longer the one it was asked for. */
    private async pay({ id, money, yard, fishing }: Due, alive: () => boolean): Promise<boolean> {
        if (money && !(await this.save.creditGiftMoney(id, money, alive))) return false;
        if (yard || fishing) {
            await this.save.mutateTownRecords(current => {
                const records = { ...(current.yard ?? emptyYardRecords()) };
                if (records.refunds?.includes(id)) return { patch: {}, result: null };
                return {
                    patch: {
                        // One receipt for both: they are one write.
                        yard: { ...records, tickets: records.tickets + yard, refunds: [...(records.refunds ?? []), id] },
                        ...(fishing ? { fishing: addTickets(current.fishing ?? emptyFishingRecord(), fishing) } : {}),
                    },
                    result: null,
                };
            });
        }
        this.sync.markDirty();
        return true;
    }
}
