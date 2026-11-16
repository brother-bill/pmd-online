import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { levelForXp, xpForLevel, xpYield } from '../../../shared/lib/dungeon/progression/xp-engine';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { runDisplayName } from '../../../shared/config/run-display-name';
import {
    TUTORIAL_CAST_ID,
    TUTORIAL_CAST_OPTIONS,
    TUTORIAL_DUNGEON_ID,
    TUTORIAL_FLOOR,
    TUTORIAL_REWARD,
    tutorialCast,
    tutorialDungeonDef,
} from './tutorial.config';

describe('tutorial config', () => {
    it('wears Tiny Woods without sharing its progression identity', () => {
        const source = getDungeonById('tiny-woods')!;
        expect(tutorialDungeonDef()).toEqual({
            ...source,
            id: TUTORIAL_DUNGEON_ID,
            floors: 1,
            index: 0,
        });
        expect(DUNGEON_REGISTRY.some(def => def.id === TUTORIAL_DUNGEON_ID)).toBe(false);
        expect(runDisplayName(TUTORIAL_DUNGEON_ID, {
            sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151,
        })).toBe(source.displayName);
    });

    it('offers all seven square talkers as same-species parent and child', () => {
        expect(TUTORIAL_CAST_OPTIONS.map(cast => cast.id)).toEqual([
            'lotad', 'sentret', 'starly', 'pachirisu', 'buizel', 'smeargle', 'shroomish',
        ]);
        for (const cast of TUTORIAL_CAST_OPTIONS) {
            expect(cast.child).toEqual(cast.parent);
            for (const member of [cast.parent, cast.child]) {
                expect(getPMDSpecies(member.species)?.num).toBe(member.dexNo);
            }
        }
        expect(TUTORIAL_CAST_OPTIONS.some(cast => cast.id === TUTORIAL_CAST_ID)).toBe(true);
        expect(tutorialCast().id).toBe(TUTORIAL_CAST_ID);
    });

    it('uses registered floor items and material rewards', () => {
        for (const id of TUTORIAL_FLOOR.items) expect(ITEM_REGISTRY[id]).toBeDefined();
        for (const material of TUTORIAL_REWARD.materials) {
            expect(ITEM_REGISTRY[material.itemId]?.category).toBe('material');
            expect(material.qty).toBeGreaterThan(0);
        }
        expect(TUTORIAL_REWARD.money).toBe(300);
        expect(TUTORIAL_REWARD.rp).toBe(20);
        expect(TUTORIAL_REWARD.materials.map(material => material.qty)).toEqual([6, 4, 8]);
    });

    it('earns at least one starter level from the two authored Tiny Woods enemies', () => {
        let xp = xpForLevel(BALANCE.starterLevel);
        expect(TUTORIAL_FLOOR.enemies).toHaveLength(2);
        for (const enemy of TUTORIAL_FLOOR.enemies) {
            expect(DUNGEON_SPAWN_TABLES['tiny-woods'].some(row => row.species === enemy.species))
                .toBe(true);
            expect(enemy.level).toBe(BALANCE.starterLevel);
            const species = getPMDSpecies(enemy.species)!;
            const bst = Object.values(species.baseStats).reduce((sum, stat) => sum + stat, 0);
            xp += xpYield(bst, BALANCE.tutorialExperienceLevel, levelForXp(xp));
        }
        expect(levelForXp(xp)).toBeGreaterThanOrEqual(BALANCE.starterLevel + 1);
    });
});
