import { afterEach, beforeEach } from 'vitest';
import { BALANCE } from '../app/shared/config/balance.config';

/**
 * Set the switch of the Pit's order of the day (`BALANCE.pitOrder.enabled`,
 * doc 106 §8) for every test of the enclosing `describe`, and put it back
 * after each: the config is one object for every spec file in the worker.
 */
export function usePitOrder(enabled: boolean): void {
    const config: { enabled: boolean } = BALANCE.pitOrder;
    let shipped = config.enabled;
    beforeEach(() => {
        shipped = config.enabled;
        config.enabled = enabled;
    });
    afterEach(() => {
        config.enabled = shipped;
    });
}
