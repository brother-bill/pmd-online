import { describe, expect, it, vi } from 'vitest';
import type { RescueJob } from '@singularity/pmd-contracts';

import type { PmdRunState } from '../database/database.service';
import { sosStanding } from './parked-job';

type Row = Pick<PmdRunState, 'status' | 'rescueJobId'>;
const down = (rescueJobId: number | null = 7): Row => ({ status: 'awaiting-rescue', rescueJobId });
const job = (id: number, status: RescueJob['status']) => ({ id, status });

/** Until it is resumed a rescued run's row says `awaiting-rescue`: only the board knows better. */
describe('is a team of the player\'s still waiting for a rescue?', () => {
    it.each(['open', 'claimed', 'cancelled', 'expired'] as const)('yes while its SOS is %s', async status => {
        const run = down();
        expect(await sosStanding([run], async () => [job(7, status)])).toEqual({ waiting: run, rescued: [] });
    });

    it('no once the board says it was rescued, and it names the run and its rescue', async () => {
        const run = down();
        const answered = job(7, 'rescued');
        expect(await sosStanding([run], async () => [answered])).toEqual({ waiting: undefined, rescued: [{ run, job: answered }] });
    });

    it('yes when the board gives no answer, or answers about another SOS', async () => {
        const run = down();
        expect((await sosStanding([run], async () => [])).waiting).toBe(run);
        expect((await sosStanding([run], async () => [job(8, 'rescued')])).waiting).toBe(run);
    });

    it('of two teams, names the one still down', async () => {
        const [home, still] = [down(7), down(8)];
        const standing = await sosStanding([home, still], async () => [job(7, 'rescued'), job(8, 'open')]);
        expect(standing.waiting).toBe(still);
        expect(standing.rescued.map(({ run }) => run)).toEqual([home]);
    });

    it('asks the board only about an SOS that is on it', async () => {
        const listMine = vi.fn(async () => [job(7, 'rescued')]);
        const byCode = down(null);
        expect((await sosStanding([], listMine)).waiting).toBeUndefined();
        expect((await sosStanding([{ status: 'active', rescueJobId: 7 }], listMine)).waiting).toBeUndefined();
        expect((await sosStanding([byCode], listMine)).waiting).toBe(byCode);
        expect(listMine).not.toHaveBeenCalled();
    });
});
