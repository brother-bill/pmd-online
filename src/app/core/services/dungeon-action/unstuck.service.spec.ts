import { BALANCE } from '../../../shared/config/balance.config';
import type { UnstuckReport } from '../../../shared/lib/dungeon/turn-system/unstuck';
import { UnstuckService } from './unstuck.service';

/** Unstuck's gatekeeper (co-op ticket 2026-10-06): one runner, a cooldown, no overlap. */
describe('UnstuckService', () => {
    const report: UnstuckReport = { outcome: 'nothing', line: { key: 'dungeon.log.unstuck.nothing' }, detail: '' };

    it('runs nothing without a floor, and says so with null', async () => {
        const service = new UnstuckService();
        expect(service.available()).toBe(false);
        await expect(service.run(0)).resolves.toBeNull();
    });

    it('runs the registered runner once per cooldown', async () => {
        const service = new UnstuckService();
        const runner = vi.fn(() => Promise.resolve(report));
        service.register(runner);
        await expect(service.run(1_000)).resolves.toBe(report);
        expect(service.cooldownLeftMs(1_000)).toBe(BALANCE.unstuckCooldownMs);
        await expect(service.run(1_000 + BALANCE.unstuckCooldownMs - 1)).resolves.toBeNull();
        await expect(service.run(1_000 + BALANCE.unstuckCooldownMs)).resolves.toBe(report);
        expect(runner).toHaveBeenCalledTimes(2);
    });

    it('never overlaps a run still going (the resync can wait on the host)', async () => {
        const service = new UnstuckService();
        let finish!: (value: UnstuckReport) => void;
        service.register(() => new Promise(resolve => { finish = resolve; }));
        const first = service.run(0);
        expect(service.running()).toBe(true);
        await expect(service.run(BALANCE.unstuckCooldownMs * 2)).resolves.toBeNull();
        finish(report);
        await expect(first).resolves.toBe(report);
        expect(service.running()).toBe(false);
    });

    it('a scene that left takes only ITS runner down', () => {
        const service = new UnstuckService();
        const leave = service.register(() => Promise.resolve(report));
        const leaveNext = service.register(() => Promise.resolve(report));
        leave();
        expect(service.available()).toBe(true);
        leaveNext();
        expect(service.available()).toBe(false);
    });
});
