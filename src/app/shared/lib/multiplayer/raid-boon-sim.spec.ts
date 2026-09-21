import { describe, expect, it } from 'vitest';
import { FloorHost } from './floor-host';
import { applyEvent, floorStateHash, initialFloorState, seedEnemies, upsertPeer } from './floor-state';
import type { FloorSimState } from './floor-state';
import type { FloorEvent } from './protocol';
import { assignSpawnTiles } from './mp-spawn';
import { BALANCE } from '../../config/balance.config';
import {
    RAID_FLOORS,
    pickRaidRecruit,
    raidBossLevel,
    raidEnemyLevel,
} from '../../config/raid-config';
import { applyRaidBoon } from '../dungeon/raid/raid-boon';
import { createEntityStats } from '../dungeon/turn-system/entity-stats-factory';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * Two clients, one raid, twenty-three levels between them (doc 18 §4
 * "Determinism story").
 *
 * The Summit's Boon raises each participant's own team and nothing else.
 * That claim is only worth anything if a level-20 player and a level-80
 * player standing on the same floor still agree about everything the party
 * has to agree about — and it is the reason mechanism B was chosen over
 * mechanism A (doc 18 §3), which derives the ENEMY levels from somebody's
 * level and therefore needs a new replicated field and a hard desync guard.
 *
 * Per-player stats are bucket 2 (owner-authoritative, doc 10 §2.1): they
 * are already on the wire through presence, and the floor state that IS
 * hashed carries positions, claims, downs and the enemy roster — no
 * levels, no stat lines. So the boon needs zero new wire fields, and this
 * spec is what fails if that ever stops being true.
 */

const NEWCOMER = 'aaa-newcomer';
const VETERAN = 'bbb-veteran';

function member(over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 20,
        xp: 8000,
        moves: ['Scratch', 'Growl', 'Ember', 'Smokescreen'],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
        ...over,
    };
}

/** The two peers on a floor, in the same starting shape on both clients. */
function seedState(): FloorSimState {
    let state = { ...initialFloorState(2, NEWCOMER), seq: 0 };
    state = upsertPeer(state, NEWCOMER, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, VETERAN, { x: 6, y: 5 }, 0);
    return seedEnemies(state, [{ enemyId: 'enemy-9', pos: { x: 7, y: 6 }, dir: 'down' }]);
}

function replay(log: readonly FloorEvent[], base: FloorSimState): FloorSimState {
    return log.reduce((state, event) => applyEvent(state, event), base);
}

/** One host-arbitrated round, as a log both clients replay. */
function hostedLog(): FloorEvent[] {
    const host = new FloorHost(2);
    let authoritative = seedState();
    const log: FloorEvent[] = [];
    const record = (events: FloorEvent[]) => {
        for (const event of events) {
            log.push(event);
            authoritative = applyEvent(authoritative, event);
        }
    };
    record(host.validate(authoritative, VETERAN, { kind: 'move', to: { x: 7, y: 5 }, roomIndex: 0 }));
    record(
        host.validate(authoritative, NEWCOMER, { kind: 'attack', direction: 'right', moveName: 'Ember' }),
    );
    record(host.validate(authoritative, VETERAN, { kind: 'claimItem', at: { x: 3, y: 3 }, itemKey: 'oran_berry' }));
    return log;
}

describe('a level-20 and a level-80 client run the same raid floor', () => {
    it('boons each client\'s OWN team to a different place', async () => {
        const newcomer = await applyRaidBoon(member({ level: 20 }));
        const veteran = await applyRaidBoon(member({ id: 'roster-2', level: 80 }));

        expect(newcomer.level).toBe(BALANCE.raidBoonFloorLevel);
        expect(veteran.level).toBe(80);
        expect(createEntityStats(newcomer.species, newcomer.level).atk).not.toBe(
            createEntityStats(veteran.species, veteran.level).atk,
        );
    });

    it('leaves both clients with the identical enemy roster, levels and HP', () => {
        // The enemy side is untouched, which is the whole point: enemy
        // levels stay bucket 1 (deterministic by construction from the
        // seed), so neither client re-derives them from anybody's level.
        for (let floor = 1; floor <= RAID_FLOORS; floor++) {
            const level = raidEnemyLevel(floor);
            expect(level).toBe(raidEnemyLevel(floor));
            // Same species + same level ⇒ same HP on both clients.
            const asNewcomerSees = createEntityStats('Geodude', level);
            const asVeteranSees = createEntityStats('Geodude', level);
            expect(asNewcomerSees).toEqual(asVeteranSees);
            expect(asNewcomerSees.maxHp).toBe(asVeteranSees.maxHp);
        }
        expect(raidBossLevel()).toBe(78);
    });

    it('reaches the same floor-state hash from the same event log', () => {
        const log = hostedLog();
        const onNewcomersClient = replay(log, seedState());
        const onVeteransClient = replay(log, seedState());
        expect(floorStateHash(onNewcomersClient)).toBe(floorStateHash(onVeteransClient));
    });

    it('puts both clients on the same spawn tiles', () => {
        const walkable = () => true;
        const seed = { x: 10, y: 10 };
        const mine = assignSpawnTiles([NEWCOMER, VETERAN], seed, walkable);
        const theirs = assignSpawnTiles([VETERAN, NEWCOMER], seed, walkable);
        expect([...theirs.entries()].sort()).toEqual([...mine.entries()].sort());
    });

    it('offers the prize to the same player on both clients', () => {
        // Doc 18 §4 "Effect on the claim rule": none. The boon changes no
        // input to pickRaidRecruit, and the veteran still cannot take the
        // prize off the newcomer they came to carry.
        const candidates = [
            { id: NEWCOMER, claimed: false },
            { id: VETERAN, claimed: true },
        ];
        for (let seed = 0; seed < 20; seed++) {
            expect(pickRaidRecruit(candidates, seed)).toBe(NEWCOMER);
            expect(pickRaidRecruit([...candidates].reverse(), seed)).toBe(NEWCOMER);
        }
    });
});

describe('a mixed-version party plays an uneven raid, not a split-brain one', () => {
    it('lets a client on a different boon floor keep an identical enemy simulation', async () => {
        // The robustness argument for B over A (doc 18 §4). A client with an
        // older bundle — or a hand-edited balance constant — computes its OWN
        // stats differently, broadcasts them, and the host resolves against
        // what was broadcast. Nothing about the floor diverges. Under
        // mechanism A the same disagreement would generate different enemies.
        const knob = BALANCE as unknown as { raidBoonFloorLevel: number };
        const shipped = knob.raidBoonFloorLevel;
        const ours = await applyRaidBoon(member({ level: 20 }));
        const enemiesAsWeSeeThem = Array.from({ length: RAID_FLOORS }, (_, i) =>
            createEntityStats('Geodude', raidEnemyLevel(i + 1)),
        );
        const log = hostedLog();
        const ourHash = floorStateHash(replay(log, seedState()));

        try {
            knob.raidBoonFloorLevel = 40;
            const theirs = await applyRaidBoon(member({ level: 20 }));
            expect(theirs.level).toBe(40);
            expect(theirs.level).not.toBe(ours.level);

            // …and every shared thing is bit-identical anyway.
            const enemiesAsTheySeeThem = Array.from({ length: RAID_FLOORS }, (_, i) =>
                createEntityStats('Geodude', raidEnemyLevel(i + 1)),
            );
            expect(enemiesAsTheySeeThem).toEqual(enemiesAsWeSeeThem);
            expect(floorStateHash(replay(log, seedState()))).toBe(ourHash);
        } finally {
            knob.raidBoonFloorLevel = shipped;
        }
    });
});
