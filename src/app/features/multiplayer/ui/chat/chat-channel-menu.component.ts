import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DOCUMENT,
    inject,
    Injector,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import type { ConnectedPosition } from '@angular/cdk/overlay';
import {
    createLibOverlay,
    LibGameMenuComponent,
    type LibGameMenuOption,
    LibGameMenuRowDirective,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import type { ChatChannel } from '../../lib/chat/chat-protocol';

/**
 * The menu's id, which the channel button names in `aria-controls`. A
 * constant rather than a generated id because exactly one chat widget is
 * mounted per document (phaser-game.component.html).
 */
export const CHAT_CHANNEL_MENU_ID = 'pmd-chat-channel-menu';

/** One channel to pick: its name, and who hears a line said on it. */
export interface ChatChannelRow {
    readonly id: ChatChannel;
    readonly name: string;
    readonly who: string;
}

/** Over the button, or under it where there is no room above. */
const ABOVE_FIRST: ConnectedPosition[] = [
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
];
const BELOW_FIRST: ConnectedPosition[] = [ABOVE_FIRST[1], ABOVE_FIRST[0]];

/**
 * The chat's channel menu (doc 84 §3.1): a row per channel there is, its
 * name over the one line that says who hears it, the one in use checked and
 * under the cursor when it opens. ngx-ui's `lib-game-menu`, so the arrows
 * or the d-pad move, Enter, Space, A or a tap picks, and Escape or B leaves.
 *
 * The rows are lifted into an overlay pane at the end of <body>
 * (`createLibOverlay`), over the game and clear of the panel's own edges.
 * The widget owns the button and everything focus: this says `picked` or
 * `dismissed`, already closed, and the widget puts focus back where it was.
 * A pointer press elsewhere is the widget's too (`onAnyPointerDown`), which
 * calls `close()`: nothing is said, since the player has gone somewhere.
 *
 * It is its own component because the widget's stylesheet is held to the
 * 12 kB anyComponentStyle budget (angular.json), as `DungeonLogLineComponent` is.
 */
@Component({
    selector: 'app-chat-channel-menu',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameMenuComponent, LibGameMenuRowDirective],
    template: `
        <!-- Always there, so the pane has something to lift and the button's
             aria-controls resolves; its rows only while it is open. -->
        <div
            #panel
            class="channel-menu"
            data-screen-notice-avoid
            [id]="menuId"
            [hidden]="!isOpen()"
            (focusout)="onFocusOut($event)">
            @if (isOpen()) {
            <lib-game-menu
                [options]="options()"
                [chosenIndex]="current()"
                [(activeIndex)]="index"
                [ariaLabel]="t('story.chat.channel.label')"
                [keyboardEnabled]="!dialogs.hasOpenDialogs()"
                [gamepadEnabled]="!dialogs.hasOpenDialogs()"
                (selected)="onSelected($event)"
                (back)="overlay.close()">
                <ng-template [libGameMenuRow]="options()" let-row let-i="index">
                    <span class="row">
                        <span class="name">{{ row.label }}</span>
                        <span class="who">{{ row.description }}</span>
                    </span>
                    <!-- The check repeats aria-selected for the eye. -->
                    <span class="check">
                        @if (i === current()) {
                        <app-hud-icon name="check" />
                        }
                    </span>
                </ng-template>
            </lib-game-menu>
            }
        </div>
    `,
    styles: [
        `
            @use '../../../dungeon/ui/hud/dungeon-hud-chrome' as chrome;
            @use './chat-chrome' as *;

            :host {
                display: contents;
            }

            /*
             * Open, it stands in a CDK overlay pane outside the widget, so
             * the pane (pmd-chat-channel-pane, styles.scss) carries the
             * widget host's one magnified size and this takes the HUD body's
             * 0.72em of it; every other length is in em off that. The panel's
             * own frame and gradient, since it opens over the game as the
             * panel does. Nothing zooms the pane, so the 44px touch floor
             * below is real px.
             */
            .channel-menu {
                box-sizing: border-box;
                width: min(22em, calc(100vw - 16px));
                max-height: calc(100dvh - 16px);
                overflow-y: auto;
                padding: 0.3em;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.72em);
                line-height: 1.25;
                color: var(--dhud-text);
                @include panel-chrome;
                border-radius: design-em(chrome.$radius);
                --lib-game-menu-font-size: 1em;
                --lib-game-menu-border-width: 0;
                --lib-game-menu-item-line-height: 1.25;
                --lib-game-menu-item-padding: 0.35em 0.6em 0.35em 1.6em;
                --lib-game-menu-item-content-gap: 0.6em;
                --lib-game-menu-cursor-offset-left: 0.5em;
            }

            .channel-menu[hidden] {
                display: none;
            }

            .row {
                display: flex;
                flex-direction: column;
                gap: 0.1em;
                min-width: 0;
            }

            .name {
                color: var(--pmd-gold);
            }

            .who {
                color: var(--dhud-text);
                overflow-wrap: anywhere;
            }

            /* Its room is kept on every row, so the words wrap alike. */
            .check {
                flex: none;
                width: 1em;
                --hud-icon-size: 1em;
            }

            @media (hover: none) and (pointer: coarse) {
                .channel-menu {
                    --lib-game-menu-item-min-height: 44px;
                }
            }
        `,
    ],
})
export class ChatChannelMenuComponent {
    protected readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);
    private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

    /** The channels there are, in the order they are offered. */
    readonly rows = input.required<readonly ChatChannelRow[]>();
    /** The one in use. */
    readonly channel = input.required<ChatChannel>();
    /** Open under the button first: a phone held upright, whose game is over it. */
    readonly below = input(false);

    /** The channel to talk on. */
    readonly picked = output<ChatChannel>();
    /** Left by Escape, B or the button, nothing picked. */
    readonly dismissed = output<void>();

    protected readonly menuId = CHAT_CHANNEL_MENU_ID;
    protected readonly index = signal(0);
    protected readonly options = computed<LibGameMenuOption<ChatChannel>[]>(() =>
        this.rows().map(({ id, name, who }) => ({ label: name, description: who, value: id })),
    );
    protected readonly current = computed(() => this.rows().findIndex(({ id }) => id === this.channel()));

    private readonly open = signal(false);
    readonly isOpen = this.open.asReadonly();
    /** This close is somebody's answer already (a pick, a press elsewhere), so it is not a dismissal. */
    private answered = false;

    protected readonly overlay = createLibOverlay({
        panelClass: 'pmd-chat-channel-pane',
        // A menu, not a mini-dialog: Tab goes on to what follows the button.
        trapFocus: false,
        sequentialFocusEdges: true,
        restoreFocus: false,
        // The menu focuses its own cursor's row as it is drawn.
        initialFocus: 'none',
        closeOnOutsidePointer: false,
        onClosed: () => this.afterClose(),
    });

    /** Open against the channel button, or close as Escape does. */
    toggle(trigger: HTMLElement): void {
        if (this.open()) {
            this.overlay.close();
            return;
        }
        this.answered = false;
        this.index.set(Math.max(0, this.current()));
        this.open.set(true);
        // The rows are drawn first; the menu's own focus comes after both.
        afterNextRender(
            () => {
                if (!this.open()) return;
                const positions = this.below() ? BELOW_FIRST : ABOVE_FIRST;
                this.overlay.open({ trigger, element: this.panel().nativeElement, positions });
            },
            { injector: this.injector },
        );
    }

    /** Put it away without a word: the player, or the chat, has gone on to something else. */
    close(): void {
        this.answered = true;
        if (this.overlay.isOpen()) this.overlay.close();
        this.open.set(false);
    }

    /** Whether `node` is in the open menu. */
    contains(node: Node): boolean {
        return this.panel().nativeElement.contains(node);
    }

    protected onSelected(event: LibGameMenuSelectEvent<ChatChannel>): void {
        const channel = event.option.value;
        if (!channel) return;
        this.close();
        this.picked.emit(channel);
    }

    /** Focus gone to another control on purpose (HUD focus mode, a dialog): the menu goes too. */
    protected onFocusOut(event: FocusEvent): void {
        const to = event.relatedTarget;
        if (to instanceof Node && !this.contains(to) && this.overlay.isOpen()) this.close();
    }

    private afterClose(): void {
        this.open.set(false);
        // Tab has already moved focus on; Escape, B and the button leave it nowhere.
        const active = this.document.activeElement;
        if (!this.answered && (active === null || active === this.document.body)) this.dismissed.emit();
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
