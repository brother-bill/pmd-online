import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { ServerNotice, ServerNoticeKind } from '@singularity/pmd-contracts';
import { LibGameNoticeComponent } from '@singularity/ngx-ui';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { ServerNoticeService } from '../../services/server-notice.service';

/** "Server restart in about N minutes", by kind, one and other. Literal keys, so `i18n-keys.spec.ts` reads each. */
const SOON_KEYS: Readonly<Record<ServerNoticeKind, { readonly one: string; readonly other: string }>> = {
    restart: { one: 'server_notice.soon.restart.one', other: 'server_notice.soon.restart.other' },
    update: { one: 'server_notice.soon.update.one', other: 'server_notice.soon.update.other' },
    maintenance: { one: 'server_notice.soon.maintenance.one', other: 'server_notice.soon.maintenance.other' },
};

/** "Server restarting now", by kind. */
const NOW_KEYS: Readonly<Record<ServerNoticeKind, string>> = {
    restart: 'server_notice.now.restart',
    update: 'server_notice.now.update',
    maintenance: 'server_notice.now.maintenance',
};

/** The line a notice says: its key and params, before or after it begins. */
export function serverNoticeLine(
    notice: ServerNotice,
    started: boolean,
    minutes: number,
): { key: string; params: { minutes: number } } {
    if (started) return { key: NOW_KEYS[notice.kind], params: { minutes } };
    const keys = SOON_KEYS[notice.kind];
    return { key: minutes === 1 ? keys.one : keys.other, params: { minutes } };
}

/**
 * The planned restart notice on screen (owner, 2026-12-03): "Server restart
 * in about 5 minutes. Your save syncs again right after.", then "Server
 * restarting now." once it begins, while `ServerNoticeService` holds it.
 *
 * ngx-ui's `lib-game-notice` in the connection banner's game look (the HUD
 * panel family), `info` tone, so it is a polite `role="status"`: announced
 * as it arrives and whenever its line changes, never moving focus. It
 * never blocks the game under it; its dismiss button (a `libGameBtn`, so
 * Tab, Enter and Space reach it and it draws the game ring) hides it for
 * this notice, and a new one comes back. A pad cannot Tab to it, and needs
 * nothing from it: the notice ends by itself.
 *
 * **Placement** is the connection banner's (a canvas sibling, ONE font size
 * magnified off `--ui-magnification`, every length `em` off it): top center
 * under the HUD row on a pointer screen, the touch deck's free band on a
 * touch one. The two share the place, so this one publishes its height
 * (`ServerNoticeService.bannerHeightPx`) and the connection banner stacks
 * clear of it; in the window itself the connection banner yields its red
 * "can't reach our servers" to this line.
 */
@Component({
    selector: 'app-server-notice-banner',
    standalone: true,
    imports: [LibGameNoticeComponent, TranslatePipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.touch]': 'touch.isTouchDevice()',
        '[class.portrait]': 'touch.isPortraitTouch()',
    },
    // data-nosnippet: a render that catches the notice never quotes it as
    // the site's search snippet (the connection banner's reason).
    template: `
        @if (line(); as line) {
        <div class="place" data-nosnippet>
            <lib-game-notice
                #box
                class="server-notice"
                tone="info"
                dismissible
                dismissLabel="server_notice.dismiss"
                [attr.data-kind]="line.kind"
                data-screen-notice-avoid
                (dismissed)="notices.dismiss()">
                <strong libGameNoticeTitle>{{ line.key | translate: line.params }}</strong>
            </lib-game-notice>
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));

                /* The connection banner's look: the dungeon HUD's panel family. */
                --lib-game-notice-bg: linear-gradient(175deg, var(--dhud-panel-top, #18306b) 0%, var(--dhud-panel-bg, #0b1633) 70%);
                --lib-game-notice-border: 1px solid var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
                --lib-game-notice-color: var(--pmd-button-text, #fff);
                --lib-game-notice-font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                --lib-game-notice-accent-info: var(--pmd-info);
            }

            .place {
                position: fixed;
                z-index: var(--pmd-z-connection);
                top: max(env(safe-area-inset-top, 0px), 3.3em);
                left: 0.5em;
                right: 0.5em;
                display: flex;
                justify-content: center;
                pointer-events: none;
            }

            :host(.touch) .place {
                top: max(env(safe-area-inset-top, 0px), var(--pmd-story-inset-top, 3.3em));
                left: max(0.5em, var(--pmd-story-inset-left, 0px));
                right: max(0.5em, var(--pmd-story-inset-right, 0px));
            }

            :host(.touch.portrait) .place {
                top: auto;
                bottom: calc(8px + max(env(safe-area-inset-bottom, 0px), var(--pmd-story-inset-bottom, 0px)));
            }

            .server-notice {
                width: min(30em, 100%);
            }
        `,
    ],
})
export class ServerNoticeBannerComponent {
    protected readonly notices = inject(ServerNoticeService);
    protected readonly touch = inject(TouchDeviceService);
    private readonly box = viewChild('box', { read: ElementRef });

    protected readonly line = computed(() => {
        const notice = this.notices.notice();
        if (!notice || !this.notices.visible()) return null;
        return { kind: notice.kind, ...serverNoticeLine(notice, this.notices.started(), this.notices.minutes()) };
    });

    constructor() {
        // The height the connection banner stacks under, kept while the box is
        // on screen and 0 once it goes.
        effect(onCleanup => {
            const element = this.box()?.nativeElement as HTMLElement | undefined;
            if (!element) return;
            const publish = () => this.notices.bannerHeightPx.set(element.getBoundingClientRect().height);
            publish();
            const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
            observer?.observe(element);
            onCleanup(() => {
                observer?.disconnect();
                this.notices.bannerHeightPx.set(0);
            });
        });
        inject(DestroyRef).onDestroy(() => this.notices.bannerHeightPx.set(0));
    }
}
