import { Injectable, inject, signal } from '@angular/core';

import { View2dOnlyService } from './view-2d-only.service';

/**
 * The notice in the plain 2D room (owner 2026-12-21,
 * `View3dFallbackNoticeComponent`): once per visit to the house where the
 * device cannot draw 3D, until it is dismissed or the room is left. Where
 * only the camp's 3D failed this session the camp has said so, with its
 * "Try 3D again", and the room says nothing more.
 */
@Injectable({ providedIn: 'root' })
export class PlainRoomNoticeService {
    private readonly modes = inject(View2dOnlyService);
    private readonly up = signal(false);
    /** This visit to the house has had its chance to put the notice up. */
    private noticed = false;

    readonly shown = this.up.asReadonly();

    /** The player stands in a room of the house. */
    enter(): void {
        if (!this.noticed && this.modes.cannotDraw()) this.up.set(true);
        this.noticed = true;
    }

    /** Out of the room; `endVisit` out of the house, so the next walk in says it again. */
    leave(endVisit = false): void {
        this.up.set(false);
        if (endVisit) this.noticed = false;
    }

    dismiss(): void {
        this.up.set(false);
    }
}
