import type { RaidWeek } from '@singularity/pmd-contracts';
import { runDisplayName } from './run-display-name';
import { DUNGEON_REGISTRY } from '../../features/dungeon/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../features/dungeon/config/pit-config';
import { RAID_ID } from '../../features/dungeon/config/raid-config';

const WEEK: RaidWeek = {
    boss: 'Rayquaza',
    dexNo: 384,
    sourceDungeonId: DUNGEON_REGISTRY[0].id,
};

describe('runDisplayName', () => {
    it("names a raid park/SOS after the week's boss, not the raw run id", () => {
        const name = runDisplayName(RAID_ID, WEEK);
        expect(name).toBe('Rayquaza Raid');
        expect(name).not.toContain(RAID_ID);
    });

    it('names the pit with its display name', () => {
        expect(runDisplayName(PIT_ID, WEEK)).toBe(PIT_NAME);
    });

    it('resolves registry dungeons to their display names', () => {
        const def = DUNGEON_REGISTRY[0];
        expect(runDisplayName(def.id, WEEK)).toBe(def.displayName);
    });

    it('falls back to the raw id for unknown dungeons', () => {
        expect(runDisplayName('mystery-cave', WEEK)).toBe('mystery-cave');
    });
});
