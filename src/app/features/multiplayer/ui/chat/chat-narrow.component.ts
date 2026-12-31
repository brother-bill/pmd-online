import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * The chat panel's own rules while the player's size holds it: no floor but
 * theirs (`chatMinWidth`), and `.narrow`, where the head and the footer are
 * down to their buttons and a line's words run on under its name.
 *
 * It draws nothing: it is these rules, on the panel's own classes, in a
 * component of their own so that the widget's stylesheet stays under the
 * 12 kB anyComponentStyle budget (angular.json), as `ChatLogLineComponent`'s
 * are. No encapsulation, since the elements are the widget's.
 */
@Component({
    selector: 'app-chat-narrow',
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            @use './chat-chrome' as *;

            /* A docked panel mid-drag: the drag holds it to the least it may be. */
            .chat-panel.chat-panel.layout-dragging {
                min-width: 0 !important;
                max-width: none !important;
            }

            .chat-panel.chat-panel.narrow {
                /* The strip runs over the whole top edge here: the lines start under it */
                padding-top: calc(var(--chat-strip-btn) / 2 + 3px);
                padding-inline: design-em(8px) design-em(4px);

                .log-title,
                .unlock-notice {
                    display: none;
                }

                .channel-btn {
                    min-width: var(--chat-strip-btn);
                    padding: 0.1em;
                }

                .chat-log {
                    padding-inline-end: 2px;
                }

                /* The name, then the words under it as they come, not two
                   columns: broken at spaces, and inside a word only where the
                   word alone is wider than the log. */
                .line {
                    display: block;
                    padding-inline: 0;
                }

                .line > * {
                    display: inline;
                    max-width: none;
                    margin: 0 0.3em 0 0;
                    overflow-wrap: break-word;
                }

                /* Quick Chat and Chat: two halves of the row, one size. The
                   font size is part of it: their padding is in em. */
                .quick-btn,
                .narrow-chat {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    flex: 1 1 0;
                    min-width: 24px;
                    min-height: max(24px, 1.2em);
                    font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                    --hud-icon-size: 1.2em;
                }
            }

            /* A finger's strip: as tall as ever, and four of them side by side. */
            @media (hover: none) and (pointer: coarse) {
                .chat-panel.chat-panel.narrow.tabbed {
                    --chat-strip-btn: 33px;
                }

                .chat-panel.chat-panel.narrow.tabbed .log-head .lib-game-btn {
                    min-width: 33px;
                    top: -22px;
                }
            }
        `,
    ],
})
export class ChatNarrowComponent {}
