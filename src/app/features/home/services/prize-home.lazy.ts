import { EnvironmentInjector, Injectable, inject, runInInjectionContext, type Provider, type Type } from '@angular/core';

import { PIECE_HOME, type PieceHome } from '../../../core/services/craft-bench/piece-home';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { furnitureConverts } from '../../../shared/config/furniture-switch';
import { View2dOnlyService } from './view-2d-only.service';

/**
 * The new home as the prize walls reach it: the services behind it, and the
 * table of what the old furniture became, are fetched when a prize is handed
 * over. The walls' own services load with the game, which needs neither.
 */
@Injectable({ providedIn: 'root' })
export class PrizeHomeLoader implements PieceHome {
    private readonly injector = inject(EnvironmentInjector);
    private readonly crashes = inject(CrashReportService);
    private readonly view2d = inject(View2dOnlyService);

    /** Take a prize of the packs home, once however often it is asked. False when it is not there yet (the fetch failed, say): it is paid for, and the wall asks again the next time it opens. */
    async takePrize(prize: string): Promise<boolean> {
        try {
            const { PackHomeService } = await import('./pack-home.service');
            await this.of(PackHomeService).takePrize(prize);
            return true;
        } catch (error) {
            this.crashes.reportRejection('PrizeHomeLoader.takePrize')(error);
            return false;
        }
    }

    /** An old piece was handed over just now: its new one is at home at once, or from the next start if the fetch failed. */
    async arrived(old: string): Promise<void> {
        try {
            const { FurnitureConversionService } = await import('./furniture-conversion.service');
            await this.of(FurnitureConversionService).arrived(old);
        } catch (error) {
            this.crashes.reportRejection('PrizeHomeLoader.arrived')(error);
        }
    }

    /** Whether the player has a Crafting Table. When that cannot be told it is as if they had: nobody pays for a second one. */
    async hasTable(): Promise<boolean> {
        try {
            const { FurnitureConversionService } = await import('./furniture-conversion.service');
            return await this.of(FurnitureConversionService).hasTable();
        } catch (error) {
            this.crashes.reportRejection('PrizeHomeLoader.hasTable')(error);
            return true;
        }
    }

    /** Whether to tell the player where their Crafting Table is: they have one and it is not out. The simple camp stands it out by itself. */
    async tableWaits(): Promise<boolean> {
        if (!furnitureConverts() || this.view2d.camp()) return false;
        try {
            const { FurnitureConversionService } = await import('./furniture-conversion.service');
            return await this.of(FurnitureConversionService).tableWaits();
        } catch (error) {
            this.crashes.reportRejection('PrizeHomeLoader.tableWaits')(error);
            return false;
        }
    }

    /** Pay for a piece and take it home. `full`: the home keeps no more kinds of furniture. */
    async buyPiece(ware: string, price: number): Promise<'bought' | 'short' | 'full'> {
        const { PackHomeService } = await import('./pack-home.service');
        const homes = this.of(PackHomeService);
        await homes.load();
        if (homes.fullFor(ware)) return 'full';
        return (await homes.buy(ware, price)) ? 'bought' : 'short';
    }

    /** A crafted piece comes home (`PieceHome`). It throws what went wrong, so that nothing is spent on it. */
    async addPieces(ware: string, count: number): Promise<boolean> {
        const { PackHomeService } = await import('./pack-home.service');
        return this.of(PackHomeService).add(ware, count);
    }

    private of<T>(service: Type<T>): T {
        return runInInjectionContext(this.injector, () => inject(service));
    }
}

/** Crafted pieces of the art packs go to the packs' home (`PIECE_HOME`). */
export function providePieceHome(): Provider {
    return { provide: PIECE_HOME, useExisting: PrizeHomeLoader };
}
