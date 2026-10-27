import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { PlayerGift } from '@singularity/pmd-contracts';
import { GiftService } from '../../../../core/services/grant/gift.service';
import { giftRefusalKey, refusalEndsGift } from '../../../../core/services/grant/gift-rules';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { getItemDef } from '../../../config/item-registry';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * - `arrival` — opened unasked on a hub entry, for the pending gifts that
 *   arrived since the last load (`GiftService.takeArrivals`).
 * - `mailbox` — the Gifts list behind the square's mailbox: every pending and
 *   declined gift, re-read as it opens.
 */
export type GiftsDialogData = { readonly mode: 'arrival'; readonly gifts: readonly PlayerGift[] } | { readonly mode: 'mailbox' };

/** What a gift's card says under it after a press, and whether its buttons are done. */
interface CardResult {
    readonly text: string;
    /** Accepted, or gone from the mailbox: nothing left to press. */
    readonly settled: boolean;
}

/**
 * Player gifts (#2662; owner 2026-10-17): the offer and the Gifts list, one
 * dialog. Each gift is a card — who it is, what it knows, the note the
 * admin wrote — with Accept, and Decline while it is still pending.
 *
 * Accepting is final and says so. Declining is "not now": the gift moves to
 * the Gifts list, where it can be accepted any time. The card stays on
 * screen after either press with the outcome under it, so the answer is read
 * where the question was asked.
 *
 * Opened unasked, so first focus is Close, never Accept: a button press
 * that reaches it unread (a held A from walking in) must not take a final
 * action. Esc and B close it with nothing decided, which leaves an arrival
 * pending — it is offered again on the next load.
 */
@Component({
    selector: 'app-gifts-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            @switch (view()) {
            @case ('signed-out') {
            <p class="note">{{ t('story.gift.signedOut') }}</p>
            }
            @case ('loading') {
            <p class="note" role="status">{{ t('story.gift.loading') }}</p>
            }
            @case ('offline') {
            <p class="note">{{ t('story.gift.offline') }}</p>
            <button type="button" libGameBtn variant="secondary" class="retry" (click)="load()">{{ t('story.gift.retry') }}</button>
            }
            @case ('unavailable') {
            <p class="note">{{ t('story.gift.unavailable') }}</p>
            <button type="button" libGameBtn variant="secondary" class="retry" (click)="load()">{{ t('story.gift.retry') }}</button>
            }
            @case ('ready') {
            <p class="note">{{ t(data.mode === 'arrival' ? 'story.gift.intro.arrival' : 'story.gift.intro.mailbox') }}</p>
            <ul class="gifts">
                @for (gift of cards(); track gift.id) {
                @let result = results().get(gift.id);
                <li class="gift">
                    <p class="name" [attr.aria-label]="nameAria(gift)">
                        <span aria-hidden="true">{{ name(gift) }}@if (gift.pokemon.shiny) {<span class="shiny"> ★</span>}@if (genderGlyph(gift); as glyph) {<span class="gender"> {{ glyph }}</span>}</span>
                        <span class="level" aria-hidden="true">{{ t('story.gift.level', { level: gift.pokemon.level }) }}</span>
                        @if (gift.status === 'declined' && !result) {
                        <span class="chip">{{ t('story.gift.declinedChip') }}</span>
                        }
                    </p>
                    @if (gift.pokemon.moves.length > 0) {
                    <p class="detail">{{ t('story.gift.moves', { moves: gift.pokemon.moves.join(', ') }) }}</p>
                    }
                    @if (heldItemName(gift); as item) {
                    <p class="detail">{{ t('story.gift.holding', { item: item }) }}</p>
                    }
                    @if (gift.message) {
                    <p class="message">{{ t('story.gift.note', { message: gift.message }) }}</p>
                    }
                    @if (!result?.settled) {
                    <div class="actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="accept"
                            [attr.aria-label]="t('story.gift.acceptAria', { name: name(gift) })"
                            [attr.aria-disabled]="busy() ? 'true' : null"
                            (click)="accept(gift)">
                            {{ t('story.gift.accept') }}
                        </button>
                        @if (gift.status === 'pending') {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="decline"
                            [attr.aria-label]="t('story.gift.declineAria', { name: name(gift) })"
                            [attr.aria-disabled]="busy() ? 'true' : null"
                            (click)="decline(gift)">
                            {{ t('story.gift.decline') }}
                        </button>
                        }
                    </div>
                    }
                    @if (result) {
                    <p class="result" role="status">{{ result.text }}</p>
                    } @else if (working() === gift.id) {
                    <p class="result" role="status">{{ t('story.gift.working') }}</p>
                    }
                </li>
                } @empty {
                <li class="gift empty">{{ t('story.gift.empty') }}</li>
                }
            </ul>
            @if (cards().length > 0) {
            <p class="hint">{{ t('story.gift.finalNote') }}</p>
            }
            }
            }
            <div class="footer" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" class="close" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('story.gift.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 440px;
            }

            .note,
            .hint {
                margin: 0 0 10px;
                font-size: 13px;
                line-height: 1.5;
            }

            .hint {
                margin: 8px 0 0;
                font-size: 11px;
                opacity: 0.8;
            }

            .gifts {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .gift {
                padding: 8px 10px;
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.07);
            }

            .gift.empty {
                font-size: 13px;
                line-height: 1.5;
            }

            .name {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 8px;
                margin: 0 0 4px;
                font-size: 15px;
                line-height: 1.4;
            }

            .shiny {
                color: var(--pmd-gold);
            }

            .level {
                font-size: 12px;
                opacity: 0.85;
            }

            .chip {
                padding: 0 6px;
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 8px;
                font-size: 11px;
                line-height: 1.5;
            }

            .detail,
            .message,
            .result {
                margin: 0 0 4px;
                font-size: 12px;
                line-height: 1.45;
            }

            .message {
                font-style: italic;
            }

            .result {
                margin: 6px 0 0;
                color: var(--pmd-info);
            }

            .actions,
            .footer {
                display: flex;
                gap: 8px;
                margin-top: 6px;
            }

            .footer {
                justify-content: flex-end;
            }
        `,
    ],
})
export class GiftsDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly gifts = inject(GiftService);
    private readonly story = inject(StoryStateService);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<GiftsDialogData>(DIALOG_DATA);

    /**
     * The cards on screen. A snapshot rather than `GiftService.gifts()`, which
     * drops a gift the moment it is accepted: the card has to stay up to carry
     * its outcome.
     */
    protected readonly cards = signal<readonly PlayerGift[]>(this.data.mode === 'arrival' ? this.data.gifts : []);
    protected readonly view = signal<'signed-out' | 'loading' | 'ready' | 'offline' | 'unavailable'>(
        this.data.mode === 'arrival' ? 'ready' : 'loading',
    );
    protected readonly results = signal<ReadonlyMap<string, CardResult>>(new Map());
    /** The gift a press is in flight for; one at a time across the dialog. */
    protected readonly working = signal<string | null>(null);
    protected readonly busy = computed(() => this.working() !== null);

    constructor() {
        if (this.data.mode === 'mailbox') void this.load();
    }

    protected title(): string {
        if (this.data.mode === 'mailbox') return this.t('story.gift.title.mailbox');
        return this.t(this.data.gifts.length > 1 ? 'story.gift.title.arrivalMany' : 'story.gift.title.arrival');
    }

    protected async load(): Promise<void> {
        this.view.set('loading');
        await this.gifts.recoverAccepts();
        const state = await this.gifts.refresh();
        this.cards.set(this.gifts.gifts());
        this.results.set(new Map());
        this.view.set(state);
    }

    protected async accept(gift: PlayerGift): Promise<void> {
        if (this.busy()) return;
        this.working.set(gift.id);
        try {
            const outcome = await this.gifts.accept(gift.id);
            this.record(
                gift.id,
                outcome.ok
                    ? { text: this.t('story.gift.accepted', { name: this.name(gift) }), settled: true }
                    : { text: this.t(giftRefusalKey(outcome.reason)), settled: refusalEndsGift(outcome.reason) },
            );
        } finally {
            this.working.set(null);
        }
    }

    protected async decline(gift: PlayerGift): Promise<void> {
        if (this.busy()) return;
        this.working.set(gift.id);
        try {
            const outcome = await this.gifts.decline(gift.id);
            if (outcome.ok) {
                // The card turns into a declined one: Accept stays, Decline goes.
                this.cards.update(cards => cards.map(card => (card.id === gift.id ? outcome.gift : card)));
                this.record(gift.id, { text: this.t('story.gift.declined'), settled: false });
            } else {
                this.record(gift.id, { text: this.t(giftRefusalKey(outcome.reason)), settled: refusalEndsGift(outcome.reason) });
            }
        } finally {
            this.working.set(null);
        }
    }

    protected name(gift: PlayerGift): string {
        return this.story.speciesName(gift.pokemon.species);
    }

    protected nameAria(gift: PlayerGift): string {
        const parts = [this.name(gift)];
        if (gift.pokemon.shiny) parts.push(this.t('story.gift.shinyAria'));
        if (gift.pokemon.gender === 'M') parts.push(this.t('story.gift.maleAria'));
        if (gift.pokemon.gender === 'F') parts.push(this.t('story.gift.femaleAria'));
        parts.push(this.t('story.gift.level', { level: gift.pokemon.level }));
        return parts.join(', ');
    }

    protected genderGlyph(gift: PlayerGift): string | null {
        if (gift.pokemon.gender === 'M') return '♂';
        if (gift.pokemon.gender === 'F') return '♀';
        return null;
    }

    protected heldItemName(gift: PlayerGift): string | null {
        const id = gift.pokemon.heldItem;
        if (!id) return null;
        return getItemDef(id)?.name ?? id;
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    private record(giftId: string, result: CardResult): void {
        this.results.update(results => new Map(results).set(giftId, result));
    }
}

