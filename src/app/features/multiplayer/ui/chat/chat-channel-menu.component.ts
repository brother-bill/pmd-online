import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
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
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import type { ChatLogFilter } from '../../../../core/services/ui-settings/ui-settings.service';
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

/** One thing a floor's log can show. */
export interface ChatFilterRow {
    readonly id: ChatLogFilter;
    readonly name: string;
}

/** The menu's two lists: who the player talks to, and what the log shows. */
type Group = 'channel' | 'filter';

/** Between the menu and what it stands clear of, and from the screen's edge. */
const GAP_PX = 6;
const EDGE_PX = 8;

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
 * On a dungeon floor it has a second list, what the log shows (owner
 * 2026-12-29: two buttons, "Chat" beside "Town chat", were confusing). Each is
 * a listbox with a name and a choice of its own. One cursor runs through both:
 * past the end of one, the arrows and the d-pad go on into the other, and
 * Tab goes from list to list. There it also stands clear of the field, so a
 * half-typed line stays in sight (`keepClear`), and on a screen as short as a phone on its
 * side the two lists are side by side.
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
            [class.two]="filters().length > 0 && rows().length > 0"
            [attr.role]="filters().length > 0 ? 'dialog' : null"
            [attr.aria-label]="filters().length > 0 ? t('story.chat.dungeonTitle') : null"
            [hidden]="!isOpen()"
            (focusout)="onFocusOut($event)">
            @if (isOpen()) {
            @if (rows().length > 0) {
            <div class="group">
            @if (filters().length > 0) {
            <!-- The list's own name, for the eye. -->
            <p class="heading" aria-hidden="true">{{ t('story.chat.channel.label') }}</p>
            }
            <lib-game-menu
                [options]="options()"
                [chosenIndex]="current()"
                [activeIndex]="at('channel')"
                (activeIndexChange)="cursor.set({ group: 'channel', index: $event })"
                [ariaLabel]="t('story.chat.channel.label')"
                [autoFocus]="cursor().group === 'channel'"
                [keyboardEnabled]="!covered() && cursor().group === 'channel'"
                [gamepadEnabled]="!covered() && cursor().group === 'channel'"
                (selected)="onSelected($event)"
                (back)="overlay.close()">
                <ng-template [libGameMenuRow]="options()" let-row let-i="index">
                    <span class="row">
                        <span class="name">{{ row.label }}</span>
                        <!-- The check repeats aria-selected for the eye. -->
                        @if (i === current()) {
                        <app-hud-icon class="check" name="check" />
                        }
                        <span class="who">{{ row.description }}</span>
                    </span>
                </ng-template>
            </lib-game-menu>
            </div>
            }
            @if (filters().length > 0) {
            <div class="group">
            <p class="heading" aria-hidden="true">{{ t('story.chat.filter.title') }}</p>
            <lib-game-menu
                [options]="filterOptions()"
                [chosenIndex]="currentFilter()"
                [activeIndex]="at('filter')"
                (activeIndexChange)="cursor.set({ group: 'filter', index: $event })"
                [ariaLabel]="t('story.chat.filter.title')"
                [autoFocus]="cursor().group === 'filter'"
                [keyboardEnabled]="!covered() && cursor().group === 'filter'"
                [gamepadEnabled]="!covered() && cursor().group === 'filter'"
                (selected)="onFilterSelected($event)"
                (back)="overlay.close()">
                <ng-template [libGameMenuRow]="filterOptions()" let-row let-i="index">
                    <span class="row">
                        <span class="shown">{{ row.label }}</span>
                        @if (i === currentFilter()) {
                        <app-hud-icon class="check" name="check" />
                        }
                    </span>
                </ng-template>
            </lib-game-menu>
            </div>
            }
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
                --lib-game-menu-cursor-offset-left: 0.5em;
            }

            .channel-menu[hidden] {
                display: none;
            }

            /* The check ends the name's line, so the words under it have the
               row's whole width. */
            .row {
                flex: 1;
                display: grid;
                grid-template-columns: 1fr auto;
                row-gap: 0.1em;
                min-width: 0;
            }

            .name {
                color: var(--pmd-gold);
            }

            .who {
                grid-column: 1 / -1;
                color: var(--dhud-text);
                overflow-wrap: anywhere;
            }

            .check {
                --hud-icon-size: 1em;
            }

            .heading {
                margin: 0;
                padding: 0.1em 0.6em 0;
                color: var(--dhud-header-text);
            }

            .two > .group + .group {
                margin-top: 0.15em;
                padding-top: 0.15em;
                border-top: 1px solid var(--dhud-frame-soft);
            }

            /* A phone on its side: beside each other, the line between them. */
            @media (max-height: 500px) {
                .channel-menu.two {
                    display: grid;
                    grid-template-columns: 3fr 2fr;
                    width: min(34em, calc(100vw - 16px));

                    > .group + .group {
                        margin: 0 0 0 0.3em;
                        padding: 0 0 0 0.3em;
                        border-top: 0;
                        border-left: 1px solid var(--dhud-frame-soft);
                    }
                }

                .channel-menu.two[hidden] {
                    display: none;
                }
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
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);
    private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

    /** Something over the chat has the keys and the pad (the widget's `covered`). */
    readonly covered = input(false);
    /** The channels there are, in the order they are offered. */
    readonly rows = input.required<readonly ChatChannelRow[]>();
    /** The one in use; null with nobody to talk to. */
    readonly channel = input.required<ChatChannel | null>();
    /** What a floor's log can show; empty anywhere else. */
    readonly filters = input<readonly ChatFilterRow[]>([]);
    /** What it shows. */
    readonly filter = input<ChatLogFilter>('all');
    /** Open under the button first: a phone held upright, whose game is over it. */
    readonly below = input(false);

    /** The channel to talk on. */
    readonly picked = output<ChatChannel>();
    /** What the log is to show. */
    readonly filterPicked = output<ChatLogFilter>();
    /** Left by Escape, B or the button, nothing picked. */
    readonly dismissed = output<void>();

    protected readonly menuId = CHAT_CHANNEL_MENU_ID;
    /** The next look at where the button is, while `keepClear` runs. */
    private frame = 0;
    /** The one cursor of the two lists. */
    protected readonly cursor = signal<{ readonly group: Group; readonly index: number }>({ group: 'channel', index: 0 });
    protected readonly options = computed<LibGameMenuOption<ChatChannel>[]>(() =>
        this.rows().map(({ id, name, who }) => ({ label: name, description: who, value: id })),
    );
    protected readonly current = computed(() => this.rows().findIndex(({ id }) => id === this.channel()));
    protected readonly filterOptions = computed<LibGameMenuOption<ChatLogFilter>[]>(() =>
        this.filters().map(({ id, name }) => ({ label: name, value: id })),
    );
    protected readonly currentFilter = computed(() => this.filters().findIndex(({ id }) => id === this.filter()));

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

    constructor() {
        // Before the lists' own listeners, which step inside one list. The
        // d-pad and WASD come through here too, as the arrows they stand for.
        afterNextRender(() => this.panel().nativeElement.addEventListener('keydown', event => this.crossOver(event), true));
        inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
    }

    /** The cursor's row in `group`, or -1 while it is in the other one: a list with no cursor. */
    protected at(group: Group): number {
        const cursor = this.cursor();
        return cursor.group === group ? cursor.index : -1;
    }

    /** An arrow past the end of one list goes on into the other. */
    private crossOver(event: KeyboardEvent): void {
        if (this.rows().length === 0 || this.filters().length === 0 || this.covered()) return;
        if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.ctrlKey || event.metaKey || event.altKey) return;
        const { group, index } = this.cursor();
        const down = event.key === 'ArrowDown';
        const last = (of: Group) => (of === 'channel' ? this.rows() : this.filters()).length - 1;
        if (index !== (down ? last(group) : 0)) return;
        event.preventDefault();
        event.stopPropagation();
        const other: Group = group === 'channel' ? 'filter' : 'channel';
        this.cursor.set({ group: other, index: down ? 0 : last(other) });
    }

    /**
     * Stand clear of the button and of `field` both, on the side asked for
     * first when the menu fits there, else on the roomier one, no taller than
     * its room; and again whenever the panel under it moves, as a phone's
     * does when the field gives up focus. `position` is the pane's own.
     */
    private keepClear(trigger: HTMLElement, field: HTMLElement, position: ConnectedPosition): void {
        const menu = this.panel().nativeElement;
        let last = '';
        const place = () => {
            this.frame = requestAnimationFrame(place);
            const [button, row] = [trigger.getBoundingClientRect(), field.getBoundingClientRect()];
            const now = [button.left, button.top, button.bottom, row.top, row.bottom, window.innerWidth, window.innerHeight].join();
            if (now === last) return;
            last = now;
            const top = Math.min(button.top, row.top) - GAP_PX;
            const bottom = Math.max(button.bottom, row.bottom) + GAP_PX;
            const above = { room: top - EDGE_PX, position: { ...ABOVE_FIRST[0], offsetY: top - button.top } };
            const below = { room: window.innerHeight - bottom - EDGE_PX, position: { ...ABOVE_FIRST[1], offsetY: bottom - button.bottom } };
            const [first, second] = this.below() ? [below, above] : [above, below];
            menu.style.maxHeight = '';
            const side = menu.offsetHeight <= first.room || first.room >= second.room ? first : second;
            menu.style.maxHeight = `${Math.max(0, side.room)}px`;
            Object.assign(position, side.position);
            this.overlay.updatePosition();
        };
        place();
    }

    /** Open against the channel button, clear of `field` where one is given, or close as Escape does. */
    toggle(trigger: HTMLElement, field?: HTMLElement | null): void {
        if (this.open()) {
            this.overlay.close();
            return;
        }
        this.answered = false;
        const group: Group = this.rows().length > 0 ? 'channel' : 'filter';
        this.cursor.set({ group, index: Math.max(0, group === 'channel' ? this.current() : this.currentFilter()) });
        this.open.set(true);
        // The rows are drawn first; the menu's own focus comes after both.
        afterNextRender(
            () => {
                if (!this.open()) return;
                const positions = this.below() ? BELOW_FIRST : ABOVE_FIRST;
                const element = this.panel().nativeElement;
                if (!field) return this.overlay.open({ trigger, element, positions });
                const position = { ...positions[0] };
                this.overlay.open({ trigger, element, positions: [position] });
                this.keepClear(trigger, field, position);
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

    protected onFilterSelected(event: LibGameMenuSelectEvent<ChatLogFilter>): void {
        const filter = event.option.value;
        if (!filter) return;
        this.close();
        this.filterPicked.emit(filter);
    }

    /** Focus gone to another control on purpose (HUD focus mode, a dialog): the menu goes too. */
    protected onFocusOut(event: FocusEvent): void {
        const to = event.relatedTarget;
        if (to instanceof Node && !this.contains(to) && this.overlay.isOpen()) this.close();
    }

    private afterClose(): void {
        this.open.set(false);
        cancelAnimationFrame(this.frame);
        this.panel().nativeElement.style.maxHeight = '';
        // Tab has already moved focus on; Escape, B and the button leave it nowhere.
        const active = this.document.activeElement;
        if (!this.answered && (active === null || active === this.document.body)) this.dismissed.emit();
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
