import { InjectionToken } from '@angular/core';

/**
 * The handbook's door, as a scene or a menu knows it: open it at a section
 * or on a move, over the live scene.
 *
 * The handbook is the wiki feature, which says what this is
 * (`provideHandbook()` in `app.config.ts`). Without it nothing opens.
 *
 * Both promises settle once the reader has closed.
 */
export interface Handbook {
    /** Canonical wiki section ID, e.g. multiplayer, battle, floors or recruitment. */
    openJournal(section?: string): Promise<void>;
    /** The Moves section with this move open in its list, by the move's name ("Flamethrower"). */
    openMove(move: string): Promise<void>;
}

export const HANDBOOK = new InjectionToken<Handbook>('HANDBOOK', {
    providedIn: 'root',
    factory: () => ({ openJournal: () => Promise.resolve(), openMove: () => Promise.resolve() }),
});
