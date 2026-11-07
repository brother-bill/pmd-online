import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    input,
    output,
} from '@angular/core';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { FriendsService } from '../../../../core/services/friends/friends.service';
import type { FriendsActionResult, FriendsOutcome } from '../../../../core/services/friends/friends.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Where one account stands with me, read from `FriendsService`'s lists.
 * `unknown` is "the lists have not loaded", which still offers Add friend:
 * the server is the judge of a duplicate, and its refusal is announced.
 */
export type FriendRelation =
    | 'self'
    | 'signed-out'
    | 'friend'
    | 'incoming'
    | 'outgoing'
    | 'unknown'
    | 'none';

/** The name a card goes by on screen — a team name, else the pseudonym. Never an account name. */
export function friendCardName(card: Pick<PlayerCard, 'teamName' | 'alias'>): string {
    return card.teamName || card.alias;
}

/**
 * The "Add friend" action for ONE real account card (doc 19 §4).
 *
 * Only a canonical `PlayerCard` reaches this — a directory row's owner, a
 * Friends-tab request, the owner of an async visit. A live party peer, a
 * model home and a byline carry no account id, so the host does not render
 * this for them; and a card that turns out to be MY OWN renders nothing,
 * here as well as in the host.
 *
 * It is its own small control rather than a button inside the card because
 * a card is already one button in a cursor list (doc 29 §7a): the selected
 * card's action area holds this, outside the list, with its own focus.
 *
 * What a press returns is EMITTED, not announced here: the host owns the one
 * polite live region, and a `stale` answer (the account changed under the
 * request) and an answer that lands after this control is gone are both
 * dropped, so a late reply can never speak over a newer screen.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-friend-action',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @switch (relation()) {
            @case ('self') {}
            @case ('friend') {
                <span class="status">{{ t('story.friends.action.friends') }}</span>
            }
            @case ('outgoing') {
                <span class="status">{{ t('story.friends.action.sent') }}</span>
            }
            @case ('incoming') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.friends.action.accept-name', { team: name() })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    [attr.aria-describedby]="busy() ? reasonId : null"
                    (click)="accept()">
                    {{ t('story.friends.action.accept') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.friends.action.decline-name', { team: name() })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    [attr.aria-describedby]="busy() ? reasonId : null"
                    (click)="decline()">
                    {{ t('story.friends.action.decline') }}
                </button>
            }
            @default {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.friends.action.add-name', { team: name() })"
                    [attr.aria-disabled]="reason() ? 'true' : null"
                    [attr.aria-describedby]="reason() ? reasonId : null"
                    (click)="add()">
                    {{ t('story.friends.action.add') }}
                </button>
            }
        }
        @if (reason(); as why) {
            <span class="reason" [id]="reasonId">{{ why }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            /* aria-disabled, not disabled: the control stays focusable so
               its reason can be heard; it only LOOKS unavailable. */
            .action[aria-disabled='true'] {
                opacity: 0.6;
                cursor: default;
            }

            .status,
            .reason {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: rgba(255, 255, 255, 0.78);
            }

            .status {
                color: var(--pmd-ok);
            }
        `,
    ],
})
export class FriendActionComponent {
    private static nextId = 0;

    private readonly friends = inject(FriendsService);
    private readonly auth = inject(PmdAuthService);
    private readonly trans = inject(TranslationService);

    /** A canonical account card — never a peer, a model home or a guess. */
    readonly card = input.required<Readonly<PlayerCard>>();
    /** Every non-stale answer, for the host's live region. */
    readonly outcome = output<FriendsOutcome>();

    protected readonly reasonId = `pmd-friend-action-reason-${FriendActionComponent.nextId++}`;
    private destroyed = false;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    }

    protected readonly name = computed(() => friendCardName(this.card()));

    readonly relation = computed<FriendRelation>(() => {
        const userId = this.card().userId;
        if (this.auth.user()?.id === userId) return 'self';
        if (!this.auth.isSignedIn()) return 'signed-out';
        if (this.friends.friends()?.some(friend => friend.userId === userId)) return 'friend';
        if (this.incomingRequest()) return 'incoming';
        if (this.friends.outgoing()?.some(request => request.to.userId === userId)) return 'outgoing';
        return this.friends.unknown() ? 'unknown' : 'none';
    });

    private readonly incomingRequest = computed(() =>
        this.friends.incoming()?.find(request => request.from.userId === this.card().userId) ?? null,
    );

    /** The service's own in-flight key for this player (`player:<id>`). */
    protected readonly busy = computed(() => this.friends.busy().includes(`player:${this.card().userId}`));

    /** Why the action cannot be taken right now, or null when it can. */
    protected readonly reason = computed(() => {
        if (this.relation() === 'signed-out') return this.t('story.friends.action.reason.signed-out');
        if (this.busy()) return this.t('story.friends.action.reason.busy');
        return null;
    });

    protected add(): void {
        if (this.reason()) return;
        void this.settle(this.friends.send(this.card().userId));
    }

    protected accept(): void {
        const request = this.incomingRequest();
        if (!request || this.busy()) return;
        void this.settle(this.friends.accept(request.id));
    }

    protected decline(): void {
        const request = this.incomingRequest();
        if (!request || this.busy()) return;
        void this.settle(this.friends.decline(request.id));
    }

    private async settle(pending: Promise<FriendsActionResult>): Promise<void> {
        const result = await pending;
        if (result.code === 'stale' || this.destroyed) return;
        this.outcome.emit(result);
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
