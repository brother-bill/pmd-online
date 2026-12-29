import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * The floor's own rules of the chat panel: what the channel button carries
 * while the log leaves something out, and how the log looks beside the dungeon's bar, and as one line over it
 * (`PhoneLayoutService.logOverBar`).
 *
 * It draws nothing: it is these rules, on the chat panel's own classes. They
 * are a component of their own so that the widget's stylesheet stays under
 * the 12 kB anyComponentStyle budget (angular.json), as the channel menu's
 * are, and the widget fetches it with the dungeon's HUD, so it is no part of
 * the start-up. No encapsulation, since the elements are the widget's:
 * `.chat-panel` is written twice to stand over its own rules.
 */
@Component({
    selector: 'app-chat-log-line',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            @use './chat-chrome' as *;

            /* A funnel before the channel's name, and on the corner away from
               the handles the chat lines the log leaves out. */
            .chat-panel .channel-btn {
                position: relative;
                justify-content: center;
                gap: 0.35em;
                --hud-icon-size: 1em;

                > lib-game-count {
                    position: absolute;
                    top: -0.7em;
                    left: -0.7em;
                    font-size: max(var(--pmd-hud-text-floor, 12px), 0.8em);
                }
            }

            .chat-panel .channel-btn > span {
                min-width: 0;
                margin: -0.2em 0;
                padding: 0.2em 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* On the desktop's strip a long name ends in an ellipsis before
               it runs out of the panel, and where the funnel leaves the
               log's own name no room in Spanish or Japanese, that goes. */
            .chat-panel.tabbed .channel-btn {
                max-width: calc(100% - var(--chat-strip-btn) - #{design-em(34px)});
            }

            .chat-panel.tabbed.with-handles .channel-btn {
                max-width: calc(100% - 3 * var(--chat-strip-btn) - #{design-em(32px)});
            }

            .chat-panel.tabbed .log-head {
                container-type: inline-size;
            }

            @container (width < 14em) {
                .chat-panel.chat-panel.tabbed .log-title:is(:lang(es), :lang(ja)):has(~ .channel-btn > app-hud-icon) {
                    display: none;
                }
            }

            @media (hover: none) and (pointer: coarse) {
                .chat-panel .channel-btn {
                    min-width: 44px;
                }
            }

            /* The floor's log starts as narrow as its footer allows and never
               grows into the bar's room by itself. The Resize grip widens it. */
            .chat-panel.chat-panel.dock-start.lean {
                width: calc(100% - (#{design-em(16px)} - 12px));
                min-width: min(calc(140px + 4.5em), calc(100dvw - 24px));
            }

            /* No room beside the bar: the log stands on it. Put away it is
               one line, the newest, level with the Face button; open it is
               the whole log. */
            .chat-panel.chat-panel:is(.dock-start, .dock-left).over-bar {
                --chat-box-h: calc(var(--ui-box-h, 1080px) * var(--ui-scale, 1));
                margin-bottom: calc(var(--hud-bar-block-size, 0px) - 12px + #{design-em(8px)});
                /* Open, it stops under HP and Belly, which may stand over it. */
                --chat-over-room: calc(
                    var(--chat-box-h) - var(--hud-bar-block-size, 0px) - var(--hud-pill-block-end, 0px) - #{design-em(34px)}
                );
            }

            .chat-panel.chat-panel.dock-start.over-bar {
                margin-left: 0;
                width: 100%;
            }

            .chat-panel.chat-panel.dock-start.over-bar.resting {
                min-height: min(var(--chat-dock-floor), var(--chat-over-room));
                max-height: min(var(--chat-dock-h), var(--chat-over-room));
            }

            .chat-panel.chat-panel.in-dock.dock-left.over-bar.resting {
                max-height: min(calc(var(--chat-box-h) * 0.4), var(--chat-over-room));
            }

            .chat-panel.chat-panel:is(.dock-start, .dock-left).over-bar.resting.log-folded {
                flex-direction: row;
                align-items: center;
                gap: 6px;
                min-height: 0;
                height: max(26px, #{design-em(42px)});
                padding: 0 6px 0 design-em(10px);

                .input-row,
                .log-title,
                .log-handle,
                .channel-btn {
                    display: none;
                }

                .log-head {
                    position: static;
                    order: 1;
                    display: flex;
                    flex-direction: row;
                    align-items: center;
                    gap: 6px;
                }

                .log-fold {
                    position: static;
                }

                .chat-log {
                    display: block;
                    flex: 1 1 0;
                    min-width: 0;
                    max-height: 100%;
                    overflow: hidden;
                    padding: 0;
                    scrollbar-gutter: auto;
                }

                /* The way into chat, before the arrow */
                .compact-chat {
                    order: -1;
                }

                .chat-log > :not(:last-child) {
                    display: none;
                }

                .chat-log > * {
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
            }
        `,
    ],
})
export class ChatLogLineComponent {}
