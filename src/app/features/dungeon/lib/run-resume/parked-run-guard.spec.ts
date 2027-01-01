import { describe, expect, it, vi } from 'vitest';

import type { PmdRunState } from '../../../../core/services/database/database.service';
import {
    entryOverParked,
    parkedItemCount,
    returnParkedGoods,
    unfinishedRunBefore,
    unresumableReason,
} from './parked-run-guard';

function row(over: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: over.dungeonId ?? 'tiny-woods',
        dungeonId: 'tiny-woods',
        runSeed: 7,
        floorNumber: 3,
        belly: 80,
        inventory: [
            { itemKey: 'oran_berry', count: 4 },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ],
        status: 'active',
        updatedAt: '2026-12-09T22:00:00.000Z',
        ...over,
    } as PmdRunState;
}

describe('unresumableReason', () => {
    const facts = { story: false, storySpent: false, special: false, knownDungeon: true };

    it('resumes a known dungeon, the Pit and the raid, and a story run still to play', () => {
        expect(unresumableReason(facts)).toBeNull();
        expect(unresumableReason({ ...facts, knownDungeon: false, special: true })).toBeNull();
        expect(unresumableReason({ ...facts, knownDungeon: false, story: true })).toBeNull();
    });

    it('names a dungeon this build no longer has, and a story run whose scene has played', () => {
        expect(unresumableReason({ ...facts, knownDungeon: false })).toBe('unknown-dungeon');
        expect(unresumableReason({ ...facts, knownDungeon: false, story: true, storySpent: true })).toBe('story-spent');
    });
});

describe('unfinishedRunBefore', () => {
    it('offers the newest active run parked under another id', () => {
        const newer = row({ dungeonId: 'mt-steel', updatedAt: '2026-12-09T23:00:00.000Z' });
        const older = row();
        expect(unfinishedRunBefore([newer, older], 'sky-tower')).toBe(newer);
        expect(unfinishedRunBefore([newer, older], 'mt-steel')).toBe(older);
    });

    it('offers nothing when the only run is the one the gate resumes anyway, or it awaits rescue', () => {
        expect(unfinishedRunBefore([row()], 'tiny-woods')).toBeNull();
        expect(unfinishedRunBefore([row({ status: 'awaiting-rescue' })], 'sky-tower')).toBeNull();
        expect(unfinishedRunBefore([], 'sky-tower')).toBeNull();
    });
});

describe('entryOverParked', () => {
    it('adopts the same run, hands another run back, and leaves an empty slot or a frozen SOS run alone', () => {
        expect(entryOverParked(row({ runSeed: 7 }), 7)).toBe('adopt');
        expect(entryOverParked(row({ runSeed: 8 }), 7)).toBe('return');
        expect(entryOverParked(null, 7)).toBe('none');
        expect(entryOverParked(row({ status: 'awaiting-rescue', runSeed: 8 }), 7)).toBe('none');
    });
});

describe('returnParkedGoods', () => {
    function port() {
        const log: string[] = [];
        return {
            log,
            returnParkedItems: vi.fn(async (state: PmdRunState) => {
                log.push(`bag ${state.inventory.map(stack => `${stack.itemKey}x${stack.count}`).join(',')}`);
            }),
            creditParkedRunMoney: vi.fn(async (state: PmdRunState) => {
                log.push(`money ${state.money} of ${state.dungeonId}`);
            }),
            clearRunState: vi.fn(async (id: string) => {
                log.push(`clear ${id}`);
            }),
        };
    }

    it('returns the bag and the Poké BEFORE the row is cleared', async () => {
        const p = port();
        const out = await returnParkedGoods(row({ money: 120 }), p);

        expect(out).toEqual({ items: 5, money: 120 });
        expect(p.log).toEqual([
            'bag oran_berryx4,reviver_seedx1',
            'money 120 of tiny-woods',
            'clear tiny-woods',
        ]);
    });

    it('a Pit run with an empty bag still returns what a copy with no roster member holds', async () => {
        const p = port();
        const copy = { rosterId: 'released', species: 'Eevee', dexNo: 133, level: 9, xp: 1, moves: ['Tackle'], heldItem: 'zinc_band' };
        const state = row({ dungeonId: 'the-pit', inventory: [], pitParty: [{ ...copy, handLive: true, handOwn: true }] });
        expect((await returnParkedGoods(state, p)).items).toBe(1);
        expect(p.returnParkedItems).toHaveBeenCalledWith(state);
    });

    it('keeps the row when the bag write fails, so the run is still on the board', async () => {
        const p = port();
        p.returnParkedItems.mockRejectedValueOnce(new Error('save closed'));

        await expect(returnParkedGoods(row(), p)).rejects.toThrow('save closed');
        expect(p.clearRunState).not.toHaveBeenCalled();
    });

    it('clears an empty run, which the save lists as over all the same', async () => {
        const p = port();
        expect(await returnParkedGoods(row({ inventory: [] }), p)).toEqual({ items: 0, money: 0 });
        expect(p.log).toEqual(['bag ', 'clear tiny-woods']);
    });

    it('counts every stack', () => {
        expect(parkedItemCount(row())).toBe(5);
    });
});
