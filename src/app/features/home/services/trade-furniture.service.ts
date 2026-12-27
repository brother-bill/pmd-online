import { Injectable, inject } from '@angular/core';

import type { TradeFurnitureStop } from '../../multiplayer/lib/trade-protocol';
import type { TradeMove, TradeWares } from '../../multiplayer/services/trade-furniture';
import { HOME_LOOKS_LOADER, NATURE_CATALOG_LOADER, PACK_ROOM_CATALOG_LOADER } from '../ui/rooms/room-view/room-view.component';
import { freeWares } from '../lib/trade-furniture';
import { PACK_HOME_MOST, lookWare, type PackHome } from '../view-3d/rooms/pack-home';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { wareId } from '../view-3d/rooms/pack-room-wares';
import { PackHomeService } from './pack-home.service';

interface Lists {
    readonly catalog: readonly CatalogPiece[];
    /** Each wall and floor by its ware, and its number among them. */
    readonly looks: ReadonlyMap<string, number>;
}

/** What a trade does to the packs' home (`TradeFurniture`): what of it is free to give, and the moves, each one write of the home's record. */
@Injectable({ providedIn: 'root' })
export class TradeFurnitureService {
    private readonly homes = inject(PackHomeService);
    private readonly loadPieces = inject(PACK_ROOM_CATALOG_LOADER);
    private readonly loadNature = inject(NATURE_CATALOG_LOADER);
    private readonly loadLooks = inject(HOME_LOOKS_LOADER);
    private known: Promise<Lists | null> | null = null;

    readonly decorating = this.homes.decorating;

    /** What the player can give, or null without the packs' lists; and the numbers of the walls and floors. */
    async toGive(): Promise<{ readonly pieces: readonly { readonly ware: string; readonly free: number }[] | null; readonly looks: Lists['looks'] }> {
        const [home, lists] = await Promise.all([this.homes.load(), this.lists()]);
        if (!lists) return { pieces: null, looks: new Map() };
        return { pieces: this.homes.decorating() ? [] : [...freeWares(home, lists.catalog)].map(([ware, free]) => ({ ware, free })), looks: lists.looks };
    }

    async stopFor(wares: TradeWares): Promise<{ readonly stop: TradeFurnitureStop | null; readonly looks: Lists['looks'] }> {
        const [{ owned }, lists] = await Promise.all([this.homes.load(), this.lists()]);
        if (!lists) return { stop: 'unknown', looks: new Map() };
        const sold = new Set([...lists.catalog.map(wareId), ...lists.looks.keys()]);
        const fresh = wares.filter(([ware]) => !owned[ware]).length;
        const stop = wares.some(([ware]) => !sold.has(ware)) ? 'unknown' : fresh && Object.keys(owned).length + fresh > PACK_HOME_MOST.wares ? 'full' : null;
        return { stop, looks: lists.looks };
    }

    async take(trade: string, wares: TradeWares): Promise<boolean> {
        if (await this.moved(trade, 'out')) return true;
        const lists = await this.lists();
        if (!lists) return false;
        return this.homes.trade(`${trade}:out`, wares.map(([ware, count]) => [ware, -count]), home => {
            const free = this.homes.decorating() ? new Map<string, number>() : freeWares(home, lists.catalog);
            return wares.every(([ware, count]) => count > 0 && (free.get(ware) ?? 0) >= count);
        });
    }

    async give(trade: string, move: 'in' | 'back', wares: TradeWares): Promise<void> {
        await this.homes.trade(`${trade}:${move}`, wares);
    }

    async moved(trade: string, move: TradeMove): Promise<boolean> {
        const { trades } = await this.homes.load() as PackHome;
        return trades?.includes(`${trade}:${move}`) === true;
    }

    /** The packs' lists; asked for again next time when any of them did not come. */
    private async lists(): Promise<Lists | null> {
        const lists = await (this.known ??= this.read().catch(() => null));
        if (!lists) this.known = null;
        return lists;
    }

    private async read(): Promise<Lists | null> {
        const [pieces, nature, { walls, floors }] = await Promise.all([this.loadPieces(), this.loadNature(), this.loadLooks()]);
        if (!pieces.length || !nature.length || !walls.length || !floors.length) return null;
        return {
            catalog: [...pieces, ...nature],
            looks: new Map([...walls.map(({ file }, i) => [lookWare('Wall', file), i + 1] as const), ...floors.map(({ file }, i) => [lookWare('Floor', file), i + 1] as const)]),
        };
    }
}
