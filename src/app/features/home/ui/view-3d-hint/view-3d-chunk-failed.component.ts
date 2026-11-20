import { ChangeDetectionStrategy, Component, afterNextRender, output } from '@angular/core';

/**
 * What a 3D host's `@defer` `@error` block renders: nothing on screen, and
 * one `failed` once it is in the page, so the host can hand its walk
 * service the failure (`fail('chunk')`) and the 2D view takes over by
 * itself. The lazy 3D chunk did not download (offline, a stale deploy's
 * 404), and a template block has no event of its own to say so.
 *
 * After the render, not in the constructor: the walk service closes the
 * view in answer, which would rewrite the very block being created.
 */
@Component({
    selector: 'app-view-3d-chunk-failed',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '',
    styles: [':host { display: none; }'],
})
export class View3dChunkFailedComponent {
    readonly failed = output<void>();

    constructor() {
        afterNextRender(() => this.failed.emit());
    }
}
