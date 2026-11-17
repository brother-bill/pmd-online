import { InjectionToken } from '@angular/core';

/**
 * The handbook's door, as a scene or a menu knows it: open it at a section,
 * over the live scene.
 *
 * The handbook is the wiki feature, which says what this is
 * (`provideHandbook()` in `app.config.ts`). Without it nothing opens.
 */
export interface Handbook {
    /** Canonical wiki section ID, e.g. multiplayer, battle, floors or recruitment. */
    openJournal(section?: string): Promise<void>;
}

export const HANDBOOK = new InjectionToken<Handbook>('HANDBOOK', {
    providedIn: 'root',
    factory: () => ({ openJournal: () => Promise.resolve() }),
});
