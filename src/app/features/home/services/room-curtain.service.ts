import { DOCUMENT, Injectable, inject } from '@angular/core';

import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The camp's half of walking through a door (owner 2026-12-26): black over
 * the whole camp, its HUD too, before the room beyond is fetched, and until
 * the camp is there again behind it. It lies under every dialog, so the
 * room, and whatever is asked meanwhile, shows over it.
 */
@Injectable({ providedIn: 'root' })
export class RoomCurtain {
    private readonly document = inject(DOCUMENT);
    private readonly ui = inject(UiSettingsService);
    private cloth: HTMLElement | null = null;

    /** All black; answers once it is. */
    async drop(): Promise<void> {
        if (this.cloth) return;
        const cloth = this.document.createElement('div');
        cloth.className = 'pmd-room-curtain';
        cloth.setAttribute('aria-hidden', 'true');
        this.cloth = cloth;
        this.document.body.append(cloth);
        await this.fade(cloth, 0, 1);
    }

    /** Up again; from then on nothing of it is left. */
    async lift(): Promise<void> {
        const { cloth } = this;
        if (!cloth) return;
        this.cloth = null;
        await this.fade(cloth, 1, 0);
        cloth.remove();
    }

    private async fade(cloth: HTMLElement, from: number, to: number): Promise<void> {
        cloth.style.opacity = String(to);
        if (this.ui.reduceMotion() || typeof cloth.animate !== 'function') return;
        // A fade cut short is still a curtain in its place.
        await cloth.animate([{ opacity: from }, { opacity: to }], { duration: BALANCE.homeRoomFadeMs, easing: 'ease-in-out' }).finished.catch(() => undefined);
    }
}
