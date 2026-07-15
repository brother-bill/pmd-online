import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';

describe('DungeonRunService', () => {
    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('is inactive (free-roam debug) until a run starts', () => {
        expect(service.isActive()).toBe(false);
        expect(service.dl()).toBe(1);
    });

    it('derives DL, floor levels, and boss level from the registry entry', () => {
        service.startRun(getDungeonByIndex(1)!); // Tiny Woods, DL 3
        expect(service.dl()).toBe(3);
        // Regen rebalance 2026-07-15: floors span DL..DL+4 (was DL−2..DL+2)
        expect(service.enemyLevelFor(1)).toBe(3);
        expect(service.enemyLevelFor(5)).toBe(7);
        expect(service.bossLevel()).toBe(8);
    });

    it('routes floor 5 stairs to the boss floor', () => {
        service.startRun(getDungeonByIndex(1)!);
        expect(service.stairsLeadToBoss(4)).toBe(false);
        expect(service.stairsLeadToBoss(5)).toBe(true);
        expect(service.onBossFloor()).toBe(false);
        service.enterBossFloor();
        expect(service.onBossFloor()).toBe(true);
    });

    it('builds a weighted loader-ready pool from the generated spawn table', () => {
        service.startRun(getDungeonByIndex(1)!);
        const pool = service.buildEnemyPool();
        expect(pool.length).toBeGreaterThanOrEqual(8);
        for (const entry of pool) {
            expect(entry.id).toMatch(/^\d{4}$/);
            expect(entry.id).not.toBe('0000');
            expect(entry.weight).toBeGreaterThan(0);
        }
    });

    it('resets on endRun', () => {
        service.startRun(getDungeonByIndex(1)!);
        service.enterBossFloor();
        service.endRun();
        expect(service.isActive()).toBe(false);
        expect(service.onBossFloor()).toBe(false);
    });
});
