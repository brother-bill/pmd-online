import { InjectionToken } from '@angular/core';

import type { DevToolToggle } from './dev-tool-toggles';

/**
 * What a scene or a menu asks the developer tools: may this player use
 * them, is a switch on, open the hub.
 *
 * The tools are a feature of their own (`features/dev-tools`), which says
 * what this is (`provideDevTools()` in `app.config.ts`). Without it there
 * are no developer tools: nothing is allowed, every switch is off.
 */
export interface DevTools {
    canUseDevTools(): boolean;
    isOn(id: DevToolToggle): boolean;
    /** Flips a switch and answers its new state; `false` when not allowed. */
    flipToggle(id: DevToolToggle): boolean;
    /** Opens the hub; `false` when the tools are not allowed. */
    openHub(): boolean;
}

export const DEV_TOOLS = new InjectionToken<DevTools>('DEV_TOOLS', {
    providedIn: 'root',
    factory: () => ({ canUseDevTools: () => false, isOn: () => false, flipToggle: () => false, openHub: () => false }),
});
