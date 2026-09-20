import { decideTransferRepair, isPlaced, movedInstance, ownedCopies } from './transfer-recovery';
import type { PmdFurnitureTransferDirection } from '../../../core/services/database/database.service';

/**
 * The transfer that was interrupted, as the ledger recorded it: the player
 * owned 3 lamps, so a place expects 2 afterwards and a pick-up expects 4.
 */
function row(direction: PmdFurnitureTransferDirection) {
    return { direction, expectOwned: direction === 'to-home' ? 2 : 4 };
}

describe('decideTransferRepair — placing (doc 22 §5.4)', () => {
    it('debits the copy the interrupted transfer never took', () => {
        // The duplicate: placed in the room, still counted on the shelf.
        expect(decideTransferRepair(row('to-home'), { placed: true, owned: 3 }))
            .toEqual({ action: 'debit', outcome: 'debited' });
    });

    it('settles a transfer that only lost its settle write', () => {
        expect(decideTransferRepair(row('to-home'), { placed: true, owned: 2 }))
            .toEqual({ action: 'settle', outcome: 'completed' });
    });

    it('leaves an untouched save alone', () => {
        // Died before the home write — the common case, since it is first.
        expect(decideTransferRepair(row('to-home'), { placed: false, owned: 3 }))
            .toEqual({ action: 'settle', outcome: 'rolled-back' });
    });

    it('hands back a piece that was debited and then un-placed', () => {
        // Debit landed, layout rolled back after it: the piece is nowhere.
        // The row holds no geometry to re-place it with, so it goes back on
        // the shelf rather than being destroyed.
        expect(decideTransferRepair(row('to-home'), { placed: false, owned: 2 }))
            .toEqual({ action: 'credit', outcome: 'credited' });
    });
});

describe('decideTransferRepair — picking up', () => {
    it('removes the placement the interrupted transfer never cleared', () => {
        // The same duplicate from the other side: handed back AND standing.
        expect(decideTransferRepair(row('to-inventory'), { placed: true, owned: 4 }))
            .toEqual({ action: 'unplace', outcome: 'unplaced' });
    });

    it('leaves an untouched save alone', () => {
        expect(decideTransferRepair(row('to-inventory'), { placed: true, owned: 3 }))
            .toEqual({ action: 'settle', outcome: 'rolled-back' });
    });

    it('settles a transfer that only lost its settle write', () => {
        expect(decideTransferRepair(row('to-inventory'), { placed: false, owned: 4 }))
            .toEqual({ action: 'settle', outcome: 'completed' });
    });

    it('credits a piece that left the room and reached nobody', () => {
        expect(decideTransferRepair(row('to-inventory'), { placed: false, owned: 3 }))
            .toEqual({ action: 'credit', outcome: 'credited' });
    });
});

describe('decideTransferRepair — every repair lands on one side or the other', () => {
    /** The repair, applied to the world it was decided against. */
    const applied = (direction: PmdFurnitureTransferDirection, placed: boolean, owned: number) => {
        const repair = decideTransferRepair(row(direction), { placed, owned });
        return {
            placed: repair.action === 'unplace' ? false : placed,
            owned: owned + (repair.action === 'debit' ? -1 : repair.action === 'credit' ? 1 : 0),
        };
    };

    it.each([
        ['to-home', true, 3],
        ['to-home', true, 2],
        ['to-home', false, 3],
        ['to-home', false, 2],
        ['to-inventory', true, 4],
        ['to-inventory', true, 3],
        ['to-inventory', false, 4],
        ['to-inventory', false, 3],
    ] as const)('%s, placed=%s, owned=%s', (direction, placed, owned) => {
        // Whichever half landed, a repaired save is one of exactly two
        // states: the transfer never happened, or it happened. The states
        // this exists to rule out are the other two — the piece in both
        // places (a duplicate) and in neither (destroyed) — and each of
        // those differs from both of these by one copy, so ruling them out
        // IS this assertion.
        const untouched = direction === 'to-home'
            ? { placed: false, owned: row(direction).expectOwned + 1 }
            : { placed: true, owned: row(direction).expectOwned - 1 };
        const done = { placed: direction === 'to-home', owned: row(direction).expectOwned };
        expect([untouched, done]).toContainEqual(applied(direction, placed, owned));
    });
});

describe('ownedCopies', () => {
    it('counts locked over-cap copies as owned', () => {
        // A full storeroom parks a delivery in the locked bin; reading that
        // as "missing" would hand the player a second piece.
        expect(ownedCopies('lamp', [
            { itemId: 'lamp', qty: 1, lockedQty: 2 },
            { itemId: 'lamp', qty: 1 },
            { itemId: 'table', qty: 5 },
        ])).toBe(4);
    });

    it('is zero for an id nobody owns', () => {
        expect(ownedCopies('lamp', [{ itemId: 'table', qty: 5 }])).toBe(0);
    });
});

describe('movedInstance', () => {
    const before = [{ id: 'main', placed: [{ instanceId: 'lamp-1' }] }, { id: 'ext', placed: [] }];

    it('names the piece a placement adds', () => {
        const after = [
            { id: 'main', placed: [{ instanceId: 'lamp-1' }, { instanceId: 'chair-2' }] },
            { id: 'ext', placed: [] },
        ];
        expect(movedInstance(before, after)).toEqual({ added: 'chair-2' });
    });

    it('names the piece a pick-up removes', () => {
        expect(movedInstance(before, [{ id: 'main', placed: [] }])).toEqual({ removed: 'lamp-1' });
    });

    it('says nothing about a write that moves no furniture', () => {
        // A swatch, a garden roll, a tier bump: same placements, new layout.
        expect(movedInstance(before, structuredClone(before))).toEqual({});
        expect(movedInstance(undefined, undefined)).toEqual({});
    });

    it('says nothing about a multi-piece rewrite', () => {
        // A restore or a tier growth is not a transfer, and repairing it
        // one instance at a time would be repairing the wrong thing.
        const after = [{ id: 'main', placed: [{ instanceId: 'a' }, { instanceId: 'b' }] }];
        expect(movedInstance(before, after)).toEqual({});
        expect(movedInstance(after, [{ id: 'main', placed: [] }])).toEqual({});
    });
});

describe('isPlaced', () => {
    const rooms = [
        { placed: [{ instanceId: 'lamp-1' }] },
        { placed: [{ instanceId: 'lamp-2' }, { instanceId: 'table-1' }] },
    ];

    it('finds a placement in any room, including the exterior', () => {
        expect(isPlaced(rooms, 'lamp-2')).toBe(true);
        expect(isPlaced(rooms, 'lamp-9')).toBe(false);
    });

    it('reads a home with no rooms at all as not placed', () => {
        expect(isPlaced(undefined, 'lamp-1')).toBe(false);
        expect(isPlaced([{}], 'lamp-1')).toBe(false);
    });
});
