import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { RUN_REST } from '../../../core/services/town-ledger/run-provisions';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PLAYED_BEATS } from '../../../core/services/story/played-beats';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_SEGMENT_FLOORS } from '../../../shared/config/pit-config';
import { RAID_FLOORS } from '@singularity/pmd-contracts';

/**
 * The tileset each floor of a run wears (#7034): a long dungeon's deeper
 * section from the floor it starts on, read at the dungeon's own floor the
 * way its spawn bands are, so a raid and a story descent reach it too. The
 * Pit re-skins by segment and keeps each segment dungeon's own tileset.
 */
describe('DungeonRunService.floorTileset (#7034)', () => {
    let run: DungeonRunService;
    const forest = getDungeonById('purity-forest')!;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: RUN_REST, useValue: { takeRested: async () => false } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: PLAYED_BEATS, useValue: { hasBeat: () => Promise.resolve(false) } },
            ],
        });
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => TestBed.resetTestingModule());

    it('is null outside a run', () => {
        expect(run.floorTileset(1)).toBeNull();
    });

    it("walks a dungeon's sections floor by floor, the deepest through the boss floor", () => {
        run.startRun(forest, 7);
        expect(run.floorTileset(1)).toBe('PurityForest2');
        expect(run.floorTileset(4)).toBe('PurityForest4');
        expect(run.floorTileset(7)).toBe('PurityForest6');
        expect(run.floorTileset(10)).toBe('PurityForest7');
        expect(run.floorTileset(forest.floors + 1)).toBe('PurityForest7');
    });

    it('wears the own tileset all the way down a dungeon with no sections', () => {
        run.startRun(getDungeonById('tiny-woods')!, 7);
        expect(run.floorTileset(1)).toBe('TinyWoods');
        expect(run.floorTileset(4)).toBe('TinyWoods');
    });

    it("a raid reaches its source's sections across its own depth", () => {
        const raid = { sourceDungeonId: 'purity-forest', boss: 'Mew', dexNo: 151 };
        expect(run.startRaidRun({ weekKey: '2026-W51', raid } as never, 9)).toBe(true);
        expect(run.dungeon()!.floors).toBe(RAID_FLOORS);
        expect(run.floorTileset(1)).toBe('PurityForest2');
        expect(run.floorTileset(RAID_FLOORS)).toBe('PurityForest7');
        expect(run.floorTileset(RAID_FLOORS + 1)).toBe('PurityForest7');
    });

    it('a story descent reaches its dungeon\'s deeper section on its short run', async () => {
        const rockPath = getDungeonById('rock-path')!;
        run.startRun(rockPath, 7);
        await run.applyStoryDescent('act4.okidogi');
        expect(run.dungeon()!.floors).toBeLessThan(rockPath.floors);
        expect(run.floorTileset(1)).toBe('RockPathTDS');
        expect(run.floorTileset(run.dungeon()!.floors)).toBe('RockPathRB');
    });

    it("the Pit wears each segment dungeon's own tileset, never its sections", () => {
        const slot = DUNGEON_REGISTRY.findIndex(def => def.id === 'purity-forest');
        const start = slot * PIT_SEGMENT_FLOORS + 1;
        run.startPitRun(7);
        for (let floor = start; floor < start + PIT_SEGMENT_FLOORS; floor++) {
            run.pitAdvanceTo(floor);
            expect(run.floorTileset(floor), `Pit floor ${floor}`).toBe('PurityForest2');
        }
    });
});
