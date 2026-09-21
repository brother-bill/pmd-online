import { describe, expect, it } from 'vitest';
import {
    RAID_FLOORS,
    RAID_SCHEDULE,
    pickRaidRecruit,
    raidBoonApplies,
    raidBoonLevel,
    raidBossLevel,
    raidClaimFlag,
    raidDungeonDef,
    raidEnemyLevel,
    raidForWeek,
    raidWeekKey,
} from './raid-config';
import { BALANCE } from './balance.config';
import { raidForWeekKey, parseRaidWeekKey } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

describe('raid schedule', () => {
    it('borrows only real dungeons that have spawn tables', () => {
        for (const week of RAID_SCHEDULE) {
            const source = DUNGEON_REGISTRY.find(d => d.id === week.sourceDungeonId);
            expect(source, `${week.boss} → ${week.sourceDungeonId}`).toBeDefined();
            expect(DUNGEON_SPAWN_TABLES[week.sourceDungeonId]?.length ?? 0).toBeGreaterThan(0);
        }
    });

    it('never runs the same boss two weeks in a row', () => {
        const start = new Date(Date.UTC(2026, 0, 1));
        let previous = '';
        for (let i = 0; i < 60; i++) {
            const when = new Date(start.getTime() + i * 7 * 86_400_000);
            const boss = raidForWeek(when).boss;
            expect(boss).not.toBe(previous);
            previous = boss;
        }
    });

    it('gives every client the same boss for the same week regardless of weekday', () => {
        // Mon-through-Sun of one ISO week must all resolve identically, or
        // two party members could be looking at different legendaries.
        const monday = new Date(Date.UTC(2026, 6, 27));
        const expected = raidForWeek(monday).boss;
        const key = raidWeekKey(monday);
        for (let day = 0; day < 7; day++) {
            const when = new Date(monday.getTime() + day * 86_400_000);
            expect(raidForWeek(when).boss).toBe(expected);
            expect(raidWeekKey(when)).toBe(key);
        }
        // ...and the next week is a different one.
        const nextWeek = new Date(monday.getTime() + 7 * 86_400_000);
        expect(raidWeekKey(nextWeek)).not.toBe(key);
    });

    it('formats week keys as ISO year-week', () => {
        expect(raidWeekKey(new Date(Date.UTC(2026, 6, 27)))).toMatch(/^\d{4}-W\d{2}$/);
        expect(raidClaimFlag('2026-W31')).toBe('raid.claimed.2026-W31');
    });

    it('resolves a week key back to the same boss the date resolves to', () => {
        // api-time answers by weekKey (admin preview, parked-run reconcile);
        // it must agree with the date path or the server and client would
        // disagree about the same week.
        for (let i = 0; i < 30; i++) {
            const when = new Date(Date.UTC(2026, 0, 1) + i * 7 * 86_400_000);
            const key = raidWeekKey(when);
            expect(raidForWeekKey(key)?.boss).toBe(raidForWeek(when).boss);
        }
    });

    it('rejects a malformed week key instead of guessing', () => {
        expect(parseRaidWeekKey('2026-W31')).toEqual({ year: 2026, week: 31 });
        expect(parseRaidWeekKey('nonsense')).toBeNull();
        expect(parseRaidWeekKey('2026-W99')).toBeNull();
        expect(raidForWeekKey('nonsense')).toBeNull();
    });
});

describe('raid id borrowing — the hazard the scene gates guard', () => {
    it('reuses a story dungeon id, so raid-ness can never be inferred from it', () => {
        // This is the trap. A raid def carries the SOURCE dungeon's id and
        // index so DUNGEON_SPAWN_TABLES and the tileset resolve — which means
        // every id-keyed system (progress.markCleared, story beats, mission
        // objectives, SOS jobs, the graypatch room) would happily treat a
        // raid as that dungeon. They must gate on DungeonRunService.isRaid()
        // instead. Two schedule entries are live Act 1 guardians, so this is
        // not hypothetical.
        const storyGuardianSources = ['western-cave', 'surrounded-sea'];
        const scheduled = RAID_SCHEDULE.map(w => w.sourceDungeonId);
        expect(scheduled.some(id => storyGuardianSources.includes(id))).toBe(true);

        for (const week of RAID_SCHEDULE) {
            const def = raidDungeonDef(week)!;
            expect(DUNGEON_REGISTRY.some(d => d.id === def.id)).toBe(true);
        }
    });
});

describe('raid run shape', () => {
    it('is a 20-floor expedition wearing the source dungeon', () => {
        const def = raidDungeonDef(RAID_SCHEDULE[0])!;
        const source = DUNGEON_REGISTRY.find(d => d.id === RAID_SCHEDULE[0].sourceDungeonId)!;
        expect(def.floors).toBe(RAID_FLOORS);
        expect(def.tileset).toBe(source.tileset);
        // The id stays the source's so spawn-table lookups keep resolving.
        expect(def.id).toBe(source.id);
        expect(def.boss.species).toBe(RAID_SCHEDULE[0].boss);
    });

    it('ramps floors under the boss', () => {
        expect(raidEnemyLevel(1)).toBeLessThan(raidEnemyLevel(RAID_FLOORS));
        for (let floor = 1; floor <= RAID_FLOORS; floor++) {
            expect(raidEnemyLevel(floor)).toBeLessThan(raidBossLevel());
        }
    });
});

describe("raidBoonLevel — the Summit's Boon (doc 18 §4)", () => {
    /** Restore a knob after a test, whatever it did. See the worker-state rule. */
    const knobs = BALANCE as unknown as { raidBoonFloorLevel: number; raidBoonCeilingLevel: number };

    it('raises anyone under the floor to exactly the floor', () => {
        for (let level = 1; level < BALANCE.raidBoonFloorLevel; level++) {
            expect(raidBoonLevel(level)).toBe(BALANCE.raidBoonFloorLevel);
            expect(raidBoonApplies(level)).toBe(true);
        }
    });

    it('never lowers anyone — at or above the floor it is the identity', () => {
        // The whole asymmetry of the mechanism. A level-80 leader fights at
        // 80; dragging veterans DOWN is a different mechanic (doc 18 §3).
        for (let level = BALANCE.raidBoonFloorLevel; level <= 100; level++) {
            expect(raidBoonLevel(level)).toBe(level);
            expect(raidBoonApplies(level)).toBe(false);
        }
    });

    it('is monotone non-decreasing, and never below the real level', () => {
        let previous = 0;
        for (let level = 1; level <= 100; level++) {
            const boon = raidBoonLevel(level);
            expect(boon).toBeGreaterThanOrEqual(level);
            expect(boon).toBeGreaterThanOrEqual(previous);
            previous = boon;
        }
    });

    it('is idempotent — boon(boon(L)) is boon(L)', () => {
        // The scene builds an entrant COPY and hands it on; a floor rebuild
        // or a resume must not compound the raise into 55 → 55 → 55+.
        for (let level = 1; level <= 100; level++) {
            expect(raidBoonLevel(raidBoonLevel(level))).toBe(raidBoonLevel(level));
        }
    });

    it('survives nonsense levels rather than producing one', () => {
        expect(raidBoonLevel(0)).toBe(BALANCE.raidBoonFloorLevel);
        expect(raidBoonLevel(-5)).toBe(BALANCE.raidBoonFloorLevel);
        expect(raidBoonLevel(100)).toBe(100);
    });

    it('ships with no ceiling, and honours one when set', () => {
        expect(BALANCE.raidBoonCeilingLevel).toBe(0);
        const ceiling = knobs.raidBoonCeilingLevel;
        try {
            knobs.raidBoonCeilingLevel = 60;
            expect(raidBoonLevel(20)).toBe(BALANCE.raidBoonFloorLevel);
            expect(raidBoonLevel(58)).toBe(58);
            expect(raidBoonLevel(80)).toBe(60); // capped from above
            // A ceiling BELOW the floor must not invert the two: the floor
            // is applied first, so the ceiling wins and nobody is raised
            // past it — but nobody is dropped under their real level either.
            knobs.raidBoonCeilingLevel = 30;
            expect(raidBoonLevel(20)).toBe(30);
            expect(raidBoonLevel(80)).toBe(30);
        } finally {
            knobs.raidBoonCeilingLevel = ceiling;
        }
    });

    it('is a pure function of the level — every client computes the same number', () => {
        // Doc 18 §4's determinism story: no RNG draw, no clock, no server,
        // so the host and every peer construct identical entities from the
        // same roster entry (and a raid consumes no extra seeded draws).
        const floors = [0, 1, 19, 20, 54, 55, 56, 79, 80, 100];
        const once = floors.map(raidBoonLevel);
        const twice = floors.map(raidBoonLevel);
        expect(twice).toEqual(once);
    });

    it('leaves the enemy side alone', () => {
        // The mechanism that was NOT chosen (doc 18 §3) moves these numbers.
        // If a refactor ever makes them depend on the party, the raid stops
        // being deterministic-by-construction for everyone on the floor.
        expect(raidEnemyLevel(1)).toBe(60);
        expect(raidEnemyLevel(RAID_FLOORS)).toBe(68);
        expect(raidBossLevel()).toBe(78);
    });
});

describe('pickRaidRecruit — who takes the legendary home', () => {
    const claimed = (id: string) => ({ id, claimed: true });
    const fresh = (id: string) => ({ id, claimed: false });

    it('always prefers a player who has not claimed this week', () => {
        // The social rule: veterans re-running the raid cannot take the prize
        // off the newcomer they came to carry. True for EVERY seed.
        for (let seed = 0; seed < 50; seed++) {
            const winner = pickRaidRecruit(
                [claimed('alice'), claimed('carol'), fresh('bob')],
                seed,
            );
            expect(winner).toBe('bob');
        }
    });

    it('offers nobody when the whole team already claimed', () => {
        // A repeat clear is help, not loot.
        expect(pickRaidRecruit([claimed('alice'), claimed('bob')], 7)).toBeNull();
        expect(pickRaidRecruit([], 7)).toBeNull();
    });

    it('is identical on every client whatever order peers were discovered', () => {
        // No server arbitrates this — each client computes it locally, so
        // peer-discovery order must not change the answer.
        const roster = [fresh('zoe'), fresh('alice'), fresh('mike')];
        for (let seed = 0; seed < 50; seed++) {
            const forward = pickRaidRecruit(roster, seed);
            const reversed = pickRaidRecruit([...roster].reverse(), seed);
            const shuffled = pickRaidRecruit([roster[1], roster[2], roster[0]], seed);
            expect(reversed).toBe(forward);
            expect(shuffled).toBe(forward);
        }
    });

    it('spreads the prize across a stable group instead of always the same id', () => {
        // Seeded, not alphabetical — otherwise 'alice' wins every raid for
        // the lifetime of the friend group.
        const roster = [fresh('alice'), fresh('bob'), fresh('carol')];
        const winners = new Set<string | null>();
        for (let seed = 0; seed < 30; seed++) winners.add(pickRaidRecruit(roster, seed));
        expect(winners.size).toBe(3);
    });

    it('handles a negative seed without indexing off the array', () => {
        expect(pickRaidRecruit([fresh('a'), fresh('b')], -1)).not.toBeNull();
    });

    it('gives a solo player their own prize', () => {
        expect(pickRaidRecruit([fresh('solo')], 3)).toBe('solo');
        expect(pickRaidRecruit([claimed('solo')], 3)).toBeNull();
    });
});
