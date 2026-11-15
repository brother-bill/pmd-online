import { Injectable } from '@angular/core';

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
 */
@Injectable({ providedIn: 'root' })
export class PondOverlayService extends FullViewHost {}
