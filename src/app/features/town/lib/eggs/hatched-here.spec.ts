import { describe, expect, it } from 'vitest';

import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { hatchRosterId, isHatchRosterId } from './egg-hatch';
import { hatchedHere } from './hatched-here';

const UUID = '00000000-0000-4000-8000-000000000091';

function entry(patch: Partial<PmdRosterEntry>): PmdRosterEntry {
    return {
        id: UUID, species: 'Pichu', dexNo: 172, level: 5, xp: 0, moves: [], partySlot: 0,
        isBossRecruit: false, recruitedAt: '2026-12-20T00:00:00.000Z', ...patch,
    };
}

/** A save's Eggs record whose one hatched Egg bound its item to `rosterId`. */
const bound = (rosterId: string) => ({
    v: 1,
    eggs: [{
        id: 'mission:daily-1:egg', species: 'Pichu', gender: 'M', floor: 3, receivedAt: 1, place: 'bag', steps: 250,
        state: 'hatched', rosterId, itemId: 'thundershard', hatchedAt: 2, itemGiven: true,
    }],
});

describe('hatchedHere', () => {
    it('knows a hatchling by its origin', () => {
        expect(hatchedHere(entry({ origin: 'egg' }), null)).toBe(true);
    });

    it('says no to every other origin, and to an `unfiled` or old entry nothing marks', () => {
        for (const origin of ['quiz', 'partner', 'wild', 'boss', 'raid', 'pond', 'gift', 'minecraft', 'unfiled'] as const) {
            expect(hatchedHere(entry({ origin }), null), origin).toBe(false);
        }
        expect(hatchedHere(entry({}), undefined)).toBe(false);
        expect(hatchedHere(entry({ origin: 'unfiled' }), bound('someone-else'))).toBe(false);
    });

    it('knows an older `unfiled` hatchling by the id only the hatch makes', () => {
        const id = hatchRosterId({ id: 'mission:daily-1:egg', species: 'Mime Jr.' });
        expect(hatchedHere(entry({ id, species: 'Mime Jr.', origin: 'unfiled' }), null)).toBe(true);
    });

    it('knows an older registered hatchling by the egg item bound to it', () => {
        expect(hatchedHere(entry({ origin: 'unfiled' }), bound(UUID))).toBe(true);
        // Withdrawn from the vault it is no longer an `unfiled` entry.
        expect(hatchedHere(entry({ origin: 'vault' }), bound(UUID))).toBe(false);
    });
});

describe('isHatchRosterId', () => {
    it('takes the hatch’s own ids and no other', () => {
        for (const species of ['Pichu', 'Mime Jr.', 'Exeggcute', 'Vulpix-Alola']) {
            expect(isHatchRosterId(hatchRosterId({ id: `mission:${species}:egg`, species })), species).toBe(true);
        }
        for (const id of [UUID, 'pichu-1766650000000', 'exeggcute-1766650000000', 'mission-recruit-daily-1', 'roster-1']) {
            expect(isHatchRosterId(id), id).toBe(false);
        }
    });
});
