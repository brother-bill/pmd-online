import { Injectable, computed, inject, signal } from '@angular/core';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { UprightLayoutService } from './upright-layout.service';

/** The open log's panel, which the button in the touch row names as what it controls. */
export const PICTURE_LOG_ID = 'pmd-picture-log';

/**
 * The dungeon's log on a phone held upright (owner 2026-12-27): two lines on
 * the picture's foot, and open, a panel over the picture and the row of
 * buttons. One button in that row opens and closes it.
 *
 * The seam between the three that share it: the chat draws the log and says
 * whether it can open now (`live`) and what waits unread, the touch deck draws
 * the button, and the dungeon HUD's log key presses it.
 */
@Injectable({ providedIn: 'root' })
export class PictureLogService {
    private readonly upright = inject(UprightLayoutService);
    private readonly settings = inject(UiSettingsService);

    /** The log rests on the picture: a floor, on a phone held upright. */
    readonly placed = computed(() => this.upright.plan()?.place === 'floor');
    /** The row has the log's button: always there, unless the log is hidden in Settings. */
    readonly offered = computed(() => this.placed() && this.settings.chatUi() === 'show');

    /** The panel is up. It stays up while the player walks. */
    readonly open = signal(false);
    /** The log can open now: not while a scene has the screen. The chat's to say. */
    readonly live = signal(false);
    /** Chat lines not read yet, for the button. The chat's to say. */
    readonly unread = signal(0);

    /** The button, and the log key: the same press opens it and puts it away. */
    toggle(): void {
        this.open.update(open => !open && this.live());
    }
}
