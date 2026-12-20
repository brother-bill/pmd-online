import {
    captureBoard,
    carriedMega,
    leaderSwitchRefusal,
    repointPartyCarry,
    statsAfterRebuild,
    switchDungeonLeader,
} from './leader-switch';
import type {
    LeaderSwitchHost,
    LeaderSwitchRefusal,
    LeaderSwitchRequest,
    PartyCarry,
    SwitchCandidate,
} from './leader-switch';
import { createEntityStats } from './entity-stats-factory';

/**
 * Mid-dungeon leader switch (doc 30 §1.5) — the invariants, not the pixels.
 *
 * Three things must be true after a switch and they are all consequences of
 * `rebuildLeader` running with the promoted member's sprite id and tile:
 * the INPUT drives the rebuilt DungeonPlayer, the CAMERA follows its sprite,
 * and the HUD reads the re-synced entity snapshot. So what this spec pins is
 * that the script reaches that call with the right arguments, in the right
 * order, having already moved the roster and the carried progress — and that
 * it never reaches it at all when an EoS rule says no.
 */

function carry(hp: number, moves: string[]): PartyCarry {
    const stats = createEntityStats('Bulbasaur', 10);
    stats.hp = hp;
    return { stats, moves, pp: [moves.length] };
}

const ALLY: SwitchCandidate = {
    id: 'roster-partner',
    speciesName: 'Bulbasaur',
    pokemonId: '0001',
    tile: { x: 7, y: 4 },
    fainted: false,
};

function request(over: Partial<LeaderSwitchRequest> = {}): LeaderSwitchRequest {
    return {
        candidates: [ALLY],
        allyId: ALLY.id,
        dungeonActive: true,
        playerTurn: true,
        canSwitchLeader: true,
        locked: false,
        ...over,
    };
}

/** Recording host: every step appends its name, so order is assertable. */
function makeHost(over: Partial<LeaderSwitchRequest> = {}) {
    const calls: string[] = [];
    const allyCarry = new Map<string, PartyCarry>([[ALLY.id, carry(21, ['Vine Whip'])]]);
    let leaderCarry: PartyCarry | undefined = carry(9, ['Tackle']);
    let rosterLeader = 'roster-hero';
    let rebuiltWith: { pokemonId: string; at: { x: number; y: number } } | null = null;

    const host: LeaderSwitchHost = {
        request: allyId => {
            calls.push('request');
            return request({ allyId, ...over });
        },
        leaderStepsDown: () => {
            calls.push('leaderStepsDown');
        },
        captureParty: () => {
            calls.push('captureParty');
        },
        repointCarry: allyId => {
            calls.push('repointCarry');
            const promoted = repointPartyCarry(leaderCarry, allyCarry, allyId, rosterLeader);
            if (!promoted) return false;
            leaderCarry = promoted;
            return true;
        },
        promoteInRoster: async allyId => {
            calls.push('promoteInRoster');
            rosterLeader = allyId;
        },
        rebuildLeader: async (pokemonId, at) => {
            calls.push('rebuildLeader');
            // The roster must already say who leads — spawnPartyAllies reads
            // it to bring the OLD leader back as an ally.
            expect(rosterLeader).toBe(ALLY.id);
            rebuiltWith = { pokemonId, at };
        },
        resetTargeting: () => {
            calls.push('resetTargeting');
        },
        announce: () => {
            calls.push('announce');
        },
    };

    return {
        host,
        calls,
        allyCarry: () => allyCarry,
        leaderCarry: () => leaderCarry,
        rosterLeader: () => rosterLeader,
        rebuiltWith: () => rebuiltWith,
    };
}

describe('leaderSwitchRefusal — the EoS rules, in one place', () => {
    it('allows the swap on a quiet turn with a living party ally', () => {
        expect(leaderSwitchRefusal(request())).toBeNull();
    });

    const cases: [string, Partial<LeaderSwitchRequest>, LeaderSwitchRefusal][] = [
        ['no live run', { dungeonActive: false }, 'no-run'],
        ['a cutscene / pit / dojo / MP lock', { locked: true }, 'locked'],
        ['an id that is not a party ally', { allyId: 'enemy-3' }, 'unknown-ally'],
        ['a fainted ally', { candidates: [{ ...ALLY, fainted: true }] }, 'ally-down'],
        ['mid-turn', { playerTurn: false }, 'not-your-turn'],
        ['a foe standing next to the leader', { canSwitchLeader: false }, 'foe-adjacent'],
    ];
    for (const [label, over, expected] of cases) {
        it(`refuses with '${expected}' on ${label}`, () => {
            expect(leaderSwitchRefusal(request(over))).toBe(expected);
        });
    }

    it('reports the LOCK before the missing candidate', () => {
        // A cutscene is the more useful thing to tell the player: during a
        // boss intro the party list is empty, so "they are not yours to lead
        // with" would be technically true and completely unhelpful.
        expect(leaderSwitchRefusal(request({ locked: true, candidates: [] }))).toBe('locked');
    });
});

describe('repointPartyCarry — progress follows the Pokemon, not the role', () => {
    it('trades the leader slot and the ally slot without losing either', () => {
        const allyCarry = new Map<string, PartyCarry>([
            [ALLY.id, carry(21, ['Vine Whip'])],
            ['roster-third', carry(30, ['Ember'])],
        ]);
        const leaderCarry = carry(9, ['Tackle']);

        const promoted = repointPartyCarry(leaderCarry, allyCarry, ALLY.id, 'roster-hero');

        expect(promoted?.stats.hp).toBe(21);
        expect(promoted?.moves).toEqual(['Vine Whip']);
        // The old leader is now an ally, at the HP it was actually on.
        expect(allyCarry.get('roster-hero')?.stats.hp).toBe(9);
        // …and is no longer double-booked as the promoted member.
        expect(allyCarry.has(ALLY.id)).toBe(false);
        // Untouched third member.
        expect(allyCarry.get('roster-third')?.stats.hp).toBe(30);
    });

    it('carries PP across too — every floor builds a fresh tracker', () => {
        const allyCarry = new Map<string, PartyCarry>([
            [ALLY.id, { ...carry(21, ['Vine Whip']), pp: [3] }],
        ]);
        const promoted = repointPartyCarry(
            { ...carry(9, ['Tackle']), pp: [11] },
            allyCarry,
            ALLY.id,
            'roster-hero',
        );
        expect(promoted?.pp).toEqual([3]);
        expect(allyCarry.get('roster-hero')?.pp).toEqual([11]);
    });

    it('keeps each member own links on a swap (owner 2026-12-06)', () => {
        // Discord 12-04: a swap removed the leader's link. A link is the
        // Pokémon's, so each chain stays with the moves it was made on.
        const allyCarry = new Map<string, PartyCarry>([
            [ALLY.id, { ...carry(21, ['Vine Whip', 'Growl']), moveLinks: [true] }],
        ]);
        const promoted = repointPartyCarry(
            { ...carry(9, ['Tackle', 'Ember', 'Leer']), moveLinks: [false, true] },
            allyCarry,
            ALLY.id,
            'roster-hero',
        );
        expect(promoted?.moveLinks).toEqual([true]);
        expect(allyCarry.get('roster-hero')?.moveLinks).toEqual([false, true]);
    });

    it('returns null for a member with no carry (a fainted ally)', () => {
        const allyCarry = new Map<string, PartyCarry>();
        expect(repointPartyCarry(carry(9, ['Tackle']), allyCarry, ALLY.id, 'roster-hero')).toBeNull();
        // And the old leader's carry is NOT filed away on a failed promotion,
        // which would leave the run with two entries for one Pokemon.
        expect(allyCarry.size).toBe(0);
    });
});

describe('switchDungeonLeader — the script', () => {
    it('runs the eight steps in order and rebuilds at the ally tile', async () => {
        const fake = makeHost();

        const refusal = await switchDungeonLeader(fake.host, ALLY.id);

        expect(refusal).toBeNull();
        expect(fake.calls).toEqual([
            'request',
            'leaderStepsDown',
            'captureParty',
            'repointCarry',
            'promoteInRoster',
            'rebuildLeader',
            'resetTargeting',
            'announce',
        ]);
        // INPUT + CAMERA + HUD all hang off this one call: the rebuilt
        // DungeonPlayer is the input target, its sprite is what the camera
        // re-follows, and the turn-system re-init re-syncs the HUD snapshot.
        expect(fake.rebuiltWith()).toEqual({ pokemonId: '0001', at: { x: 7, y: 4 } });
        // It takes over the tile the ally was standing on, not the leader's.
        expect(fake.rebuiltWith()?.at).toEqual(ALLY.tile);
    });

    it('hands the promoted ally its own progress, not the old leader’s', async () => {
        const fake = makeHost();
        await switchDungeonLeader(fake.host, ALLY.id);

        expect(fake.leaderCarry()?.stats.hp).toBe(21);
        expect(fake.rosterLeader()).toBe(ALLY.id);
        expect(fake.allyCarry().get('roster-hero')?.stats.hp).toBe(9);
    });

    it('touches NOTHING when a foe is adjacent — no capture, no roster write', async () => {
        const fake = makeHost({ canSwitchLeader: false });

        const refusal = await switchDungeonLeader(fake.host, ALLY.id);

        expect(refusal).toBe('foe-adjacent');
        expect(fake.calls).toEqual(['request']);
        expect(fake.rosterLeader()).toBe('roster-hero');
        expect(fake.rebuiltWith()).toBeNull();
    });

    it('refuses a cutscene the same way, before any state moves', async () => {
        const fake = makeHost({ locked: true });
        expect(await switchDungeonLeader(fake.host, ALLY.id)).toBe('locked');
        expect(fake.calls).toEqual(['request']);
    });

    it('never promotes an id the host did not offer (a peer mirror, an escort)', async () => {
        const fake = makeHost();
        expect(await switchDungeonLeader(fake.host, 'peer-abc')).toBe('unknown-ally');
        expect(fake.rebuiltWith()).toBeNull();
    });

    it('aborts before the roster write when the carry has nothing to promote', async () => {
        const fake = makeHost();
        fake.allyCarry().clear();

        expect(await switchDungeonLeader(fake.host, ALLY.id)).toBe('ally-down');
        expect(fake.calls).toEqual(['request', 'leaderStepsDown', 'captureParty', 'repointCarry']);
        expect(fake.rosterLeader()).toBe('roster-hero');
    });
});

describe('statsAfterRebuild: the stairs reset, a switch keeps (player report 2026-12-03)', () => {
    function charged(): PartyCarry {
        const c = carry(20, ['Solar Beam']);
        c.stats.statStages = { ...c.stats.statStages, atk: 12, def: 9 };
        c.stats.travelSpeed = 2;
        c.stats.charging = { moveName: 'Solar Beam', direction: 'left' };
        return c;
    }

    it('a floor advance (no board) resets stages, speed and a charge in flight', () => {
        const after = statsAfterRebuild(charged());
        expect(after.statStages.atk).toBe(10);
        expect(after.statStages.def).toBe(10);
        expect(after.travelSpeed).toBe(1);
        expect(after.charging).toBeUndefined();
        expect(after.hp).toBe(20);
    });

    it('a leader switch (board) keeps them all, as a copy the rebuilt body owns', () => {
        const c = charged();
        c.board = captureBoard({ position: { x: 3, y: 4 }, direction: 'left', statuses: [] });
        const after = statsAfterRebuild(c);
        expect(after.statStages).toEqual(c.stats.statStages);
        expect(after.statStages).not.toBe(c.stats.statStages);
        expect(after.travelSpeed).toBe(2);
        expect(after.charging).toEqual({ moveName: 'Solar Beam', direction: 'left' });
    });

    it('captureBoard copies the statuses, so the destroyed body cannot change them', () => {
        const statuses = [{ type: 'sleep' as const, turnsLeft: 3, data: { tickCounter: 1 } }];
        const board = captureBoard({ position: { x: 1, y: 2 }, direction: 'down', statuses });
        statuses[0].turnsLeft = 0;
        statuses[0].data.tickCounter = 9;
        expect(board).toEqual({
            position: { x: 1, y: 2 },
            direction: 'down',
            statuses: [{ type: 'sleep', turnsLeft: 3, data: { tickCounter: 1 } }],
            held: { item: null, sticky: false },
        });
    });

    it('captureBoard keeps the held slot as it was on the board (2026-12-04 audit)', () => {
        // A Pickup find is never written to the roster, and the carried stats
        // hold the live item's bonus: the rebuilt body must hold the same item
        expect(captureBoard({
            position: { x: 1, y: 2 }, direction: 'down', heldItem: 'power_band', heldItemSticky: true,
        }).held).toEqual({ item: 'power_band', sticky: true });
    });

    it('repointPartyCarry hands each member its own board', () => {
        const leader = carry(9, ['Tackle']);
        leader.board = captureBoard({ position: { x: 5, y: 5 }, direction: 'right' });
        const partner = carry(21, ['Scratch']);
        partner.board = captureBoard({ position: { x: 9, y: 3 }, direction: 'up' });
        const allyCarry = new Map<string, PartyCarry>([[ALLY.id, partner]]);

        const promoted = repointPartyCarry(leader, allyCarry, ALLY.id, 'roster-hero');

        expect(promoted?.board?.position).toEqual({ x: 9, y: 3 });
        expect(allyCarry.get('roster-hero')?.board?.position).toEqual({ x: 5, y: 5 });
    });
});

/**
 * A Mega stays on its member for the expedition (owner, 2026-12-20): a carry
 * built in a Mega forme rebuilds the member in it, wherever it goes next
 * (the stairs, the lead, back to the line). The scene's journey is
 * `mega-leader-switch.spec.ts`; this is the one read of the carry.
 */
describe('carriedMega: the Mega a carried member is rebuilt in', () => {
    const stats = createEntityStats('Charizard', 30);

    it("is the carry's forme while it is the member's own species'", () => {
        const mega = carriedMega({ species: 'Charizard' }, { megaForme: 'Mega-X' });
        expect(mega?.megaSpecies).toBe('Charizard-Mega-X');
        expect(carriedMega({ species: 'Charizard' }, { stats, moves: [], megaForme: 'Mega-Y' } as PartyCarry)?.megaSpecies)
            .toBe('Charizard-Mega-Y');
    });

    it("matches the species the dex's loose way (a roster spelling may differ in case or spacing)", () => {
        expect(carriedMega({ species: 'charizard' }, { megaForme: 'Mega-X' })?.forme).toBe('Mega-X');
    });

    it('is no Mega for a base carry', () => {
        expect(carriedMega({ species: 'Charizard' }, {})).toBeUndefined();
    });

    it("is no Mega for another species' forme, or a forme the species does not have", () => {
        expect(carriedMega({ species: 'Venusaur' }, { megaForme: 'Mega-X' })).toBeUndefined();
        expect(carriedMega({ species: 'Croconaw' }, { megaForme: 'Mega' })).toBeUndefined();
    });

    it("is Rayquaza's Mega from its carry alone, with no stone (Dragon Ascent's)", () => {
        expect(carriedMega({ species: 'Rayquaza' }, { megaForme: 'Mega' })?.megaSpecies).toBe('Rayquaza-Mega');
    });
});
