import { EnvironmentInjector, Injectable, inject, runInInjectionContext, signal, type Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { packsOn, warePicture } from '../../../shared/config/pack-assets';
import { TRADE_FURNITURE, type TradeFurniture, type TradePiece, type TradeWares } from '../../multiplayer/services/trade-furniture';
import type { TradeFurnitureStop } from '../../multiplayer/lib/trade-protocol';
import { lookPicture } from '../view-3d/rooms/home-looks';
import { pieceLabel } from '../view-3d/rooms/pack-room-decor';
import { piecePicture, NATURE_FILE, natureOf } from '../view-3d/rooms/pack-yard';
import type { TradeFurnitureService } from './trade-furniture.service';

/** The packs' home as a trade reaches it (`TRADE_FURNITURE`). The trade starts with the game; the home and its lists are fetched when furniture is asked about. */
@Injectable({ providedIn: 'root' })
export class TradeFurnitureLoader implements TradeFurniture {
    private readonly injector = inject(EnvironmentInjector);
    private readonly translations = inject(TranslationService);

    readonly on = packsOn;
    readonly pieces = signal<readonly TradePiece[] | null>(null);
    readonly decorating = signal(false);
    /** The walls and floors by their ware, numbered as the shop has them. */
    private readonly looks = signal<ReadonlyMap<string, number>>(new Map());

    async load(): Promise<void> {
        const home = await this.home();
        const { pieces, looks } = await home.toGive();
        this.looks.set(looks);
        this.decorating.set(home.decorating());
        this.pieces.set(pieces?.map(({ ware, free }) => ({ ware, free, name: this.name(ware) })).sort((a, b) => a.name.localeCompare(b.name)) ?? null);
    }

    name(ware: string): string {
        const [from, name] = ware.split('/');
        if (from !== 'Wall' && from !== 'Floor') return pieceLabel(name.replace(/^[a-z]+-/, '').replace(/-[a-z]$/, '').replace(/-/g, ' '));
        const kind = from === 'Wall' ? 'wall' : 'floor';
        const number = this.looks().get(ware);
        return this.translations.instant(number ? `packRooms.home.nth.${kind}` : `story.trade.furniture.${kind}`, { number: number ?? '' }) as string;
    }

    picture(ware: string): string | null {
        const [from, name] = ware.split('/');
        if (from === 'Wall' || from === 'Floor') return lookPicture(from, name);
        const [nature] = natureOf([ware]);
        return nature ? piecePicture({ file: NATURE_FILE, picture: nature }) : warePicture(ware);
    }

    async stopFor(wares: TradeWares): Promise<TradeFurnitureStop | null> {
        const { stop, looks } = await (await this.home()).stopFor(wares);
        this.looks.set(looks);
        return stop;
    }

    async take(trade: string, wares: TradeWares): Promise<boolean> {
        return (await this.home()).take(trade, wares);
    }

    async give(trade: string, move: 'in' | 'back', wares: TradeWares): Promise<void> {
        await (await this.home()).give(trade, move, wares);
    }

    async moved(trade: string, move: 'out' | 'in' | 'back'): Promise<boolean> {
        return (await this.home()).moved(trade, move);
    }

    private async home(): Promise<TradeFurnitureService> {
        const { TradeFurnitureService } = await import('./trade-furniture.service');
        return runInInjectionContext(this.injector, () => inject(TradeFurnitureService));
    }
}

/** Furniture of the packs' home can be traded (`TRADE_FURNITURE`). */
export function provideTradeFurniture(): Provider {
    return { provide: TRADE_FURNITURE, useExisting: TradeFurnitureLoader };
}
