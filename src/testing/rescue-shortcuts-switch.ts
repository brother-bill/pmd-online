import { afterEach, beforeEach } from 'vitest';
import { BALANCE } from '../app/shared/config/balance.config';

/**
 * Set the shortcuts' switch (`BALANCE.rescueShortcuts.enabled`, doc 105) for
 * every test of the enclosing `describe`, and put it back after each: the
 * config is one object for every spec file in the worker.
 */
export function useRescueShortcuts(enabled: boolean): void {
    const config = BALANCE.rescueShortcuts as { enabled: boolean };
    let shipped = config.enabled;
    beforeEach(() => {
        shipped = config.enabled;
        config.enabled = enabled;
    });
    afterEach(() => {
        config.enabled = shipped;
    });
}
