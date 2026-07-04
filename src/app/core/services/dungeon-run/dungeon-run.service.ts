import { Injectable, computed, signal } from '@angular/core';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import {
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
} from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { WeightedPokemonConfig } from '../../../shared/config/pokemon.config';

/**
 * State of the active main-quest dungeon run (design doc 02).
 * The dungeon scene reads this to pick tileset, spawn pool, enemy levels,
 * and to route floor 5's stairs onto the boss floor. Null dungeon = the
 * legacy free-roam debug mode (endless floors, debug spawn pool).
 */
@Injectable({ providedIn: 'root' })
export class DungeonRunService {
    private readonly _dungeon = signal<DungeonDef | null>(null);
    private readonly _onBossFloor = signal(false);

    readonly dungeon = this._dungeon.asReadonly();
    readonly onBossFloor = this._onBossFloor.asReadonly();
    readonly isActive = computed(() => this._dungeon() !== null);

    startRun(def: DungeonDef): void {
        this._dungeon.set(def);
        this._onBossFloor.set(false);
    }

    endRun(): void {
        this._dungeon.set(null);
        this._onBossFloor.set(false);
    }

    /** Dungeon level (DL) for the active run. */
    dl(): number {
        const def = this._dungeon();
        return def ? dungeonLevel(def.index) : 1;
    }

    enemyLevelFor(floorNumber: number): number {
        return enemyLevelForFloor(this.dl(), floorNumber);
    }

    bossLevel(): number {
        return bossLevel(this.dl());
    }

    /** Whether stepping on this floor's stairs leads to the boss arena. */
    stairsLeadToBoss(currentFloor: number): boolean {
        const def = this._dungeon();
        return !!def && currentFloor >= def.floors;
    }

    enterBossFloor(): void {
        this._onBossFloor.set(true);
    }

    /**
     * Weighted spawn pool for the active dungeon, as loader-ready configs
     * (sprite id = padded dex number).
     */
    buildEnemyPool(): WeightedPokemonConfig[] {
        const def = this._dungeon();
        if (!def) return [];
        const table = DUNGEON_SPAWN_TABLES[def.id] ?? [];
        return table
            .map(entry => {
                const sprite = getPMDSpriteInfo(entry.species);
                return {
                    id: sprite.spriteId,
                    name: entry.species,
                    weight: entry.weight,
                };
            })
            .filter(cfg => cfg.id !== '0000');
    }
}
