import { Injectable, signal } from '@angular/core';
import type { StoryMapStage, StoryMapView } from '../lib/story-map/story-map';

/**
 * The map a cutscene has up, if any (`story-map.ts`): what a scene's
 * `StoryMapStage` writes and `StoryMapOverlayComponent` draws. One map at a
 * time; a second `show` replaces the first in place.
 *
 * Every client plays its own copy of a story scene (a party's guests
 * included, #583), so a guest who plays or watches the scene gets the same
 * cues on its own client and sees the same map: nothing here goes over the
 * wire. The district's story host (`DistrictScene.runStoryScene`) takes the
 * map down when a scene ends, however it ends.
 */
@Injectable({ providedIn: 'root' })
export class StoryMapService implements StoryMapStage {
    private readonly current = signal<StoryMapView | null>(null);

    /** The view up now, or null. */
    readonly view = this.current.asReadonly();

    show(view: StoryMapView): void {
        this.current.set(view);
    }

    hide(): void {
        this.current.set(null);
    }
}
