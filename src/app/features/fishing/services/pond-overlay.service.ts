import { Injectable, inject } from '@angular/core';

import { AmbienceService } from '../../../core/services/ambience/ambience.service';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';

/**
 * Whether Whiscash Pond is up, and the one way to put it up or take it down.
 *
 * The pond is a full-view, screen-space overlay rather than a CDK dialog
 * (owner playtest 2026-09-27: "it shouldn't open in a dialog; it should cover
 * the game canvas so it's in full view"). `phaser-game.component.html` mounts
 * `PondOverlayComponent` while `isOpen()`, and the Landing holds its walker
 * until `open()` resolves. The mechanics are `FullViewHost`'s, shared with
 * the 3D café.
 *
 * While it is up the lake is the place's sound (`pond-lake`, owner R21
 * point 33): its generated loop, under the owner's trickling-river track as
 * the pond's music, in place of the Landing's sea (or its harbor theme),
 * which comes back when it closes.
 */
@Injectable({ providedIn: 'root' })
export class PondOverlayService extends FullViewHost {
    private readonly ambience = inject(AmbienceService);

    override open(): Promise<void> {
        this.ambience.play('pond-lake');
        return super.open();
    }

    override close(): Promise<void> {
        this.ambience.stop('pond-lake');
        return super.close();
    }
}
