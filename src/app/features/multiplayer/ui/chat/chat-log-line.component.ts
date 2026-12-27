import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * How the floor's log looks beside the dungeon's bar, and as one line over it
 * (`PhoneLayoutService.logOverBar`), or in its band on a tall phone held upright.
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

            /* The floor's log starts as narrow as its footer allows and never
               grows into the bar's room by itself. The Resize grip widens it. */
            .chat-panel.chat-panel.dock-start.lean {
                width: calc(100% - (#{design-em(16px)} - 12px));
                min-width: min(calc(140px + 4.5em), calc(100dvw - 24px));
            }

            @media (hover: none) and (pointer: coarse) {
                /* A floor on a tall phone held upright (upright-layout.ts):
                   the short band between the picture and the L / START / R
                   row is the log's own, so it fills it and does not fold. */
                .chat-panel.chat-panel.in-dock.fills-band {
                    --upright-band: calc(100dvh - 100vw / var(--pmd-game-aspect, 1.78) - 16px - env(safe-area-inset-bottom, 0px));
                    height: var(--pmd-touch-dock-room, var(--upright-band));
                    max-height: var(--pmd-touch-dock-room, var(--upright-band));
                }

                .chat-panel.chat-panel.fills-band .chat-log {
                    max-height: none;
                }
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
