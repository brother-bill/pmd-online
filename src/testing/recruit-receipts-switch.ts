import { afterEach, beforeEach } from 'vitest';
import { BALANCE } from '../app/shared/config/balance.config';

/**
 * Set the receipts' switch (`BALANCE.recruitReceipts`, doc 28 §3.1.16) for
 * every test of the enclosing `describe`, and put it back after each: the
 * config is one object for every spec file in the worker.
 */
export function useRecruitReceipts(enabled: boolean): void {
    const config = BALANCE as { recruitReceipts: boolean };
    let shipped = config.recruitReceipts;
    beforeEach(() => {
        shipped = config.recruitReceipts;
        config.recruitReceipts = enabled;
    });
    afterEach(() => {
        config.recruitReceipts = shipped;
    });
}
