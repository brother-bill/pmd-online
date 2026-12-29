import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * How the dungeon's log looks OPEN on a phone (owner 2026-12-27). Upright:
 * a see-through panel over the lower part of the picture and the row of
 * buttons, down to the stick and the face buttons, which stay free, so the
 * player walks with it open. The transcript, the chat field under it (Quick
 * Chat beside it is its icon alone, so the field has the width), and at the
 * foot, in the row's own place, the channel beside the log's button, which the
 * touch deck keeps drawing over the panel (`.pill.log.open`). L, !, START and R
 * are under it, and out of reach until it closes (`coveredControls`). On its
 * side: from under HP and Belly down to the dungeon's bar, between the stick
 * and the face buttons, and at the top while the player writes, where a phone's
 * own keyboard does not reach.
 *
 * Only rules, on the chat panel's own classes, as `ChatLogLineComponent`'s are
 * and for its reasons. How the log RESTS is `chat-log-strip.component.ts`'s.
 */
@Component({
    selector: 'app-chat-log-sheet',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            .chat-panel.chat-panel.over-picture {
                /* The open size, all of it: how many lines of the log. */
                --log-sheet-lines: 7;
                /* From the screen's foot to the stick; with the touch buttons
                   hidden, to the dungeon's bar. */
                --log-sheet-foot: var(
                    --pmd-touch-thumb-room,
                    calc(var(--hud-bar-block-size, 0px) + 4px + env(safe-area-inset-bottom, 0px))
                );
                /* Never past this much of the screen, so the leader stays in sight. */
                --log-sheet-room: calc((100dvh - var(--log-sheet-foot)) * 0.62);
                position: fixed;
                top: auto;
                right: 4px;
                bottom: var(--log-sheet-foot);
                left: 4px;
                width: auto;
                min-width: 0;
                max-width: none;
                height: min(calc(var(--log-sheet-lines) * 1.21em + 128px), var(--log-sheet-room));
                max-height: none;
                padding: 6px 8px 0;
                gap: 6px;
                overflow: hidden;
                background: var(--dhud-log-bg);
                box-shadow: none;
            }

            /* A finger scrolls it, and only it: not the page, at either end. */
            .chat-panel.chat-panel.over-picture .chat-log {
                flex: 1 1 0;
                min-height: 0;
                max-height: none;
                touch-action: pan-y;
                overscroll-behavior: contain;
            }

            .chat-panel.chat-panel.over-picture .input-row {
                padding-top: 6px;
            }

            /* The touch row's place: its 44px, and what it stands over the
               thumbs, whether or not there is a channel button to fill it. */
            .chat-panel.chat-panel.over-picture .log-head {
                order: 1;
                box-sizing: border-box;
                min-height: 57px;
                padding-bottom: 13px;
            }

            /* No word for the log (owner 2026-12-27): its button is beside it,
               and another channel has its name on the channel button. */
            .chat-panel.chat-panel.over-picture .log-title {
                visibility: hidden;
            }

            .chat-panel.chat-panel.over-picture .channel-btn {
                margin-left: 0;
            }

            /* The game's own keyboard needs its rows: up to the screen's top. */
            .chat-panel.chat-panel.over-picture.with-keyboard {
                height: auto;
                max-height: calc(100dvh - var(--log-sheet-foot) - 8px - env(safe-area-inset-top, 0px));
                overflow-y: auto;
            }

            @media (orientation: landscape) {
                .chat-panel.chat-panel.over-picture {
                    top: calc(var(--hud-pill-block-end, 30px) + 6px);
                    right: calc(var(--pmd-touch-bar-right, 24vw));
                    bottom: calc(var(--hud-bar-block-size, 60px) + 4px);
                    left: max(var(--pmd-touch-bar-left, 0px), calc(var(--hud-party-inline-end, 60px) + 8px));
                    height: auto;
                    display: grid;
                    grid-template-columns: minmax(0, 1fr) auto;
                    grid-template-rows: minmax(0, 1fr) auto;
                    padding: 6px;
                }

                .chat-panel.chat-panel.over-picture > * {
                    grid-column: 1 / -1;
                }

                .chat-panel.chat-panel.over-picture > .input-row {
                    grid-area: 2 / 1;
                    min-width: 0;
                    padding-top: 0;
                }

                .chat-panel.chat-panel.over-picture > .log-head {
                    grid-area: 2 / 2;
                    min-height: 0;
                    padding: 0;
                }

                .chat-panel.chat-panel.over-picture .log-title {
                    display: none;
                }

                .chat-panel.chat-panel.over-picture:not(.resting) {
                    top: calc(4px + env(safe-area-inset-top, 0px));
                    bottom: auto;
                    height: 50dvh;
                }

                .chat-panel.chat-panel.over-picture.with-keyboard {
                    height: auto;
                    max-height: calc(100dvh - 8px);
                }
            }
        `,
    ],
})
export class ChatLogSheetComponent {}
