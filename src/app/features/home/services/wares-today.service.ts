import { Injectable, computed, inject } from '@angular/core';
import { daysUntilWareRoom, nextGameDayRollover, wareRoomsForDayKey } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { prizeWallOf } from '../../../shared/config/pack-prizes.config';
import { isCraftOnly } from '../../../shared/config/craft-recipes.config';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS, wareId } from '../view-3d/rooms/pack-room-wares';

type Ware = Pick<CatalogPiece, 'file' | 'picture'>;

/**
 * Which furnished rooms stand in the shop today, on the server's clock
 * (`wareRoomsForDayKey`, the rule the server checks a purchase by): all
 * that is in them is for sale but the prizes (`PACK_PRIZES`) and what is only
 * made (`isCraftOnly`). Everything it answers follows the game day by itself.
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

    /** What is said in place of a price for a piece the shop never sells, in a word or two; null for one it does. */
    neverSold(ware: string): string | null {
        const key = prizeWallOf(ware) ? 'prize' : isCraftOnly(ware) ? 'crafted' : null;
        return key && this.translations.instant(`packRooms.wares.${key}`) as string;
    }

    isOnSaleToday(piece: Ware): boolean {
        return this.rooms().includes(piece.file) && !this.neverSold(wareId(piece));
    }

    /** In how many days a piece is for sale, 0 for today; null for one nobody sells. */
    daysUntil(piece: Ware): number | null {
        return this.neverSold(wareId(piece)) ? null : this.waits().get(piece.file) ?? null;
    }

    /** Until the shop has other rooms. */
    secondsLeft(): number {
        const now = this.clock.now();
        return Math.max(0, Math.ceil((nextGameDayRollover(now).getTime() - now.getTime()) / 1000));
    }

    /** Why a piece is not for sale today, in the player's language; null for one that is. */
    whyNot(piece: Ware): string | null {
        const wall = prizeWallOf(wareId(piece));
        if (wall) return this.translations.instant(wall === 'yard' ? 'packRooms.wares.whyNot.yardPrize' : 'packRooms.wares.whyNot.pondPrize') as string;
        if (isCraftOnly(wareId(piece))) return this.translations.instant('packRooms.wares.whyNot.crafted') as string;
        const days = this.daysUntil(piece);
        if (!days) return null;
        if (days === 1) return this.translations.instant('packRooms.wares.whyNot.tomorrow') as string;
        return this.translations.instant('packRooms.wares.whyNot.later', { days }) as string;
    }
}
