import { PLAYER_BADGES } from '@singularity/pmd-contracts';
import {
    ACCESSORIES,
    WEEKLY_TRIAL_CLEAR,
    accessoriesOwnedByCard,
    canWearAccessory,
    cardBadgeFor,
    isEarnedAccessory,
    waresAccessories,
} from './accessories.config';

/** The Weekly Trial's hat (doc 87 §10.2): owned by the player card, not by the save and not by the shelf. */
describe('the Trial Laurel (doc 87 §10.2)', () => {
    const laurel = ACCESSORIES.find(def => def.id === 'trial-laurel')!;

    it('is an earned hat, locked until it is owned, and never on the Wares shelf', () => {
        expect(laurel).toMatchObject({ slot: 'hat', anchor: 'head', unlock: 'earned', earnedBy: WEEKLY_TRIAL_CLEAR });
        expect(canWearAccessory(laurel, new Set())).toBe(false);
        expect(canWearAccessory(laurel, new Set(['trial-laurel']))).toBe(true);
        expect(laurel.waresTier).toBeUndefined();
        expect(waresAccessories()).not.toContain(laurel);
    });

    it('is the one piece a card owns, by the Trial Master badge only', () => {
        expect(ACCESSORIES.filter(cardBadgeFor)).toEqual([laurel]);
        expect(cardBadgeFor(laurel)).toBe('trial-master');
        expect(accessoriesOwnedByCard(['sos-rescuer', 'trial-master'])).toEqual(['trial-laurel']);
        for (const badge of PLAYER_BADGES.filter(id => id !== 'trial-master')) {
            expect(accessoriesOwnedByCard([badge]), badge).toEqual([]);
        }
        expect(accessoriesOwnedByCard([])).toEqual([]);
    });

    it('is not the art of any other hat', () => {
        const same = ACCESSORIES.filter(def => isEarnedAccessory(def) && def.pixels.join() === laurel.pixels.join());
        expect(same).toEqual([laurel]);
    });
});
