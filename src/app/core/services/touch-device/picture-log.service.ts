import { MediaMatcher } from '@angular/cdk/layout';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { trackMediaQuery } from '../../../shared/components/hover-detail/pmd-pointer-media.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../shared/config/ui-scale.config';
import { Scenes } from '../../../shared/enums/scenes';
import { SceneService } from '../scene/scene.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { TouchDeviceService } from './touch-device.service';
import { UprightLayoutService } from './upright-layout.service';

/** The open log's panel, which the button in the touch row names as what it controls. */
export const PICTURE_LOG_ID = 'pmd-picture-log';

/**
 * The dungeon's log on a phone (owner 2026-12-27): two lines on the picture,
 * and open, a panel over it. One button of the touch deck opens and closes it.
 * Upright the lines are at the picture's foot; on its side, under HP and Belly.
 *
 * The seam between the three that share it: the chat draws the log and says
 * whether it can open now (`live`) and what waits unread, the touch deck draws
 * the button, and the dungeon HUD's log key presses it.
 */
@Injectable({ providedIn: 'root' })
export class PictureLogService {
    private readonly upright = inject(UprightLayoutService);
    private readonly settings = inject(UiSettingsService);
    private readonly touch = inject(TouchDeviceService);
    private readonly scenes = inject(SceneService);
    private readonly phone = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_PHONE_LAYOUT_QUERY);

    /** A floor, on a phone on its side. */
    readonly onSide = computed(
        () =>
            this.touch.isTouchDevice() &&
            !this.touch.isPortraitTouch() &&
            this.phone() &&
            this.scenes.currentScene()?.scene?.key === Scenes.Dungeon,
    );

    /** The log rests on the picture: a floor, on a phone. */
    readonly placed = computed(() => this.onSide() || this.upright.plan()?.place === 'floor');
    /**
     * Hidden in Settings: nothing rests on the picture, and the button still
     * opens the panel until it is put away again (owner 2026-12-29).
     */
    readonly onCall = computed(() => this.placed() && this.settings.chatUi() === 'hide');
    /** The deck has the log's button: on every floor of a phone, whatever Settings says. */
    readonly offered = this.placed;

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
