import { BALANCE } from '../../../shared/config/balance.config';
import { forgetWorld, recallWorld, rememberWorld } from './remembered-world';

/**
 * `pmd.world.rejoin` (doc 50 §7a.6): the world a reload goes back to, on
 * the party's TTL. `localStorage` is reset per test by
 * `src/testing/worker-state.setup.ts`.
 */
describe('remembered world (reload → rejoin)', () => {
    const NOW = 1_700_000_000_000;

    it('remembers a world id, or auto, and reads it back', () => {
        rememberWorld('zosma', NOW);
        expect(recallWorld(NOW)).toEqual({ id: 'zosma', at: NOW });
        rememberWorld('auto', NOW + 1);
        expect(recallWorld(NOW + 1)).toEqual({ id: 'auto', at: NOW + 1 });
    });

    it('refuses what is not a world id', () => {
        rememberWorld('Zosma!', NOW);
        expect(recallWorld(NOW)).toBeNull();
        localStorage.setItem('pmd.world.rejoin', JSON.stringify({ id: 'zosma', at: 'yesterday' }));
        expect(recallWorld(NOW)).toBeNull();
        localStorage.setItem('pmd.world.rejoin', '{not json');
        expect(recallWorld(NOW)).toBeNull();
    });

    it('drops a world older than the party TTL, and clears it', () => {
        rememberWorld('zosma', NOW);
        expect(recallWorld(NOW + BALANCE.partyRejoinTtlMs)).not.toBeNull();
        expect(recallWorld(NOW + BALANCE.partyRejoinTtlMs + 1)).toBeNull();
        expect(localStorage.getItem('pmd.world.rejoin')).toBeNull();
    });

    it('forgets on leave', () => {
        rememberWorld('zosma', NOW);
        forgetWorld();
        expect(recallWorld(NOW)).toBeNull();
    });
});
