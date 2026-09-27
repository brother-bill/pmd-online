import { Injectable } from '@angular/core';

import { FullViewHost } from '../full-view/full-view-host';

/**
 * Whether the 3D café is up, and the one way to put it up or take it down.
 *
 * Owner playtest 2026-09-27: "the entire 3D game is in a dialog again. It
 * should cover the canvas as part of the game." So the café is a full-view
 * overlay like Whiscash Pond's lake — the same `FullViewHost` and the same
 * `FullViewComponent` chrome — mounted by `phaser-game.component.html` while
 * `isOpen()`. The Guild Grounds holds its walker until `open()` resolves,
 * which is after the view has disposed its renderer and woken Phaser.
 */
@Injectable({ providedIn: 'root' })
export class Cafe3dOverlayService extends FullViewHost {}
