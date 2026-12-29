import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PLAY_SPECIAL_RUNS, acquisitionDungeon, seededRunFor, seededWeekFor } from '@singularity/pmd-contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { DOJO_BOUTS } from '../../../shared/config/dojo/dojo.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { STORY_RUNS } from '../../story/config/story-runs.config';
import { DungeonRunService } from '../services/dungeon-run.service';
import { averageLevel, playRunOf } from './play-run';

/** Every run is named the way the server knows it: any other name it stores as `other`. */
describe('playRunOf', () => {
    let run: DungeonRunService;
    beforeEach(() => {
        run = TestBed.inject(DungeonRunService);
    });

    it('is null outside a run and in a spar', () => {
        expect(playRunOf(run, false)).toBeNull();
        expect(playRunOf({ dungeon: signal(getDungeonById('tiny-woods')!), capRunKind: () => 'dojo', dojoBout: () => null, seededRun: () => null }, false)).toBeNull();
    });

    it('an expedition, and a rescue, by the dungeon', () => {
        run.startRun(getDungeonById('tiny-woods')!, 1);
        expect(playRunOf(run, false)).toEqual({ mode: 'expedition', dungeon: 'tiny-woods' });
        expect(playRunOf(run, true)).toEqual({ mode: 'rescue', dungeon: 'tiny-woods' });
        expect(acquisitionDungeon('tiny-woods')).toBeDefined();
    });

    it('the Pit and a raid by their own id, not the dungeon they wear', () => {
        run.startPitRun(1);
        expect(playRunOf(run, false)).toEqual({ mode: 'pit', dungeon: Object.keys(PLAY_SPECIAL_RUNS.pit)[0] });
        run.startRaidRun({ weekKey: '2026-W38', raid: { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 } } as never, 9);
        expect(playRunOf(run, false)).toEqual({ mode: 'raid', dungeon: Object.keys(PLAY_SPECIAL_RUNS.raid)[0] });
    });

    it('the daily, the weekly and the tutorial', () => {
        const day = seededRunFor('2027-01-04')!;
        expect(run.startSeededRun(day, day.generatorVersion)).toBeNull();
        expect(playRunOf(run, false)).toEqual({ mode: 'daily', dungeon: Object.keys(PLAY_SPECIAL_RUNS.daily)[0] });
        const week = seededWeekFor('2027-W01')!;
        expect(run.startSeededRun(week, week.generatorVersion)).toBeNull();
        expect(playRunOf(run, false)).toEqual({ mode: 'weekly', dungeon: Object.keys(PLAY_SPECIAL_RUNS.weekly)[0] });
        run.startTutorialRun(1);
        expect(playRunOf(run, false)).toEqual({ mode: 'tutorial', dungeon: Object.keys(PLAY_SPECIAL_RUNS.tutorial)[0] });
    });

    it('every story run and dojo bout is one the server lists', () => {
        const story = Object.values(STORY_RUNS).map(({ def }) => {
            run.startStoryRun(def.id, 1);
            return playRunOf(run, false);
        });
        expect(story).toEqual(Object.keys(PLAY_SPECIAL_RUNS.story).map(dungeon => ({ mode: 'story', dungeon })));
        const bouts = DOJO_BOUTS.map(({ id }) => {
            run.startDojoBout(id, 1);
            return playRunOf(run, false);
        });
        expect(bouts).toEqual(Object.keys(PLAY_SPECIAL_RUNS.dojo).map(dungeon => ({ mode: 'dojo', dungeon })));
    });

    it('averages the team\'s levels', () => {
        expect(averageLevel([9, 10, 10])).toBe(10);
        expect(averageLevel([5])).toBe(5);
        expect(averageLevel([])).toBe(1);
    });
});
