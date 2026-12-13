import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

/**
 * The help dialog's id, which the info button names in `aria-controls`. A
 * constant rather than a generated id because exactly one chat widget is
 * mounted per document (phaser-game.component.html).
 */
export const CHAT_HELP_ID = 'pmd-chat-help';
const CHAT_HELP_TITLE_ID = 'pmd-chat-help-title';

/**
 * `aria-describedby` target for the solo state's field: the one line saying
 * a solo send is heard by nobody else. It is this dialog's line, and the
 * dialog stays in the DOM while shut, so the reference always resolves.
 */
export const CHAT_NO_PARTY_REASON_ID = 'pmd-chat-no-party-reason';

/** Who hears a line said now: `ChatWidgetComponent.reach`. */
export type ChatReach = 'solo' | 'world' | 'party' | 'worldParty';

/**
 * The chat's help (owner playtest 2026-11-14), a small non-modal dialog
 * behind the footer's info button: what used to be the always-on key hint
 * line and the "Chat help" disclosure.
 *
 * The chat widget owns everything about opening it: the info button, the
 * `[hidden]` it sets on this host while shut, and the overlay
 * (`createLibOverlay`) that lifts this host into a pane at the end of
 * <body> when it opens, which gives it Esc, click-away and focus return to
 * the info button. This component is only the dialog's content and look. It
 * is its own component because the widget's stylesheet is held to the 12 kB
 * anyComponentStyle budget (angular.json), as `DungeonLogLineComponent` is.
 */
@Component({
    selector: 'app-chat-help',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    host: {
        role: 'dialog',
        tabindex: '-1',
        'data-lib-focus-target': '',
        'data-screen-notice-avoid': '',
        '[id]': 'helpId',
        '[attr.aria-labelledby]': 'titleId',
    },
    template: `
        <h3 class="help-title" [id]="titleId">{{ t('story.chat.help') }}</h3>
        <p class="notice hint-row">{{ hint() }}</p>
        <p class="notice">{{ t('story.chat.sessionNotice') }}</p>
        @if (alone()) {
        @if (reach() === 'world') {
        <p class="notice">{{ t(worldNoticeKey()) }}</p>
        } @else {
        <p class="notice" [attr.id]="noPartyReasonId">
            {{ t('story.chat.soloHint') }}
        </p>
        }
        @if (canStartParty()) {
        <button
            type="button"
            libGameBtn variant="secondary" class="start-party"
            (click)="startParty.emit()">
            {{ t('story.chat.startParty') }}
        </button>
        }
        }
        @if (canResetLayout()) {
        <!-- The panel's own way back to its corner (#6128 item 4),
             beside Settings → Chat's row. -->
        <button
            type="button"
            libGameBtn variant="secondary" class="layout-reset"
            (click)="resetLayout.emit()">
            {{ t('story.chat.layout.reset') }}
        </button>
        }
        <button
            type="button"
            libGameBtn variant="secondary" class="help-close"
            (click)="dismiss.emit()">
            {{ t('dialog_frame.close') }}
        </button>
    `,
    styles: [
        `
            @use '../../../dungeon/ui/hud/dungeon-hud-chrome' as chrome;
            @use './chat-chrome' as *;

            /*
             * Shut, it is a hidden child of the chat panel. Open, it is
             * lifted into a CDK overlay pane at the end of <body>, outside
             * the widget, so the pane (pmd-chat-help-pane, styles.scss)
             * carries the widget host's one magnified size, and the dialog
             * takes the HUD body's 0.72em of it and states the chrome's 1.25
             * line box itself; every other length is in em off that. The
             * panel's own frame and gradient, since it opens over the game as
             * the panel does. The pane is screen space and nothing zooms it,
             * so the 44px touch floors below are real px.
             */
            :host {
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 0.4em;
                width: min(22em, calc(100vw - 16px));
                max-height: min(26em, calc(100dvh - 16px));
                overflow-y: auto;
                padding: 0.6em 0.75em 0.7em;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
                line-height: 1.25;
                color: var(--dhud-text);
                @include panel-chrome;
                border-radius: design-em(chrome.$radius);
            }

            :host([hidden]) {
                display: none;
            }

            .help-title {
                margin: 0;
                font-size: 1em;
                font-weight: normal;
                color: var(--dhud-header-text);
                letter-spacing: 0.04em;
                text-transform: uppercase;
            }

            /* The help's copy reads at the dialog's own size, not the
               panel's smaller notice size: it is the whole of the dialog. */
            .notice {
                margin: 0;
                color: var(--dhud-text-dim);
            }

            /* The shortcut is the thing a player has to be TOLD once; give it
               the gold so it doesn't sink into the session notice beside it. */
            .hint-row {
                color: var(--pmd-gold);
            }

            /* The global .lib-game-btn is authored in real px (padding
               6px 16px) for a pane that magnifies it with 'zoom'. Nothing
               magnifies it here, so the buttons restate their box in em,
               the chat panel's own (hud-dock.component.spec.ts holds them
               to the dock's). */
            :host .lib-game-btn {
                padding: 0.3em 0.7em;
                border-radius: 0.25em;
                border-width: max(1px, 0.03em);
                font-size: 1em;
            }

            .help-close.lib-game-btn {
                align-self: flex-end;
            }

            /* A finger's targets: 44 CSS px tall on a touch screen, as
               every control in the panel is. */
            @media (hover: none) and (pointer: coarse) {
                :host .lib-game-btn {
                    min-height: 44px;
                }
            }
        `,
    ],
})
export class ChatHelpComponent {
    /** The key hint line: `ChatWidgetComponent.hintText`. */
    readonly hint = input.required<string>();
    readonly reach = input.required<ChatReach>();
    /** The world's notice, plain or Town Talk's (`ChatWidgetComponent.worldNoticeKey`). */
    readonly worldNoticeKey = input.required<string>();
    /** Start a party is offered off a floor only. */
    readonly canStartParty = input(false);
    /** The panel was moved or resized, and may go back to its corner. */
    readonly canResetLayout = input(false);

    readonly startParty = output<void>();
    readonly resetLayout = output<void>();
    /** The Close button; the widget shuts the overlay and returns focus. */
    readonly dismiss = output<void>();

    protected readonly helpId = CHAT_HELP_ID;
    protected readonly titleId = CHAT_HELP_TITLE_ID;
    protected readonly noPartyReasonId = CHAT_NO_PARTY_REASON_ID;

    /** Nobody in a party hears a line: the solo or world notice, and Start a party. */
    protected readonly alone = computed(() => this.reach() === 'solo' || this.reach() === 'world');

    private readonly trans = inject(TranslationService);

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
