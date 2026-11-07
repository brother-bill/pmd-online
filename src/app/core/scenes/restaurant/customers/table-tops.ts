import type Phaser from 'phaser';
import { CAFE_SURFACE_LIFT } from '../../../../shared/config/restaurant/cafe-furniture';
import { districtPropDepth } from '../../district/district-plumbing';
import { ROOM_CELL_PX } from '../restaurant-map';

/**
 * What lies on the dining tables — dirty plates, a party's tab, an idle
 * guest's plate — drawn ON each table's top. The café art's round tables
 * stand in the Pokémon's y-sort (`room/room-art.ts`), so one graphics per
 * table ROW, a hair over that row's furniture: a customer walking in front
 * of a table still covers what is on it, and nothing hides under the table.
 */
export class TableTops {
    private readonly rows = new Map<number, Phaser.GameObjects.Graphics>();

    constructor(private readonly scene: Phaser.Scene) {}

    /** The graphics for the row cell `c` stands in, made the first time it is asked for. */
    at(c: number, w: number): Phaser.GameObjects.Graphics {
        const row = Math.floor(c / w);
        let g = this.rows.get(row);
        if (!g) {
            g = this.scene.add.graphics().setDepth(districtPropDepth((row + 1) * ROOM_CELL_PX) + 0.0003);
            this.rows.set(row, g);
        }
        return g;
    }

    clear(): void {
        for (const g of this.rows.values()) g.clear();
    }

    destroy(): void {
        for (const g of this.rows.values()) g.destroy();
        this.rows.clear();
    }
}

/** The middle of a table's round top, px above its cell's centre (the art's 19×20 table). */
export const TABLE_TOP_LIFT = CAFE_SURFACE_LIFT;
