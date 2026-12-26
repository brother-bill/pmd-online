import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { levelForXp, xpForLevel, xpYield } from '../../../shared/lib/xp-engine/xp-engine';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAVE_STARTING_GRANT } from '@singularity/pmd-contracts';
import { TUTORIAL_BEATS } from '../../../core/services/sync/save-progress';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { runDisplayName } from './run-display-name';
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
            expect(getPMDSpecies(enemy.species)).not.toBeNull();
            xp += xpYield(enemy.species, BALANCE.tutorialExperienceLevel, xp, BALANCE.eosExpLadderScale);
        }
        expect(levelForXp(xp)).toBeGreaterThanOrEqual(BALANCE.starterLevel + 1);
    });

    it('is never counted as real progress by the cloud save (save-progress.ts)', () => {
        // A fresh save that played or skipped the tutorial must still read as
        // fresh, or a new guest game could again win over a mature cloud save.
        // The rule is the contract's (`hasRealSaveProgress`): the tutorial's
        // beats are its exempt ones, its thanks is the starting grant's Poké
        // (its floor drops none), and its floor never records a clear (the
        // tutorial settles through `tutorialSettlement`, not `recordClear`).
        expect(TUTORIAL_BEATS).toEqual(new Set(['spine.act1.awakening', 'spine.act1.tutorial']));
        expect(TUTORIAL_REWARD.money).toBeLessThanOrEqual(SAVE_STARTING_GRANT.money);
    });
});
