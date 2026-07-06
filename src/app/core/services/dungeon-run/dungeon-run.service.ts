import { Injectable, computed, signal } from '@angular/core';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import {
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
} from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { floorSeedFrom } from '../../../shared/lib/dungeon/rng';
import type { WeightedPokemonConfig } from '../../../shared/config/pokemon.config';

/**
 * State of the active main-quest dungeon run (design doc 02).
 * The dungeon scene reads this to pick tileset, spawn pool, enemy levels,
 * and to route floor 5's stairs onto the boss floor. Null dungeon = the
 * legacy free-roam debug mode (endless floors, debug spawn pool).
 */
/** Quicksave payload handed to the scene on a resumed run (doc 05 §4). */
export interface RunResume {
    floor: number;
    belly: number;
    inventory: { itemKey: string; count: number }[];
    /** Party vitals at the quicksave (doc 09 §1 runState). */
    party?: { rosterId: string; hp: number; maxHp: number; pp: number[] }[];
    turnCount?: number;
}

@Injectable({ providedIn: 'root' })
export class DungeonRunService {
    private readonly _dungeon = signal<DungeonDef | null>(null);
    private readonly _onBossFloor = signal(false);
    /** Per-run seed: floors derive from it (shared-seed MP + rescues, doc 10). */
    private readonly _runSeed = signal<number>(0);
    private _resume: RunResume | null = null;

    readonly dungeon = this._dungeon.asReadonly();
    readonly onBossFloor = this._onBossFloor.asReadonly();
    readonly isActive = computed(() => this._dungeon() !== null);

    startRun(def: DungeonDef, runSeed?: number): void {
        this._dungeon.set(def);
        this._onBossFloor.set(false);
        this._runSeed.set(runSeed ?? ((Math.random() * 0x7fffffff) | 0));
    }

    runSeed(): number {
        return this._runSeed();
    }

    /** Deterministic seed for a floor of the active run. */
    floorSeed(floor: number): number {
        return floorSeedFrom(this._runSeed(), floor);
    }

    endRun(): void {
        this._dungeon.set(null);
        this._onBossFloor.set(false);
        this._resume = null;
    }

    /** Arm a quicksave resume before changing to the dungeon scene. */
    setResume(resume: RunResume): void {
        this._resume = resume;
    }

    /** The floor the initial build should seed (1 unless a resume is armed). */
    peekResumeFloor(): number {
        return this._resume?.floor ?? 1;
    }

    /** One-shot: the scene consumes the resume payload on first floor entry. */
    consumeResume(): RunResume | null {
        const resume = this._resume;
        this._resume = null;
        return resume;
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
