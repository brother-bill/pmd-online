import { EnvironmentInjector, Injectable, inject, runInInjectionContext, type Provider, type Type } from '@angular/core';

import { PIECE_HOME, type PieceHome } from '../../../core/services/craft-bench/piece-home';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/**
 * The new home as the prize walls reach it: the services behind it, and the
 * table of what the old furniture became, are fetched when a prize is handed
 * over. The walls' own services load with the game, which needs neither.
 */
@Injectable({ providedIn: 'root' })
export class PrizeHomeLoader implements PieceHome {
    private readonly injector = inject(EnvironmentInjector);
    private readonly crashes = inject(CrashReportService);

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
