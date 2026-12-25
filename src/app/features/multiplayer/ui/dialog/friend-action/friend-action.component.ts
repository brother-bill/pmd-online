import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    booleanAttribute,
    computed,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import type { PlayerCard, WorldPlayerRelation } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { FriendsService } from '../../../services/friends.service';
import type { FriendsActionResult, FriendsOutcome } from '../../../services/friends.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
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

/**
 * A world stranger to act on (#4541, doc 50 §8), as `PlayerProfileService`
 * loaded their card: no account id, only the relay's card token, api-time's
 * `relation` at load time, the pending request's id when there is one, and
 * the name the host shows them by.
 */
export interface WorldFriendTarget {
    token: string;
    relation: WorldPlayerRelation;
    /** With `incoming` (to accept or decline) or `outgoing`; null otherwise. */
    requestId: number | null;
    name: string;
}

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
 * The one exception is a world stranger (`world`, #4541): no account id,
 * but a card token the relay minted for them, which is what Add friend is
 * sent with (`FriendsService.sendToWorldPeer`). Their relation is the one
 * api-time answered with the card, moved on by this control's own
 * successes (Add friend → sent, Accept → friends, Decline → none), since
 * the friend lists name accounts and this player has no id here. `world`
 * wins when both inputs are given.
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
                    libGameBtn [variant]="positiveVariant()" class="action" [class.main]="emphasis()"
                    [attr.aria-label]="t('story.friends.action.accept-name', { team: name() })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    [attr.aria-describedby]="busy() ? reasonId : null"
                    (click)="accept()">
                    {{ t('story.friends.action.accept') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action" [class.main]="emphasis()"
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
                    libGameBtn [variant]="positiveVariant()" class="action" [class.main]="emphasis()"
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

            /* The host's main action: room for the strong cursor (7px of
               ring and dark frame) round words the host magnifies. */
            .main {
                padding: 10px 16px;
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
    readonly card = input<Readonly<PlayerCard> | null>(null);
    /** A world stranger, by card token (#4541); see the class comment. */
    readonly world = input<Readonly<WorldFriendTarget> | null>(null);
    /** Every non-stale answer, for the host's live region. */
    readonly outcome = output<FriendsOutcome>();
    /**
     * Add friend and Accept as the filled primary button, for a host where
     * they are the main action (the player card); a list keeps them secondary.
     */
    readonly emphasis = input(false, { transform: booleanAttribute });
    protected readonly positiveVariant = computed(() => (this.emphasis() ? 'primary' : 'secondary'));

    protected readonly reasonId = `pmd-friend-action-reason-${FriendActionComponent.nextId++}`;
    private destroyed = false;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    }

    protected readonly name = computed(() => {
        const world = this.world();
        if (world) return world.name;
        const card = this.card();
        return card ? friendCardName(card) : '';
    });

    /**
     * Where this control's own success moved a world target, keyed on its
     * token: a new target (another card, a reload) starts from its own relation.
     */
    private readonly worldSettled = signal<{ token: string; relation: WorldPlayerRelation } | null>(null);

    readonly relation = computed<FriendRelation>(() => {
        const world = this.world();
        if (world) {
            if (world.relation === 'self') return 'self';
            if (!this.auth.isSignedIn()) return 'signed-out';
            const settled = this.worldSettled();
            const relation = settled?.token === world.token ? settled.relation : world.relation;
            // An incoming request this control cannot answer (no id) is offered as Add, which accepts it.
            return relation === 'incoming' && world.requestId === null ? 'none' : relation;
        }
        const card = this.card();
        if (!card) return 'self';
        const userId = card.userId;
        if (this.auth.user()?.id === userId) return 'self';
        if (!this.auth.isSignedIn()) return 'signed-out';
        if (this.friends.friends()?.some(friend => friend.userId === userId)) return 'friend';
        if (this.incomingRequest()) return 'incoming';
        if (this.friends.outgoing()?.some(request => request.to.userId === userId)) return 'outgoing';
        return this.friends.unknown() ? 'unknown' : 'none';
    });

    /** The pending request from this player to me: its id, or null. */
    private readonly incomingRequest = computed<number | null>(() => {
        const world = this.world();
        if (world) return world.requestId;
        const userId = this.card()?.userId;
        return this.friends.incoming()?.find(request => request.from.userId === userId)?.id ?? null;
    });

    /** The service's own in-flight key for this player (`player:<id>`, or the world target's token and request). */
    protected readonly busy = computed(() => {
        const world = this.world();
        if (world) {
            return this.friends.isWorldBusy(world.token)
                || (world.requestId !== null && this.friends.isRequestBusy(world.requestId));
        }
        const card = this.card();
        return card !== null && this.friends.busy().includes(`player:${card.userId}`);
    });

    /** Why the action cannot be taken right now, or null when it can. */
    protected readonly reason = computed(() => {
        if (this.relation() === 'signed-out') return this.t('story.friends.action.reason.signed-out');
        if (this.busy()) return this.t('story.friends.action.reason.busy');
        return null;
    });

    protected add(): void {
        if (this.reason()) return;
        const world = this.world();
        if (world) {
            // api-time accepts their pending request instead, when there is one.
            const after = world.relation === 'incoming' ? 'friend' : 'outgoing';
            void this.settle(this.friends.sendToWorldPeer(world.token), world.token, after);
            return;
        }
        const card = this.card();
        if (card) void this.settle(this.friends.send(card.userId));
    }

    protected accept(): void {
        const request = this.incomingRequest();
        if (request === null || this.busy()) return;
        void this.settle(this.friends.accept(request), this.world()?.token, 'friend');
    }

    protected decline(): void {
        const request = this.incomingRequest();
        if (request === null || this.busy()) return;
        void this.settle(this.friends.decline(request), this.world()?.token, 'none');
    }

    /**
     * Emit a non-stale answer. For a world target (`token`), a success moves
     * its relation to `after`; an account card reads its relation off the
     * lists the success refreshed.
     */
    private async settle(
        pending: Promise<FriendsActionResult>,
        token?: string,
        after?: WorldPlayerRelation,
    ): Promise<void> {
        const result = await pending;
        if (result.code === 'stale' || this.destroyed) return;
        if (token !== undefined && after !== undefined && result.code === 'success') {
            this.worldSettled.set({ token, relation: after });
        }
        this.outcome.emit(result);
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
