import { Injectable, signal } from '@angular/core';
import type { StashLabelRow, StashLabelsStage, StashLabelsView } from '../lib/stash-labels/stash-labels';

/**
 * Nib's stash labels, if a cutscene has them up (`stash-labels.ts`): what a
 * scene's `StashLabelsStage` writes and `StashLabelsOverlayComponent` draws.
 * One panel at a time; a second `show` replaces the first in place.
 *
 * Every client plays its own copy of a story scene, so nothing here goes
 * over the wire. The district's story host (`DistrictScene.runStoryScene`)
 * takes the panel down when a scene ends, however it ends, as it does the
 * story map (`StoryMapService`).
 */
@Injectable({ providedIn: 'root' })
export class StashLabelsService implements StashLabelsStage {
    private readonly current = signal<StashLabelsView | null>(null);

    /** The panel up now, or null. */
    readonly view = this.current.asReadonly();

    show(rows: readonly StashLabelRow[], highlight: number | null = null): void {
        this.current.set({ rows, highlight: inRange(highlight, rows.length) });
    }

    /** Single out one row of the panel up (null: none). With no panel up, nothing. */
    highlight(index: number | null): void {
        this.current.update(view => (view ? { ...view, highlight: inRange(index, view.rows.length) } : null));
    }

    hide(): void {
        this.current.set(null);
    }
}

function inRange(index: number | null, length: number): number | null {
    return index !== null && Number.isInteger(index) && index >= 0 && index < length ? index : null;
}
