import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * The floor's own rules of the chat panel: the filter on its head (All, Chat
 * or Dungeon), and how the log looks beside the dungeon's bar, and as one line over it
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

            /* What the log shows, in the place of its name. Laid out from its
               word back to its icon, so that where the head is too short for
               both the icon wraps under its foot, out of sight. A long word
               with less room still ends in an ellipsis: the button's name
               and tooltip have it whole. */
            .chat-panel.chat-panel.chat-panel .log-filter.lib-game-btn {
                --filter-h: max(24px, 1.1em);
                display: inline-flex;
                flex: 0 1 auto;
                flex-flow: row-reverse wrap;
                align-items: center;
                justify-content: center;
                column-gap: 0.35em;
                box-sizing: border-box;
                min-width: calc(2em + 2px);
                height: var(--filter-h);
                min-height: 0;
                margin-right: auto;
                padding: 0 0.5em;
                overflow: hidden;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                white-space: nowrap;
                --hud-icon-size: 1em;

                > * {
                    height: calc(var(--filter-h) - 2 * max(1px, 0.03em));
                    line-height: calc(var(--filter-h) - 2 * max(1px, 0.03em));
                }

                > app-hud-icon {
                    display: inline-flex;
                    align-items: center;
                }

                > span {
                    max-width: 100%;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
            }

            /* On the filter's corner, taking no width: the chat lines it leaves out. */
            .chat-panel.chat-panel .log-filter-count {
                position: relative;
                z-index: 1;
                flex: none;
                align-self: flex-start;
                width: 0;
                margin: 0 auto 0 calc(-1 * #{design-em(8px)});
                pointer-events: none;

                > lib-game-count {
                    position: absolute;
                    translate: -50% -60%;
                    font-size: max(var(--pmd-hud-text-floor, 12px), 0.6em);
                }
            }

            .chat-panel.chat-panel.chat-panel .log-filter.lib-game-btn:has(+ .log-filter-count) {
                margin-right: 0;
            }

            /* The desktop's strip on the top edge, in one row, so that the
               filter gives way to the channel's name and the handles. */
            .chat-panel.chat-panel.tabbed .log-head:has(.log-filter) {
                top: calc(var(--chat-strip-btn) / -2);
                gap: #{design-em(6px)};
                padding: 0 #{design-em(14px)};
                container-type: inline-size;

                > button {
                    position: static;
                    flex: none;
                }

                > .log-filter.lib-game-btn {
                    flex: 0 1 auto;
                    min-width: var(--chat-strip-btn);
                    padding: 0 0.3em;
                    font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
                    pointer-events: auto;
                }
            }

            .chat-panel.chat-panel.tabbed.with-handles .log-head:has(.log-filter) {
                padding-right: 0;
            }

            /* At the panel's narrowest a channel's name in Spanish or
               Japanese leaves the filter room for its icon alone, and in
               Japanese it is itself too long. */
            @container (width < 11em) {
                .chat-panel.chat-panel.chat-panel.tabbed .log-filter:has(~ .channel-btn):is(:lang(es), :lang(ja)) > span {
                    display: none;
                }

                .chat-panel.chat-panel.chat-panel.tabbed .log-filter ~ .channel-btn:lang(ja) {
                    display: block;
                    flex: 0 1 auto;
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
            }

            @media (hover: none) and (pointer: coarse) {
                .chat-panel.chat-panel.chat-panel .log-filter.lib-game-btn {
                    --filter-h: 44px;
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
                .log-filter,
                .log-filter-count,
                .log-handle,
                .channel-btn {
                    display: none;
                }

                .log-head {
                    position: static;
                    padding: 0;
                    container-type: normal;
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
