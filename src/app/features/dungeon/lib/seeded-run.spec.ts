import { SEEDED_GENERATOR_PINS, SEEDED_WEEKLY_SCHEDULE, seededRunFor, seededWeekFor } from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { writePitMovePick } from './progression/pit-move-picks';
import { pitCopyOf } from './progression/run-copy';
import {
    SEEDED_DAILY_KIT,
    SEEDED_REFUSAL_KEYS,
    isSeededWeek,
    SEEDED_SERVER_GENERATOR_KEY,
    seededCopyOf,
    seededFirstDateOn,
    seededGeneratorFit,
    seededKit,
    seededPresetEntry,
    seededPresetId,
    seededRampFloor,
    seededRunRefusal,
    seededSegmentDef,
    seededServerGeneratorLine,
} from './seeded-run';
import { createRosterStats } from './turn-system/entity-stats-factory';

/** What a seeded run adds to the day's definition (`seeded-run.ts`, doc 87 §4.1, §4.3). */
describe('seeded-run', () => {
    const day = seededRunFor('2026-12-20')!;
    const week = seededWeekFor('2026-W51')!;

    it('stretches a 50-floor daily over the 99-floor ramp, and leaves the weekly\'s floors as they are (#6962)', () => {
        expect(day.floors).toBe(50);
        expect(week.floors).toBe(99);
        // First to first, last to last.
        expect(seededRampFloor(day, 1)).toBe(1);
        expect(seededRampFloor(day, 50)).toBe(99);
        expect(seededRampFloor(week, 1)).toBe(1);
        expect(seededRampFloor(week, 99)).toBe(99);
        // Every weekly floor is itself; every daily floor two of the
        // weekly's apart, rising, inside the run.
        for (let floor = 1; floor <= 99; floor++) expect(seededRampFloor(week, floor)).toBe(floor);
        for (let floor = 2; floor <= 50; floor++) {
            expect(seededRampFloor(day, floor) - seededRampFloor(day, floor - 1)).toBe(2);
        }
        // Outside the run, clamped to it.
        expect(seededRampFloor(day, 0)).toBe(1);
        expect(seededRampFloor(day, 120)).toBe(99);
        expect(seededRampFloor({ floors: 1 }, 7)).toBe(1);
    });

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
        expect(seededRunRefusal(week, week.generatorVersion - 1)?.key).toBe(SEEDED_REFUSAL_KEYS.weeklyGenerator);
        const missing = { ...day, segments: [{ ...day.segments[0], dungeonId: 'no-such-dungeon' }, ...day.segments.slice(1)] };
        expect(seededRunRefusal(missing, day.generatorVersion)).toEqual({
            key: SEEDED_REFUSAL_KEYS.unknownDungeon,
            params: { dungeon: 'no-such-dungeon' },
        });
    });

    describe('the generator pin has a direction (#7345)', () => {
        // A pin table of the spec's own, so nothing here moves with today's
        // rows: the day's generator, and the next one from Wednesday
        // 2027-01-06 (its first Monday is 2027-01-11).
        const run = day.generatorVersion;
        const PINS = [
            { fromDay: '2026-12-01', version: run },
            { fromDay: '2027-01-06', version: run + 1 },
        ];

        it('tells an older build to reload, and the same build nothing', () => {
            expect(seededGeneratorFit(day, run, PINS)).toEqual({ kind: 'plays' });
            expect(seededGeneratorFit(day, run - 1, PINS)).toEqual({ kind: 'older', build: run - 1, run });
            expect(seededRunRefusal(week, week.generatorVersion - 1, PINS)).toEqual({
                key: SEEDED_REFUSAL_KEYS.weeklyGenerator,
                params: { build: week.generatorVersion - 1, run: week.generatorVersion },
            });
        });

        it('tells a newer build the day its floors start, and never to reload', () => {
            expect(seededGeneratorFit(day, run + 1, PINS)).toEqual({ kind: 'newer', build: run + 1, run, from: '2027-01-06' });
            expect(seededRunRefusal(day, run + 1, PINS)).toEqual({
                key: SEEDED_REFUSAL_KEYS.dailyGeneratorNewer,
                params: { build: run + 1, run, date: '2027-01-06' },
            });
            // The weekly's first week on it is the one whose Monday is on or after that day.
            const weekRun = { ...week, generatorVersion: run };
            expect(seededRunRefusal(weekRun, run + 1, PINS)).toEqual({
                key: SEEDED_REFUSAL_KEYS.weeklyGeneratorNewer,
                params: { build: run + 1, run, date: '2027-01-11' },
            });
        });

        it('names the first Monday on or after the row\'s day for the weekly', () => {
            expect(seededFirstDateOn('weekly', run + 1, PINS)).toBe('2027-01-11');
            // A row that starts on a Monday names that Monday; one on a Sunday, the next day.
            expect(seededFirstDateOn('weekly', 7, [{ fromDay: '2027-01-11', version: 7 }])).toBe('2027-01-11');
            expect(seededFirstDateOn('weekly', 7, [{ fromDay: '2027-01-10', version: 7 }])).toBe('2027-01-11');
            expect(seededFirstDateOn('daily', 7, [{ fromDay: '2027-01-10', version: 7 }])).toBe('2027-01-10');
        });

        it('names no day when no row has the build\'s generator, or a later row takes its Monday', () => {
            expect(seededGeneratorFit(day, run + 5, PINS)).toEqual({ kind: 'newer', build: run + 5, run, from: null });
            expect(seededRunRefusal(day, run + 5, PINS)).toEqual({
                key: SEEDED_REFUSAL_KEYS.generatorNewerUndated,
                params: { build: run + 5, run },
            });
            const crowded = [...PINS, { fromDay: '2027-01-08', version: run + 2 }];
            expect(seededFirstDateOn('daily', run + 1, crowded)).toBe('2027-01-06');
            expect(seededFirstDateOn('weekly', run + 1, crowded)).toBeNull();
        });

        it('tells the build on the newest row, on a day still pinned to the row before, that row\'s day', () => {
            // The shape of #7345 over the real table, whatever its rows are.
            const newest = SEEDED_GENERATOR_PINS.at(-1)!;
            const before = SEEDED_GENERATOR_PINS.at(-2)!;
            const pinned = seededRunFor(before.fromDay)!;
            expect(pinned.generatorVersion).toBe(before.version);
            expect(seededRunRefusal(pinned, newest.version)).toEqual({
                key: SEEDED_REFUSAL_KEYS.dailyGeneratorNewer,
                params: { build: newest.version, run: before.version, date: newest.fromDay },
            });
        });

        it('words the server\'s generator refusal by the same rule', () => {
            expect(seededServerGeneratorLine(day, run + 1, PINS)).toEqual({
                key: SEEDED_REFUSAL_KEYS.dailyGeneratorNewer,
                params: { build: run + 1, run, date: '2027-01-06' },
            });
            // Behind the run, level with it (the server disagrees with this
            // device's table), or no run for the key: reload for the update.
            expect(seededServerGeneratorLine(day, run - 1, PINS)).toEqual({ key: SEEDED_SERVER_GENERATOR_KEY });
            expect(seededServerGeneratorLine(day, run, PINS)).toEqual({ key: SEEDED_SERVER_GENERATOR_KEY });
            expect(seededServerGeneratorLine(null, run, PINS)).toEqual({ key: SEEDED_SERVER_GENERATOR_KEY });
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

    describe('permanent stat boosts (owner 2026-12-29)', () => {
        const moveset = async (): Promise<string[]> => ['Thunder Shock'];
        const plain: PmdRosterEntry = {
            id: 'roster-1',
            species: 'Pikachu',
            dexNo: 25,
            level: 42,
            xp: 9000,
            iq: 400,
            moves: ['Thunderbolt'],
            partySlot: 0,
            isBossRecruit: false,
            recruitedAt: '2026-01-01T00:00:00.000Z',
        };
        const boosts = { atk: 40, def: 3, spAtk: 999, spDef: 1, speed: 5, maxHp: 60 };
        const boosted: PmdRosterEntry = { ...plain, id: 'roster-2', statBoosts: { ...boosts } };
        const parked = { rosterId: 'roster-2', species: 'Pikachu', dexNo: 25, level: 12, xp: 30, moves: ['Thunder Shock'] };

        it('stay home: two copies of one species at one IQ have equal stats', async () => {
            const stats = createRosterStats(await seededCopyOf(boosted, moveset));
            expect(stats).toEqual(createRosterStats(await seededCopyOf(plain, moveset)));
            expect(stats.iq).toBe(400);
        });

        it('stay home on a resumed attempt too', async () => {
            const copy = await seededCopyOf(boosted, moveset, parked);
            expect(copy.level).toBe(12);
            expect(createRosterStats(copy)).toEqual(
                createRosterStats(await seededCopyOf(plain, moveset, { ...parked, rosterId: 'roster-1' })),
            );
        });

        it('are untouched on the saved Pokémon', async () => {
            await seededCopyOf(boosted, moveset);
            await seededCopyOf(boosted, moveset, parked);
            expect(boosted.statBoosts).toEqual(boosts);
        });

        it('still count in the Pit', async () => {
            const pit = createRosterStats(await pitCopyOf(boosted, undefined, moveset));
            const bare = createRosterStats(await pitCopyOf(plain, undefined, moveset));
            expect(pit.maxHp - bare.maxHp).toBe(boosts.maxHp);
            expect(pit.speed - bare.speed).toBe(boosts.speed);
        });
    });

    it('ignores the moves picked for the Pit: everyone starts on the level learnset', async () => {
        const entry: PmdRosterEntry = {
            id: 'roster-1',
            species: 'Pikachu',
            dexNo: 25,
            level: 42,
            xp: 9000,
            moves: ['Thunderbolt'],
            partySlot: 0,
            isBossRecruit: false,
            recruitedAt: '2026-01-01T00:00:00.000Z',
        };
        writePitMovePick(entry.id, ['Growl'], [entry.id]);
        const copy = await seededCopyOf(entry, async (_species, level) => [`move-at-${level}`]);
        expect(copy.moves).toEqual([`move-at-${BALANCE.seededRunEntryLevel}`]);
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
