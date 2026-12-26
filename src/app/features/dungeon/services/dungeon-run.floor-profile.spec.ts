import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { floorGenerationProfile } from '../lib/dungeon-generator/floor-generation-profile';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { BALANCE } from '../../../shared/config/balance.config';
import type { FloorPropertiesOverride } from '../../../shared/types/floor-properties-override';

/**
 * Which floor settings a run's floors are built from: the dungeon scene
 * hands the generator `run.dl()`, `run.floorProfileId()` and the floor's
 * number (`DungeonScene.buildDungeon`), so these are the whole input. A job, a
 * rescue and a party run start through `startRun` like an expedition does,
 * and the curve (owner, 2026-12-04) must not tell them apart.
 */
describe('a run\'s floor profile', () => {
    let run: DungeonRunService;
    const profile = (floorNumber = 1) => floorGenerationProfile(run.dl(), run.floorProfileId(), null, floorNumber);

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('is the same for an expedition, a job and a rescue in one dungeon (Surrounded Sea, DL 12)', () => {
        const sea = getDungeonById('surrounded-sea')!;

        run.startRun(sea);
        const expedition = profile();
        expect(expedition.dl).toBe(12);
        expect(expedition.floor.trap_density).toBe(3);
        // Explorers of Sky's own chances (owner, 2026-12-22): none on the first floors, then 5%.
        expect(expedition.floor.monster_house_chance).toBe(0);
        expect(profile(sea.floors).floor.monster_house_chance).toBe(5);
        expect(expedition.floor.kecleon_shop_chance).toBe(10);

        // A job: the board's mission plan rides on the same run start.
        run.startRun(sea);
        run.setMissionPlan({ dungeonId: sea.id, entries: [] });
        expect(profile()).toEqual(expedition);

        // A rescue: the fallen team's seed, the same dungeon (HubWorldScene).
        run.startRun(sea, 0x5eed);
        expect(profile()).toEqual(expedition);
    });

    it('keys the Pit by its mode, not the dungeon its floor borrows', () => {
        run.startPitRun(1);
        expect(run.floorProfileId()).toBe(PIT_ID);
        expect(run.floorProfileId()).not.toBe(run.dungeon()?.id);
        expect(profile().floor).toEqual(floorGenerationProfile(run.dl(), PIT_ID).floor);
    });

    it('lets a Pit row change the Pit and nothing else', () => {
        const overrides = BALANCE.floorPropertyOverrides as Record<string, FloorPropertiesOverride>;
        const before = overrides[PIT_ID];
        overrides[PIT_ID] = { trap_density: 7 };
        try {
            run.startPitRun(1);
            expect(profile().floor.trap_density).toBe(7);
            // The dungeon that Pit floor wears, entered as itself, keeps the curve.
            const skin = run.dungeon()!;
            run.endRun();
            run.startRun(skin);
            expect(profile().floor.trap_density).toBe(floorGenerationProfile(run.dl()).floor.trap_density);
        } finally {
            overrides[PIT_ID] = before;
        }
    });

    it('has no override row for the tutorial, whose floor brings its own', () => {
        run.startTutorialRun(1);
        expect(run.floorProfileId()).toBeUndefined();
    });
});
