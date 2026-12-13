import { SEEDED_WEEKLY_SCHEDULE, seededRunFor, seededWeekFor } from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    SEEDED_DAILY_KIT,
    SEEDED_REFUSAL_KEYS,
    isSeededWeek,
    seededCopyOf,
    seededKit,
    seededPresetEntry,
    seededPresetId,
    seededRunRefusal,
    seededSegmentDef,
} from './seeded-run';

/** What a seeded run adds to the day's definition (`seeded-run.ts`, doc 87 §4.1, §4.3). */
describe('seeded-run', () => {
    const day = seededRunFor('2026-12-20')!;
    const week = seededWeekFor('2026-W51')!;

    it('stocks only items this build knows, the daily\'s kit and every week\'s bag', () => {
        const kits = [SEEDED_DAILY_KIT, ...SEEDED_WEEKLY_SCHEDULE.map(preset => preset.bag)];
        for (const kit of kits) {
            for (const item of kit) {
                expect(getItemDef(item.itemId), item.itemId).toBeDefined();
                expect(item.qty).toBeGreaterThan(0);
            }
        }
        for (const preset of SEEDED_WEEKLY_SCHEDULE) {
            for (const member of preset.team) {
                if (member.heldItem) expect(getItemDef(member.heldItem), `${preset.id} ${member.species}`).toBeDefined();
            }
        }
    });

    it('takes the week\'s bag for a weekly and the fixed kit for a daily', () => {
        expect(isSeededWeek(week)).toBe(true);
        expect(isSeededWeek(day)).toBe(false);
        expect(seededKit(week)).toBe(week.preset.bag);
        expect(seededKit(day)).toBe(SEEDED_DAILY_KIT);
    });

    it('skins each floor with its segment\'s registry dungeon', () => {
        for (const segment of day.segments) {
            expect(seededSegmentDef(day, segment.fromFloor)?.id).toBe(segment.dungeonId);
            expect(seededSegmentDef(day, segment.toFloor)?.id).toBe(segment.dungeonId);
            expect(getDungeonById(segment.dungeonId), segment.dungeonId).toBeDefined();
        }
        // A stray read past either end is the nearest segment's, never empty.
        expect(seededSegmentDef(day, 0)?.id).toBe(day.segments[0].dungeonId);
        expect(seededSegmentDef(day, 500)?.id).toBe(day.segments[day.segments.length - 1].dungeonId);
    });

    it('refuses another generator and a dungeon this registry lacks', () => {
        expect(seededRunRefusal(day, day.generatorVersion)).toBeNull();
        expect(seededRunRefusal(day, day.generatorVersion - 1)).toEqual({
            key: SEEDED_REFUSAL_KEYS.dailyGenerator,
            params: { build: day.generatorVersion - 1, run: day.generatorVersion },
        });
        expect(seededRunRefusal(week, week.generatorVersion + 1)?.key).toBe(SEEDED_REFUSAL_KEYS.weeklyGenerator);
        const missing = { ...day, segments: [{ ...day.segments[0], dungeonId: 'no-such-dungeon' }, ...day.segments.slice(1)] };
        expect(seededRunRefusal(missing, day.generatorVersion)).toEqual({
            key: SEEDED_REFUSAL_KEYS.unknownDungeon,
            params: { dungeon: 'no-such-dungeon' },
        });
    });

    it('copies an own member at the synced level, its item left in town', async () => {
        const entry: PmdRosterEntry = {
            id: 'roster-1',
            species: 'Pikachu',
            dexNo: 25,
            level: 42,
            xp: 9000,
            moves: ['Thunderbolt'],
            heldItem: 'power_band',
            heldItemSticky: true,
            partySlot: 0,
            isBossRecruit: false,
            recruitedAt: '2026-01-01T00:00:00.000Z',
        };
        const copy = await seededCopyOf(entry, async (_species, level) => [`move-at-${level}`]);

        expect(copy).not.toBe(entry);
        expect(copy.id).toBe(entry.id);
        expect(copy.level).toBe(BALANCE.seededRunEntryLevel);
        expect(copy.xp).toBe(0);
        expect(copy.moves).toEqual([`move-at-${BALANCE.seededRunEntryLevel}`]);
        expect(copy.heldItem).toBeNull();
        expect(copy.heldItemSticky).toBe(false);
        // The real entry is not touched.
        expect(entry.level).toBe(42);
    });

    it('makes a weekly preset member an entry no roster row owns', () => {
        const [leader, partner] = week.preset.team;
        const entry = seededPresetEntry(leader, 0);
        expect(entry).toMatchObject({
            id: seededPresetId(0),
            species: leader.species,
            dexNo: leader.dexNo,
            level: leader.level,
            moves: [...leader.moves],
            heldItem: leader.heldItem,
            partySlot: 0,
        });
        expect(seededPresetEntry(partner, 1).partySlot).toBe(1);
        expect(seededPresetEntry(partner, 1).id).not.toBe(entry.id);
    });
});
