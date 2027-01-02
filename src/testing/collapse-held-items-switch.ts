import { afterEach, beforeEach } from 'vitest';
import { BALANCE } from '../app/shared/config/balance.config';

/**
 * Set whether a collapse takes held items (`BALANCE.collapseTakesHeldItems`,
 * owner 2027-01-02) for every test of the enclosing `describe`, and put it
 * back after each: the config is one object for every spec file in the worker.
 */
export function useCollapseHeldItems(enabled: boolean): void {
    const config = BALANCE as { collapseTakesHeldItems: boolean };
    let shipped = config.collapseTakesHeldItems;
    beforeEach(() => {
        shipped = config.collapseTakesHeldItems;
        config.collapseTakesHeldItems = enabled;
    });
    afterEach(() => {
        config.collapseTakesHeldItems = shipped;
    });
}
