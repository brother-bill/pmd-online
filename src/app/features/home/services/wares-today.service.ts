import { Injectable, computed, inject, signal } from '@angular/core';
import { nextGameDayRollover } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { wareId } from '../view-3d/rooms/pack-room-wares';
import { daysUntilOffered, wareRows, waresToday, type WareRow } from '../view-3d/rooms/wares-today';

/**
 * What of the furniture is for sale today, on the server's clock
 * (`wares-today.ts`). `stock` it with what the shop sells; everything it
 * answers follows the game day by itself.
 */
@Injectable({ providedIn: 'root' })
export class WaresTodayService {
    private readonly clock = inject(ServerClock);
    private readonly translations = inject(TranslationService);
    private readonly rows = signal<readonly WareRow[]>([]);
    private readonly today = computed(() => waresToday(this.rows(), this.clock.gameDay()));
    private readonly ids = computed(() => new Set(this.today()?.ids));

    /** The room whose whole set is for sale today, by its file. */
    readonly featured = computed(() => this.today()?.featured ?? null);

    stock(catalog: readonly CatalogPiece[]): void {
        this.rows.set(wareRows(catalog));
        void this.clock.ensureSynced();
    }

    isOnSaleToday(piece: Pick<CatalogPiece, 'file' | 'picture'>): boolean {
        return this.ids().has(wareId(piece));
    }

    /** Until the stock changes. */
    secondsLeft(): number {
        const now = this.clock.now();
        return Math.max(0, Math.ceil((nextGameDayRollover(now).getTime() - now.getTime()) / 1000));
    }

    /** Why a piece is not for sale today, in the player's language; null for one that is. */
    whyNot(piece: Pick<CatalogPiece, 'file' | 'picture'>): string | null {
        const days = daysUntilOffered(this.rows(), wareId(piece), this.clock.gameDay());
        if (!days) return null;
        if (days === 1) return this.translations.instant('packRooms.wares.whyNot.tomorrow') as string;
        return this.translations.instant('packRooms.wares.whyNot.later', { days }) as string;
    }
}
