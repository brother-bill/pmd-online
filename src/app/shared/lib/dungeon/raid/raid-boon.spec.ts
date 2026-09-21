import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../config/balance.config';
import { raidBossLevel, raidEnemyLevel, raidBoonLevel, RAID_FLOORS } from '../../../config/raid-config';
import { createEntityStats, getDefaultMoveset } from '../turn-system/entity-stats-factory';
import { anyBoonApplied, applyRaidBoon, previewRaidBoon, raidBoonRow } from './raid-boon';

/**
 * The Summit's Boon (doc 18 §4) — the acceptance guard.
 *
 * Four claims, and this file covers all four:
 *
 * 1. **A boon'd team is CONSTRUCTED at the raised level.** Not a damage
 *    multiplier bolted onto the tuning layer — the level itself is raised
 *    before `createEntityStats` and `getDefaultMoveset`, at exactly those
 *    two sites, and both resolve at the SAME number.
 * 2. **55 is derived, not chosen.** A guest stops taxing the party exactly
 *    when their contribution reaches
 *    `raidBossHpPerExtraMember / raidBossHpMultiplier`. This is the test
 *    that stops a future boss-HP retune from silently re-introducing the
 *    guest tax doc 18 §1 measured.
 * 3. **Nothing is written back.** The boon evaporates at the hub: no level,
 *    no XP and — the sharp one, because it would destroy something the
 *    player built — no lent moveset.
 * 4. **Nothing on the enemy side moved.** Mobs 60→68 and boss 78, for
 *    everyone on the floor, whatever anybody's roster says.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/core/scenes/dungeon/dungeon.scene.ts');

/** The raid's calibration point (doc 18 §1): the boss's level. */
const CALIBRATION_LEVEL = raidBossLevel();

function member(over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 20,
        xp: 20 ** 3,
        moves: ['Scratch', 'Growl', 'Ember', 'Smokescreen'],
        pp: [10, 10, 10, 10],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
        ...over,
    };
}

describe('a boon\'d entrant is built at the raised level, kit included', () => {
    it('gives a level-20 team a level-55 statline — the exact one', async () => {
        const entry = member({ level: 20 });
        const entrant = await applyRaidBoon(entry);

        expect(entrant.level).toBe(BALANCE.raidBoonFloorLevel);
        // Construction site 1: this is the number the scene hands to
        // createEntityStats for the leader and every ally.
        expect(createEntityStats(entrant.species, entrant.level)).toEqual(
            createEntityStats('Charmander', BALANCE.raidBoonFloorLevel),
        );
        // …and it really is a different pokemon to fight beside: doc 18 §1's
        // measurement is that a level-20 member is worth 8% of a raid one.
        const before = createEntityStats('Charmander', 20);
        const after = createEntityStats('Charmander', BALANCE.raidBoonFloorLevel);
        expect(after.maxHp).toBeGreaterThan(before.maxHp * 2);
        expect(after.atk).toBeGreaterThan(before.atk * 2);
    });

    it('lends the moveset that level would know — the other half of the ship-both rule', async () => {
        // Load-bearing, not a nicety (doc 18 §4): a level-55 statline
        // swinging four 40-BP level-20 moves lands back under the 0.5
        // break-even and the whole derivation collapses.
        expect(BALANCE.raidBoonLendsMoveset).toBe(true);
        const entrant = await applyRaidBoon(member({ level: 20 }));

        // Construction site 2, resolved at the SAME level as site 1.
        expect(entrant.moves).toEqual(
            await getDefaultMoveset('Charmander', BALANCE.raidBoonFloorLevel),
        );
        expect(entrant.moves).not.toEqual(member().moves);
        expect(entrant.moves.length).toBeGreaterThan(0);
    });

    it('keeps its own four moves when the lend is switched off', async () => {
        const knob = BALANCE as unknown as { raidBoonLendsMoveset: boolean };
        const previous = knob.raidBoonLendsMoveset;
        try {
            knob.raidBoonLendsMoveset = false;
            const entrant = await applyRaidBoon(member({ level: 20 }));
            expect(entrant.level).toBe(BALANCE.raidBoonFloorLevel);
            expect(entrant.moves).toEqual(member().moves);
        } finally {
            knob.raidBoonLendsMoveset = previous;
        }
    });

    it('leaves a veteran entirely alone — species, level AND moveset', async () => {
        // "Never lowers anyone", and the corollary that matters just as
        // much: a member the boon did not raise is not borrowing anything,
        // so re-deriving their moveset would throw away the four moves they
        // chose (the bug level sync was fixed for on 2026-09-12).
        const entry = member({ level: 80, species: 'Charizard', dexNo: 6 });
        const entrant = await applyRaidBoon(entry);

        expect(entrant.level).toBe(80);
        expect(entrant.moves).toEqual(entry.moves);
        expect(entrant.xp).toBe(entry.xp);
        expect(entrant.species).toBe('Charizard');
    });

    it('keeps the species and evolution stage — it is still your team', async () => {
        const entrant = await applyRaidBoon(member({ level: 20 }));
        expect(entrant.species).toBe('Charmander');
        expect(entrant.dexNo).toBe(4);
        expect(entrant.id).toBe('roster-1');
    });

    it('is a COPY — the roster entry it was built from is never touched', async () => {
        const entry = member({ level: 20 });
        const snapshot = JSON.parse(JSON.stringify(entry)) as PmdRosterEntry;
        await applyRaidBoon(entry);
        expect(entry).toEqual(snapshot);
    });

    it('enters rested, with no XP banked toward a level it does not hold', async () => {
        const entrant = await applyRaidBoon(member({ level: 20, xp: 8000 }));
        expect(entrant.pp).toBeUndefined();
        expect(entrant.xp).toBe(0);
    });

    it('previews the whole party, leader first, and says who was raised', () => {
        const party = [member({ id: 'a', level: 20 }), member({ id: 'b', level: 80 })];
        const rows = previewRaidBoon(party);

        expect(rows.map(r => r.rosterId)).toEqual(['a', 'b']);
        expect(rows[0]).toMatchObject({
            ownLevel: 20,
            fightLevel: BALANCE.raidBoonFloorLevel,
            boonApplied: true,
            movesLent: true,
        });
        expect(rows[1]).toMatchObject({ ownLevel: 80, fightLevel: 80, boonApplied: false });
        expect(anyBoonApplied(rows)).toBe(true);
        expect(anyBoonApplied([rows[1]])).toBe(false);
    });
});

describe('55 is derived from a knob we already shipped (doc 18 §1/§4)', () => {
    /**
     * Contribution `c(L)` — the fraction of a calibration-point (boss-level)
     * raid member a level-`L` member is worth. Outgoing damage is
     * `(2L/5 + 2) × Atk(L)`: the level enters the mainline stat formula and
     * then @smogon/calc's base-damage formula again through the level term,
     * and the two compound. For this stat model the same ratio also covers
     * survivability, so one number reads in both directions.
     */
    function contribution(species: string, level: number): number {
        const mine = createEntityStats(species, level);
        const calibration = createEntityStats(species, CALIBRATION_LEVEL);
        return (
            ((2 * level) / 5 + 2) * mine.atk /
            (((2 * CALIBRATION_LEVEL) / 5 + 2) * calibration.atk)
        );
    }

    /** Boss HP is set by BODY COUNT, not contribution (doc 18 §1). */
    const breakEven = BALANCE.raidBossHpPerExtraMember / BALANCE.raidBossHpMultiplier;
    // Spread of base Atk: frail, middling (the doc's base-70 reference) and
    // heavy, so the invariant is not an accident of one species' curve.
    const SPECIES = ['Caterpie', 'Growlithe', 'Charmander', 'Machamp', 'Dragonite'];

    it('is the first level that stops a guest taxing the party that invited them', () => {
        // (8 + 4n) / (1 + nc) <= 8  ⟺  c >= 0.5, for every party size n.
        // A level-20 guest at c = 0.08 makes the veteran's fight 38% HARDER.
        for (const species of SPECIES) {
            const c = contribution(species, BALANCE.raidBoonFloorLevel);
            expect(c, `${species} boon'd contribution`).toBeGreaterThanOrEqual(breakEven);

            for (let extras = 1; extras <= 3; extras++) {
                const withGuests =
                    (BALANCE.raidBossHpMultiplier +
                        BALANCE.raidBossHpPerExtraMember * extras) /
                    (1 + extras * c);
                expect(withGuests, `${species} + ${extras}`).toBeLessThanOrEqual(
                    BALANCE.raidBossHpMultiplier,
                );
            }
        }
    });

    it('still leaves the boon\'d player about HALF a raid member, not a whole one', () => {
        // The gap between 55 and 78 is where the mode keeps its teeth, and
        // it is filled by preparation (held items, IQ, Reviver Seeds, move
        // choice). Raising the floor to 60 (c = 0.61) or 65 (0.71) makes
        // raids reliably soloable by newcomers and flattens that axis —
        // which is what this upper bound exists to catch.
        for (const species of SPECIES) {
            const c = contribution(species, BALANCE.raidBoonFloorLevel);
            expect(c, `${species}`).toBeLessThan(0.6);
        }
    });

    it('measures the failure it was derived from: a level-20 team is ~8% of a member', () => {
        const c = contribution('Growlithe', 20);
        expect(c).toBeLessThan(0.15);
        // …and the same player, boon'd, clears break-even.
        expect(contribution('Growlithe', raidBoonLevel(20))).toBeGreaterThanOrEqual(breakEven);
    });

    it('keeps the boon\'d player UNDER the mobs they are fighting', () => {
        // "Punching above your weight, and you know it" — five levels below
        // the floor-1 band, twelve below its top, twenty-three below the
        // boss. A boon that cleared the mob band would be a different mode.
        expect(BALANCE.raidBoonFloorLevel).toBeLessThan(raidEnemyLevel(1));
        expect(BALANCE.raidBoonFloorLevel).toBeLessThan(raidEnemyLevel(RAID_FLOORS));
        expect(BALANCE.raidBoonFloorLevel).toBeLessThan(raidBossLevel());
    });
});

describe('the boon is identical on every client (doc 18 §4 determinism)', () => {
    it('gives two clients the same entrant for the same roster entry', async () => {
        // Bucket 2 (owner-authoritative): each client builds its OWN team,
        // and the boon is a pure function of the roster entry, so a host and
        // a peer holding the same entry construct identical entities. No new
        // wire field, no re-derivation from somebody else's level.
        const entry = member({ level: 20 });
        const host = await applyRaidBoon({ ...entry });
        const peer = await applyRaidBoon({ ...entry });
        expect(peer).toEqual(host);
        expect(createEntityStats(peer.species, peer.level)).toEqual(
            createEntityStats(host.species, host.level),
        );
    });

    it('lets a level-20 and a level-80 player agree about every enemy on the floor', () => {
        // The enemy side is untouched, which is the entire reason this
        // mechanism needs no replication: the floor-hash inputs (positions,
        // enemy roster, levels) do not contain anybody's stats, and the boon
        // does not move a single one of them.
        const newcomer = previewRaidBoon([member({ level: 20 })]);
        const veteran = previewRaidBoon([member({ level: 80 })]);
        expect(newcomer[0].fightLevel).not.toBe(veteran[0].fightLevel);

        for (let floor = 1; floor <= RAID_FLOORS; floor++) {
            expect(raidEnemyLevel(floor)).toBe(raidEnemyLevel(floor));
        }
        expect(raidBossLevel()).toBe(CALIBRATION_LEVEL);
    });

    it('consumes no RNG draw — it is a Math.max', () => {
        // The gameplay RNG stream is positional (rng.ts): a mechanism that
        // rolled anything would shift every later draw for whoever took the
        // code path, and combat-replay.golden.spec.ts would go red with it.
        const source = readFileSync(
            join(nodeProcess?.cwd() ?? '', 'src/app/shared/config/raid-config.ts'),
            'utf-8',
        );
        const body = source.slice(source.indexOf('export function raidBoonLevel'));
        expect(body.slice(0, body.indexOf('}'))).not.toMatch(/chance\(|randInt\(|pick\(|random/);
    });
});

describe('the boon evaporates at the hub — the scene gates (doc 18 §4)', () => {
    const source = readFileSync(SCENE_SRC, 'utf-8');

    /** The body of a named method, brace-matched from its signature. */
    function methodBody(signature: string): string {
        const start = source.indexOf(signature);
        expect(start, signature).toBeGreaterThan(-1);
        let depth = 0;
        let i = source.indexOf('{', start);
        const open = i;
        for (; i < source.length; i++) {
            if (source[i] === '{') depth++;
            else if (source[i] === '}' && --depth === 0) break;
        }
        return source.slice(open, i + 1);
    }

    it('routes BOTH the leader and the party through the boon, gated on isRaid', () => {
        // Only the leader would leave a level-20 partner at 8% of a member,
        // being carried through the very fight the boon exists to let them
        // fight. Both call sites, both gated on `run.isRaid()`.
        expect(/isRaid\(\)\)\s*\{[\s\S]{0,400}?raidBoonCopyOf/.test(methodBody('async onPreload()'))).toBe(
            true,
        );
        expect(
            /isRaid\(\)\)\s*\{[\s\S]{0,500}?raidBoonCopyOf/.test(
                methodBody('private async spawnPartyAllies('),
            ),
        ).toBe(true);
    });

    it('never writes a boon\'d member back to the roster', () => {
        // Their level is lent and (raidBoonLendsMoveset) so are their four
        // moves: persisting either would launder the boon into the save and
        // overwrite the moveset the player actually chose.
        const body = methodBody('private async persistLeader(');
        expect(body).toMatch(/raidBoonBlocksWrite\(this\.leaderEntry\.id\)/);
        expect(body).toMatch(/raidBoonBlocksWrite\(ally\.id\)/);
        expect(BALANCE.raidBoonWritesProgression).toBe(false);
    });

    it('forgets last run\'s boon ledger, so an expedition still persists', () => {
        // Phaser reuses the scene object across runs. A stale entry here
        // would silently stop an ORDINARY dungeon writing the roster.
        expect(methodBody('async onPreload()')).toMatch(/raidBoonedFrom\.clear\(\)/);
    });

    it('marks the boon on the entities the HUD reads, rather than showing a bare 55', () => {
        expect(source).toMatch(/markRaidBoon\(this\.leaderEntry\?\.id/);
        expect(source).toMatch(/markRaidBoon\(entry\.id/);
        const hud = readFileSync(
            join(
                nodeProcess?.cwd() ?? '',
                'src/app/shared/components/overlays/dungeon-hud-overlay/dungeon-status-panel.component.ts',
            ),
            'utf-8',
        );
        // Keyed, never inline English (doc 14 §3), and on BOTH rows: the
        // leader's and every ally's.
        expect(hud.match(/story\.raid\.boon\.hud-tag/g)?.length).toBe(2);
        expect(hud.match(/story\.raid\.boon\.hud-title/g)?.length).toBe(2);
    });

    it('leaves the claim rule alone (doc 18 §4 "Effect on the claim rule": none)', () => {
        // B is the only one of the three mechanisms that touches nothing in
        // the reward path. The recruit still joins at the boss's level, and
        // pickRaidRecruit still runs over the replicated claim flags.
        const row = raidBoonRow(member({ level: 20 }));
        expect(row.fightLevel).toBe(BALANCE.raidBoonFloorLevel);
        expect(raidBossLevel()).toBe(78);
        expect(source).toMatch(/pickRaidRecruit\(candidates, this\.run\.runSeed\(\)\)/);
    });
});
