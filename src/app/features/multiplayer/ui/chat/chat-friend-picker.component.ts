import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibGameMenuComponent, type LibGameMenuOption, type LibGameMenuSelectEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ChatService, type ChatFriend } from '../../services/chat.service';

/**
 * Who the Friends channel talks to (doc 84 §4.3): the friends a message
 * would reach right now, by the name the friends list shows, as ngx-ui's
 * `lib-game-menu` (arrows or the d-pad move, Enter, Space or A pick, Escape
 * or B is `back`). With nobody online it says so.
 *
 * It stands where the transcript was, and it takes no focus by itself:
 * switching channel leaves focus where it was (a half-typed line survives),
 * and the relay's list can change at any moment. The widget calls `focus()`
 * when the player opened it on purpose.
 */
@Component({
    selector: 'app-chat-friend-picker',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameMenuComponent],
    template: `
        @if (chat.onlineFriends().length > 0) {
        <p class="prompt">{{ t('story.chat.friends.pick') }}</p>
        <lib-game-menu
            [options]="options()"
            [(activeIndex)]="index"
            [ariaLabel]="t('story.chat.friends.pick')"
            [autoFocus]="false"
            [keyboardEnabled]="!paused() && !dialogs.hasOpenDialogs()"
            [gamepadEnabled]="!paused() && !dialogs.hasOpenDialogs()"
            (selected)="onSelected($event)"
            (back)="back.emit()" />
        } @else {
        <p class="prompt none">{{ t('story.chat.friends.noneOnline') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                flex: 1 1 auto;
                min-height: 0;
                max-height: min(12em, 34dvh);
                overflow-y: auto;
            }

            .prompt {
                margin: 0 0 0.3em;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                line-height: 1.3;
            }
        `,
    ],
})
export class ChatFriendPickerComponent {
    protected readonly chat = inject(ChatService);
    protected readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /** Another menu of the chat's is up over this one, and has the keys and the pad. */
    readonly paused = input(false);

    /** The friend to talk to. */
    readonly picked = output<ChatFriend>();
    /** Out of the picker, nobody new picked. */
    readonly back = output<void>();

    private readonly menu = viewChild<LibGameMenuComponent<ChatFriend>>(LibGameMenuComponent);
    protected readonly index = signal(0);

    protected readonly options = computed<LibGameMenuOption<ChatFriend>[]>(() => {
        const waiting = this.chat.waiting();
        return this.chat.onlineFriends().map(friend => {
            const count = waiting.get(friend.userId) ?? 0;
            return {
                label: count > 0 ? this.t('story.chat.friends.rowNew', { name: friend.name, count }) : friend.name,
                value: friend,
            };
        });
    });

    constructor() {
        // The cursor follows the friend it is on, not the row: someone coming
        // online above them must not turn the next press into a pick of
        // somebody else.
        let on = this.chat.friend()?.userId ?? null;
        let rows: readonly ChatFriend[] = [];
        effect(() => {
            const next = this.chat.onlineFriends();
            untracked(() => {
                if (rows.length > 0) on = rows[this.index()]?.userId ?? on;
                rows = next;
                const at = Math.max(0, next.findIndex(friend => friend.userId === on));
                if (at === this.index()) return;
                this.index.set(at);
                if (this.host.contains(this.host.ownerDocument.activeElement)) this.focus();
            });
        });
    }

    /** Put focus on the cursor's row, once it is drawn. */
    focus(): void {
        afterNextRender(() => this.menu()?.focus(), { injector: this.injector });
    }

    protected onSelected(event: LibGameMenuSelectEvent<ChatFriend>): void {
        if (event.option.value) this.picked.emit(event.option.value);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
