import { Injectable, computed, inject } from '@angular/core';

import { PACK_HOME_MOST } from '../view-3d/rooms/pack-home';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { wareId } from '../view-3d/rooms/pack-room-wares';
import { PackHomeService } from './pack-home.service';

type Ware = Pick<CatalogPiece, 'file' | 'picture'>;

/**
 * The furniture a player is after (owner ask 2026-12-21): single pieces, and
 * whole rooms (owner ask 2026-12-22), marked while decorating or in the shop
 * and counted on the shop's tabs. Kept in the save, with the home
 * (`PackHomeService`).
 */
@Injectable({ providedIn: 'root' })
export class WaresTrackedService {
    private readonly homes = inject(PackHomeService);
    private readonly known = computed(() => new Set(this.homes.home().tracked));
    private readonly wanted = computed(() => new Map(this.designs().flatMap(({ id, wares }) => wares.map(ware => [ware, id] as const))));

    readonly designs = computed(() => this.homes.home().designs);

    /** Marked by itself. */
    has(piece: Ware): boolean {
        return this.known().has(wareId(piece));
    }

    /** The tracked room a piece is part of, by its id. */
    designOf(piece: Ware): string | null {
        return this.wanted().get(wareId(piece)) ?? null;
    }

    /** Marked, or part of a tracked room. */
    wants(piece: Ware): boolean {
        return this.has(piece) || this.designOf(piece) !== null;
    }

    toggle(piece: Ware): void {
        const id = wareId(piece);
        this.homes.change(home => ({ ...home, tracked: home.tracked.includes(id) ? home.tracked.filter(each => each !== id) : [...home.tracked, id].slice(-PACK_HOME_MOST.tracked) }));
    }

    hasDesign(id: string): boolean {
        return this.designs().some(room => room.id === id);
    }

    /** Track a whole room as it is furnished now, or stop. */
    toggleDesign(id: string, pieces: readonly Ware[]): void {
        this.homes.change(home => ({
            ...home,
            designs: home.designs.some(room => room.id === id) ? home.designs.filter(room => room.id !== id) : [...home.designs, { id, wares: [...new Set(pieces.map(wareId))].slice(0, PACK_HOME_MOST.designWares) }].slice(-PACK_HOME_MOST.designs),
        }));
    }
}
