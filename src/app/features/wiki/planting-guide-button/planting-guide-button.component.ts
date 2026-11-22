import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PlantingGuideService } from '../../home/services/planting-guide.service';

/**
 * The flowers page's "Open the planting guide" (#4607), in the in-game
 * Journal only: the guide is a game dialog, and the public /wiki has no game
 * behind it. Its own component so that only the Journal ever builds
 * `PlantingGuideService` (and the garden and save services under it); the
 * public reader never renders this, so it never injects them.
 *
 * The guide opens over the Journal. Its "Read more in the Wiki" closes the
 * guide and asks for the Journal, which is already open, so the player is
 * back on the page they came from.
 */
@Component({
    selector: 'app-wiki-planting-guide-button',
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<button type="button" libGameBtn variant="secondary" (click)="open()">{{ label() }}</button>`,
})
export class WikiPlantingGuideButtonComponent {
    /** The visible label, from the page's content (`wiki.content.ts`). */
    readonly label = input.required<string>();
    private readonly guide = inject(PlantingGuideService);

    open(): void {
        this.guide.show();
    }
}
