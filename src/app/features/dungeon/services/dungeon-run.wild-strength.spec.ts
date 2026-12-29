import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seededRunFor } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { STORY_DESCENTS } from '../../story/config/story-descents.config';
import { parseRunStart } from '../../multiplayer/lib/parse';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { mainQuestStrength } from '../lib/main-quest-strength';
import { createEntityStats, createFoeStats } from '../lib/turn-system/entity-stats-factory';
import { DungeonRunService } from './dungeon-run.service';
import { DungeonSpawnTablesService } from './dungeon-spawn-tables.service';

/** Which runs keep to the main quest's line, and whose number a party plays (doc 01, "The main quest's line"). */

const SEA = getDungeonById('surrounded-sea')!;
const OWN = mainQuestStrength(SEA, DUNGEON_SPAWN_TABLES[SEA.id]);

const service = () => TestBed.runInInjectionContext(() => new DungeonRunService());
const strengthOn = async (run: DungeonRunService, floor: number) => run.foeStrengthOn(floor, await run.buildEnemyPool(floor));

describe("a run's word on the main quest's line", () => {
    let run: DungeonRunService;
    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('an expedition into a dungeon over the line has one number for every floor, and pays the same EXP', async () => {
        run.startRun(SEA, 7);
        for (let floor = 1; floor <= SEA.floors; floor++) expect(await strengthOn(run, floor)).toEqual({ stats: OWN, exp: 1 });
        const [now, then] = [createFoeStats('Gyarados', 12, { stats: OWN, exp: 1 }), createEntityStats('Gyarados', 12)];
        for (const stat of ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const) expect(now[stat], stat).toBeLessThan(then[stat]);
        expect(now.level).toBe(then.level);
    });

    it('a dungeon under the line is as it was', async () => {
        run.startRun(getDungeonById('mt-faraway')!, 7);
        expect(await strengthOn(run, 3)).toBeUndefined();
        expect(run.describeForParty(3)).not.toHaveProperty('wildStrength');
    });

    it('no other run has it: the Pit on that dungeon, a Daily Descent, a raid or a story descent', async () => {
        run.startPitRun(7);
        run.pitAdvanceTo(46);
        expect(run.dungeon()?.id).toBe(SEA.id);
        expect(await strengthOn(run, 46)).toBeUndefined();

        const daily = { ...seededRunFor('2026-12-28')! };
        expect(run.startSeededRun(daily)).toBeNull();
        for (let floor = 1; floor <= daily.floors; floor += 5) {
            run.seededAdvanceTo(floor);
            expect(await strengthOn(run, floor), `floor ${floor}`).toBeUndefined();
        }

        const raid = { sourceDungeonId: SEA.id, boss: 'Mew', dexNo: 151 };
        expect(run.startRaidRun({ weekKey: '2026-W52', raid } as never, 7)).toBe(true);
        expect(await strengthOn(run, 1)).toBeUndefined();

        for (const descent of STORY_DESCENTS) {
            run.startRun(getDungeonById(descent.dungeonId)!, 7);
            run.setWildStrength(0.5);
            await run.applyStoryDescent(descent.beat);
            expect(await strengthOn(run, 1), descent.dungeonId).toBeUndefined();
        }
    });

    it('a party plays the number of the player who set out, whatever a member\'s own game says', async () => {
        run.startRun(SEA, 7);
        await run.settleWildStrength(() => true);
        const told = parseRunStart(JSON.parse(JSON.stringify(run.describeForParty(3))))!;
        expect(told.wildStrength).toBe(OWN);

        const member = service();
        member.startRun(SEA, 7);
        member.setWildStrength(told.wildStrength!);
        expect(await strengthOn(member, 3)).toEqual(await strengthOn(run, 3));
        // A starter whose table differs, and one from before it (no word)
        for (const [word, expected] of [[0.8, { stats: 0.8, exp: 1 }], [1, undefined]] as const) {
            member.setWildStrength(word);
            expect(await strengthOn(member, 3)).toEqual(expected);
            expect(member.describeForParty(3)?.wildStrength, 'told on as it was heard').toBe(expected?.stats);
        }
    });

    it('with a member whose game does not read it, nobody\'s are toned down', async () => {
        run.startRun(SEA, 7);
        await run.settleWildStrength(() => false);
        expect(await strengthOn(run, 3)).toBeUndefined();
        expect(run.describeForParty(3)).not.toHaveProperty('wildStrength');
        // The next run asks again
        run.startRun(SEA, 8);
        expect(await strengthOn(run, 3)).toEqual({ stats: OWN, exp: 1 });
    });

    it('a table that did not load tones nobody down for the whole run, as the party was told', async () => {
        const tables = TestBed.inject(DungeonSpawnTablesService);
        const load = vi.spyOn(tables, 'load').mockRejectedValueOnce(new Error('no chunk'));
        run.startRun(SEA, 7);
        await run.settleWildStrength(() => true);
        expect(run.describeForParty(1)).not.toHaveProperty('wildStrength');
        load.mockRestore();
        expect(await strengthOn(run, 1)).toBeUndefined();
    });
});
