import { ChangeDetectionStrategy, Component, ViewEncapsulation, input, output } from '@angular/core';
import { LibGameButtonDirective, LibGameCountComponent } from '@singularity/ngx-ui';

/**
 * The dungeon's log at rest on a phone (owner 2026-12-27): its newest two
 * lines on a see-through strip. Upright it is at the picture's foot, right
 * over the dungeon's bar; on its side it is under HP and Belly, from the party
 * panel to the requests. The whole strip is one button, which opens the log;
 * it takes no other tap.
 *
 * Only how the log RESTS there. How it looks open is
 * `chat-log-sheet.component.ts`'s, and the two are separate on purpose, so
 * that either can change alone.
 *
 * The lines are the widget's, projected, one row each: a longer one ends in an
 * ellipsis, and is whole in the open log. No encapsulation for that reason.
 */
@Component({
    selector: 'app-chat-log-strip',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    imports: [LibGameButtonDirective, LibGameCountComponent],
    host: { class: 'log-strip', 'data-hud-group': 'log', 'data-screen-notice-avoid': '' },
    template: `
        <div class="log-strip-lines" id="pmd-log-strip-lines"><ng-content /></div>
        <button
            #button
            type="button"
            libGameBtn variant="secondary"
            class="log-strip-open"
            data-hud-entry
            aria-expanded="false"
            aria-describedby="pmd-log-strip-lines"
            [attr.aria-label]="label()"
            (click)="opened.emit(from(button))"></button>
        @if (unread() > 0) {
        <lib-game-count class="log-strip-unread" [count]="unread()" />
        }
    `,
    styles: [
        `
            .log-strip {
                position: absolute;
                right: -4px;
                bottom: calc(var(--hud-dock-over-bar, 0px) + 4px);
                left: -4px;
                box-sizing: border-box;
                padding: 4px 6px;
                border-radius: 6px;
                background: var(--dhud-log-bg);
                color: var(--dhud-text);
                line-height: 1.15;
                pointer-events: auto;
            }

            .log-strip-lines > * {
                margin: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .log-strip-open.lib-game-btn {
                position: absolute;
                inset: 0;
                min-height: 0;
                padding: 0;
                border: 0;
                border-radius: inherit;
                --lib-game-btn-bg: transparent;
                --lib-game-btn-bg-hover: transparent;
                --lib-game-btn-bg-active: rgba(255, 255, 255, 0.12);
            }

            .log-strip-unread {
                position: absolute;
                top: -0.5em;
                right: 4px;
                pointer-events: none;
            }

            @media (orientation: landscape) {
                .log-strip {
                    position: fixed;
                    top: calc(var(--hud-pill-block-end, 30px) + 6px);
                    right: auto;
                    bottom: auto;
                    left: calc(var(--hud-party-inline-end, 60px) + 8px);
                    width: calc(100vw - var(--hud-party-inline-end, 60px) - var(--hud-side-log-end, 50vw) - 16px);
                    min-width: 9em;
                    max-width: 30em;
                }
            }

            /* The quick wheels stand over the picture: nothing under them. */
            .log-strip.under-wheel {
                visibility: hidden;
            }
        `,
    ],
})
export class ChatLogStripComponent {
    readonly label = input.required<string>();
    /** Chat lines the strip leaves out, with no button in the touch row to count them. */
    readonly unread = input(0);
    /** Pressed: true when focus was on the strip (a key or a pad), so it goes on into the open log. */
    readonly opened = output<boolean>();

    protected from(button: HTMLButtonElement): boolean {
        return button.ownerDocument.activeElement === button;
    }
}
