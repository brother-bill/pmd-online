import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import type { PartyInviteOutcome } from '../../../../../multiplayer/services/party-invite.service';
import { peerState, settingOutMembers, type SettingOutInput } from './setting-out';
import { DUNGEON_REGISTRY, dungeonNameById } from '../../../../../../shared/config/dungeon-registry';

/**
 * The gate footer's party strip (doc 69 §4 [Q] + §13 Q3, ticket G8): the
 * whole party that will set out, multiplayer members included, with each
 * member's state in words, and the Zosma invites still out.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

const PARTY = [
    { id: 'b', species: 'Turtwig', level: 6, partySlot: 1 },
    { id: 'a', species: 'Piplup', level: 9, partySlot: 0, shiny: true },
] as never[];

function input(overrides: Partial<SettingOutInput> = {}): SettingOutInput {
    return {
        t,
        party: PARTY,
        online: false,
        peers: [],
        invites: new Map(),
        roster: [],
        levelCap: null,
        ...overrides,
    };
}

describe('settingOutMembers', () => {
    it('solo: the local team in party order, leader first, all going', () => {
        const members = settingOutMembers(input());
        expect(members.map(m => m.species)).toEqual(['Piplup', 'Turtwig']);
        expect(members.map(m => m.state)).toEqual(['leader', 'ally']);
        expect(members.every(m => m.goes)).toBe(true);
        expect(members[0].shiny).toBe(true);
        // The card's spoken name carries species, level and role.
        expect(members[0].ariaLabel).toBe(
            `Piplup, ${enInstant('dungeon_select.info.member_level', { level: 9 })}, ${enInstant('set_out.footer.state.leader')}`,
        );
    });

    // The face is the forme it is about to enter in (owner playtest
    // 2026-12-10); the words still name the species.
    it('draws one of your own in the forme it is kept in, and only when it can enter in it', () => {
        const muse = { id: 'm', species: 'Meloetta', level: 30, partySlot: 0, moves: ['Relic Song'], forme: 'Pirouette' };
        const forgot = { id: 'f', species: 'Meloetta', level: 30, partySlot: 1, moves: ['Psychic'], forme: 'Pirouette' };
        const [kept, aria] = settingOutMembers(input({ party: [muse, forgot] as never[] }));
        expect(kept.species).toBe('Meloetta');
        expect(kept.face).toBe('Meloetta-Pirouette');
        expect(aria.face).toBeUndefined();
        // The portrait is the face, in its own coat (both rules at once).
        expect(kept.portrait).toEqual({ species: 'Meloetta-Pirouette', shiny: false, arrivedAs: null, look: null, spotSeed: null, female: false });
        expect(aria.portrait).toEqual({ species: 'Meloetta', shiny: false, arrivedAs: null, look: null, spotSeed: null, female: false });
        expect(settingOutMembers(input()).every(m => m.face === undefined)).toBe(true);
        const [you] = settingOutMembers(input({ party: [{ ...muse, shiny: true }] as never[], online: true }));
        expect(you.face).toBe('Meloetta-Pirouette');
        expect(you.portrait).toEqual({ species: 'Meloetta-Pirouette', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false });
    });

    it("gives each card its own face: a shiny leader's coat, an arrival's form, a peer's coat (owner 2026-12-10)", () => {
        const party = [
            { id: 'g', species: 'Groudon', level: 50, partySlot: 0, shiny: true },
            { id: 'u', species: 'Unown', level: 20, partySlot: 1, arrivedAs: { id: 'unownb', name: 'Unown-B' } },
        ] as never[];
        const solo = settingOutMembers(input({ party }));
        expect(solo.map(m => m.portrait)).toEqual([
            { species: 'Groudon', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false },
            { species: 'Unown', shiny: false, arrivedAs: { id: 'unownb', name: 'Unown-B' }, look: null, spotSeed: null, female: false },
        ]);
        const online = settingOutMembers(
            input({
                party,
                online: true,
                peers: [{ peerId: 'p1', name: 'Ash', species: 'Pikachu', level: 12, shiny: 1, location: 'hub' }],
                invites: new Map([['w9', 'pending' as PartyInviteOutcome]]),
                roster: [{ id: 'w9', alias: 'Brock' }],
            }),
        );
        expect(online.map(m => m.portrait)).toEqual([
            { species: 'Groudon', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false },
            { species: 'Pikachu', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false },
            // An invite has no face yet.
            null,
        ]);
    });

    it('names a capped level in words, both numbers', () => {
        const [leader] = settingOutMembers(input({ levelCap: 5 }));
        expect(leader.levelText).toBe(enInstant('dungeon_select.info.member_level_capped', { level: 9, cap: 5 }));
    });

    it('online: you and every connected player; partners stay home; a busy peer says why', () => {
        const members = settingOutMembers(
            input({
                online: true,
                peers: [
                    { peerId: 'p1', name: 'Ash', species: 'Pikachu', level: 12, location: 'hub' },
                    { peerId: 'p2', name: 'Misty', species: 'Staryu', level: 11, location: 'dungeon' },
                    { peerId: 'p3', name: 'Brock', species: 'Onix', level: 14, location: 'hub', inCutscene: 1 },
                ],
            }),
        );
        expect(members.map(m => m.species)).toEqual(['Piplup', 'Pikachu', 'Staryu', 'Onix']);
        expect(members.map(m => m.state)).toEqual(['you', 'ready', 'in-dungeon', 'in-scene']);
        expect(members.map(m => m.goes)).toEqual([true, true, false, false]);
        expect(members[2].stateText).toBe(enInstant('set_out.footer.state.in_dungeon'));
        expect(members[1].ariaLabel).toContain('Pikachu (Ash)');
    });

    it('an in-dungeon card names the place and floor when presence carries them; an older peer keeps the plain line', () => {
        const woods = DUNGEON_REGISTRY[0];
        const members = settingOutMembers(
            input({
                online: true,
                peers: [
                    { peerId: 'p1', name: 'Ana', species: 'Eevee', location: 'dungeon', dungeonId: woods.id, floor: 3 },
                    { peerId: 'p2', name: 'Bo', species: 'Onix', location: 'dungeon', floor: 2 },
                    { peerId: 'p3', name: 'Cy', species: 'Onix', location: 'dungeon', dungeonId: 'unknown-place', floor: 2 },
                ],
            }),
        );
        const place = enInstant('story.party.location.dungeonFloor', { dungeon: dungeonNameById(t, woods.id)!, floor: 3 });
        expect(members[1].state).toBe('in-dungeon');
        expect(members[1].stateText).toBe(enInstant('set_out.footer.state.in_dungeon_at', { place }));
        expect(members[1].ariaLabel).toContain(members[1].stateText);
        expect(members[2].stateText).toBe(enInstant('set_out.footer.state.in_dungeon'));
        expect(members[3].stateText).toBe(enInstant('set_out.footer.state.in_dungeon'));
    });

    it('lists invites from the world roster by name, and folds a joiner into their own card', () => {
        const invites = new Map<string, PartyInviteOutcome>([
            ['w1', 'pending'],
            ['w2', 'declined'],
            ['w3', 'joined'],
            ['w4', 'busy'],
        ]);
        const members = settingOutMembers(
            input({
                online: true,
                peers: [{ peerId: 'p3', name: 'Cat', species: 'Eevee', level: 8, location: 'hub', wid: 'w3' }],
                invites,
                // w4 has left the world room: nobody to name, so no card.
                roster: [
                    { id: 'w1', alias: 'Ann' },
                    { id: 'w2', alias: 'Bo' },
                    { id: 'w3', alias: 'Cat' },
                ],
            }),
        );
        const inviteCards = members.filter(m => m.id.startsWith('invite:'));
        expect(inviteCards.map(m => [m.name, m.state])).toEqual([
            ['Ann', 'pending'],
            ['Bo', 'declined'],
        ]);
        expect(inviteCards[0].stateText).toBe(enInstant('set_out.footer.state.pending'));
        expect(inviteCards[0].ariaLabel).toBe(`Ann, ${enInstant('set_out.footer.state.pending')}`);
        expect(inviteCards.every(m => !m.goes && m.species === null)).toBe(true);
        // The joiner is their own presence card, once.
        expect(members.filter(m => m.name === 'Cat')).toHaveLength(1);
    });
});

describe('peerState', () => {
    it('reads a missing location as a dungeon (older payloads), as PresenceLocation does', () => {
        expect(peerState({ peerId: 'x', name: 'x', species: 'x' })).toBe('in-dungeon');
        expect(peerState({ peerId: 'x', name: 'x', species: 'x', location: 'plot' })).toBe('ready');
    });
});
