import { Injectable, computed, inject } from '@angular/core';
import { daysUntilWareRoom, nextGameDayRollover, wareRoomsForDayKey } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS } from '../view-3d/rooms/pack-room-wares';

/**
 * Which furnished rooms stand in the shop today, on the server's clock
 * (`wareRoomsForDayKey`, the rule the server checks a purchase by): all
 * that is in them is for sale. Everything it answers
 * follows the game day by itself.
 */
@Injectable({ providedIn: 'root' })
export class WaresTodayService {
    private readonly clock = inject(ServerClock);
    private readonly translations = inject(TranslationService);

    /** The game day everything here is of. */
    readonly day = computed(() => this.clock.gameDay());
    /** The files of the rooms in the shop. */
    readonly rooms = computed<readonly number[]>(() => wareRoomsForDayKey(ROLLED_ROOMS, this.day()), { equal: (a, b) => a.join() === b.join() });
    /** For every room, in how many days it is in the shop. */
    private readonly waits = computed(() => {
        const day = this.day();
        return new Map(ROLLED_ROOMS.map(({ file }) => [file, daysUntilWareRoom(ROLLED_ROOMS, file, day)]));
    });

    /** Ask the server what day it is. */
    start(): void {
        void this.clock.ensureSynced();
    }

    isOnSaleToday({ file }: Pick<CatalogPiece, 'file'>): boolean {
        return this.rooms().includes(file);
    }

    /** In how many days a piece is for sale, 0 for today; null for one nobody sells. */
    daysUntil({ file }: Pick<CatalogPiece, 'file'>): number | null {
        return this.waits().get(file) ?? null;
    }

    /** Until the shop has other rooms. */
    secondsLeft(): number {
        const now = this.clock.now();
        return Math.max(0, Math.ceil((nextGameDayRollover(now).getTime() - now.getTime()) / 1000));
    }

    /** Why a piece is not for sale today, in the player's language; null for one that is. */
    whyNot(piece: Pick<CatalogPiece, 'file'>): string | null {
        const days = this.daysUntil(piece);
        if (!days) return null;
        if (days === 1) return this.translations.instant('packRooms.wares.whyNot.tomorrow') as string;
        return this.translations.instant('packRooms.wares.whyNot.later', { days }) as string;
    }
}
