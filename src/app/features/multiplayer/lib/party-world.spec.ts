import { partyWorld } from './party-world';

/** The directory's fill order as the default relay lists it. */
const ORDER = ['zosma', 'chertan', 'denebola', 'algieba', 'adhafera', 'rasalas'];

describe('partyWorld (doc 50 §7a.2, #6464)', () => {
    it('picks the world holding most of the party', () => {
        expect(partyWorld({ self: null, mates: ['chertan', 'chertan', 'zosma'], order: ORDER }))
            .toEqual({ worldId: 'chertan', members: 2 });
    });

    it('counts ourselves', () => {
        // One mate in each world: our own seat breaks it toward Chertan, against fill order.
        expect(partyWorld({ self: 'chertan', mates: ['zosma', 'chertan'], order: ORDER }))
            .toEqual({ worldId: 'chertan', members: 2 });
        expect(partyWorld({ self: 'zosma', mates: ['zosma'], order: ORDER }))
            .toEqual({ worldId: 'zosma', members: 2 });
    });

    it('resolves a 1–1 split the same way from both sides, by fill order', () => {
        const fromAlice = partyWorld({ self: 'chertan', mates: ['zosma'], order: ORDER });
        const fromBob = partyWorld({ self: 'zosma', mates: ['chertan'], order: ORDER });
        expect(fromAlice).toEqual({ worldId: 'zosma', members: 1 });
        expect(fromBob).toEqual(fromAlice);
        // The order the members arrive in changes nothing.
        expect(partyWorld({ self: null, mates: ['chertan', 'zosma'], order: ORDER }))
            .toEqual(partyWorld({ self: null, mates: ['zosma', 'chertan'], order: ORDER }));
    });

    it('breaks a tie by the directory first, then the default names, then id', () => {
        // The directory's own order wins over the default names'.
        expect(partyWorld({ self: 'zosma', mates: ['rasalas'], order: ['rasalas', 'zosma'] })?.worldId).toBe('rasalas');
        // No directory loaded: the default names' order (Zosma first).
        expect(partyWorld({ self: 'denebola', mates: ['chertan'], order: [] })?.worldId).toBe('chertan');
        // A world neither lists ranks after both, and two such go by id.
        expect(partyWorld({ self: 'vega', mates: ['rasalas'], order: [] })?.worldId).toBe('rasalas');
        expect(partyWorld({ self: 'vega', mates: ['altair'], order: [] })?.worldId).toBe('altair');
        expect(partyWorld({ self: 'altair', mates: ['vega'], order: [] })?.worldId).toBe('altair');
    });

    it('counts a member away in a dungeon, since they keep their seat (§5.1)', () => {
        // An away member's presence still names their world: it is a seat, not a room.
        const mates = ['chertan', 'chertan'];
        expect(partyWorld({ self: 'zosma', mates, order: ORDER })).toEqual({ worldId: 'chertan', members: 2 });
    });

    it('ignores members in no world, and older builds that never say', () => {
        expect(partyWorld({ self: 'chertan', mates: ['', undefined, '', 'zosma'], order: ORDER }))
            .toEqual({ worldId: 'zosma', members: 1 });
    });

    it('is null when no party-mate is in any world', () => {
        expect(partyWorld({ self: null, mates: [], order: ORDER })).toBeNull();
        expect(partyWorld({ self: 'zosma', mates: [], order: ORDER })).toBeNull();
        expect(partyWorld({ self: 'zosma', mates: ['', undefined], order: ORDER })).toBeNull();
    });
});
