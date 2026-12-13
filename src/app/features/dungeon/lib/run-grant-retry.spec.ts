import type { AcquisitionAnswer } from '../../../core/services/registry/registry.service';
import { askRunGrant } from './run-grant-retry';

/** The run grant is asked again while it got no answer (2026-12-09: an entry with no run row). */
describe('askRunGrant', () => {
    const offline: AcquisitionAnswer<string> = { ok: false, reason: 'offline', code: null };
    const granted: AcquisitionAnswer<string> = { ok: true, grant: 'run-1' };
    const noSleep = () => Promise.resolve();

    function asker(answers: AcquisitionAnswer<string>[]) {
        const ask = vi.fn(() => Promise.resolve(answers.shift() ?? offline));
        return ask;
    }

    it('asks again after a miss that was no answer, and stops at the grant', async () => {
        const ask = asker([offline, { ok: false, reason: 'timeout', code: null }, granted]);
        const sleep = vi.fn((_ms: number) => noSleep());
        expect(await askRunGrant(ask, { waits: [5, 30, 120], alive: () => true, sleep })).toEqual(granted);
        expect(ask).toHaveBeenCalledTimes(3);
        expect(sleep.mock.calls.map(call => call[0])).toEqual([5, 30]);
    });

    it('says each miss it will ask again after at once, before the wait', async () => {
        const ask = asker([offline, granted]);
        const onMiss = vi.fn();
        let missedBeforeSleep = false;
        const sleep = () => {
            missedBeforeSleep = onMiss.mock.calls.length === 1;
            return Promise.resolve();
        };
        expect(await askRunGrant(ask, { waits: [5], alive: () => true, onMiss, sleep })).toEqual(granted);
        expect(onMiss).toHaveBeenCalledWith(offline);
        expect(missedBeforeSleep).toBe(true);
    });

    it('never asks again after an answer: a refusal, an ineligible dungeon, a signed-out session', async () => {
        for (const reason of ['refused', 'ineligible', 'signed-out', 'invalid'] as const) {
            const ask = asker([{ ok: false, reason, code: null }]);
            expect(await askRunGrant(ask, { waits: [5], alive: () => true, sleep: noSleep })).toEqual({ ok: false, reason, code: null });
            expect(ask).toHaveBeenCalledTimes(1);
        }
    });

    it('gives up with the last miss once the waits run out', async () => {
        const ask = asker([]);
        expect(await askRunGrant(ask, { waits: [5, 30], alive: () => true, sleep: noSleep })).toEqual(offline);
        expect(ask).toHaveBeenCalledTimes(3);
    });

    it('stops asking once the run that asked is over', async () => {
        let alive = true;
        const ask = vi.fn(() => {
            alive = false;
            return Promise.resolve(offline);
        });
        expect(await askRunGrant(ask, { waits: [5, 30], alive: () => alive, sleep: noSleep })).toBeNull();
        expect(ask).toHaveBeenCalledTimes(1);
    });
});
