import { ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import type { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { GIFT_LIMITS, type GiftAnswers, type PlayerGift, type PlayerReportReason } from '@singularity/pmd-contracts';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GiftService, isMessageOnly, type GiftItemLanding } from '../../../../../core/services/grant/gift.service';
import { giftRefusalKey, refusalEndsGift, type GiftRefusal } from '../../../../../core/services/grant/gift-rules';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { REPORT_REASON_KEYS } from '../../player-card/player-card.model';

/**
 * - `arrival` — opened unasked on a hub entry, for the pending gifts that
 *   arrived since the last load (`GiftService.takeArrivals`).
 * - `mailbox` — the Gifts list behind the square's mailbox: every pending and
 *   declined gift, re-read as it opens.
 */
export type GiftsDialogData = { readonly mode: 'arrival'; readonly gifts: readonly PlayerGift[] } | { readonly mode: 'mailbox' };

/**
 * Open the gifts dialog on its title. The CDK's first-tabbable default would
 * land on the first card's Accept, which is final, and the dialog is opened
 * unasked: an unread press must find nothing to take.
 */
export function openGiftsDialog(
    dialogs: DialogService,
    data: GiftsDialogData,
    options: { readonly restoreFocus?: boolean } = {},
): DialogRef<void, GiftsDialogComponent> {
    return dialogs.open<GiftsDialogComponent, GiftsDialogData, void>(GiftsDialogComponent, {
        data,
        autoFocus: 'first-heading',
        ...options,
    });
}

/** What a gift's card says under it after a press, and whether its buttons are done. */
interface CardResult {
    readonly text: string;
    /** Accepted, or gone from the mailbox: nothing left to press. */
    readonly settled: boolean;
}

/** A card's reply box: what is typed, the last refusal, and whether it went. */
interface ReplyDraft {
    readonly text: string;
    readonly error: string | null;
    readonly sent: boolean;
}

const EMPTY_DRAFT: ReplyDraft = { text: '', error: null, sent: false };

/**
 * A player report's reason, in the words the report form offered it. A
 * `story` is reported from the story itself, never from that form, so it has
 * no label there and takes one of the mailbox's own.
 */
const ANSWERED_REASON_KEYS: Readonly<Record<PlayerReportReason, string>> = {
    ...REPORT_REASON_KEYS,
    story: 'story.gift.answers.reasonStory',
};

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
 * A money gift (doc 81 §8) is a card with the amount ("5,000 Poké") and the
 * note, with Accept and Decline as a Pokémon gift's; accepted, it says the
 * amount was added to the player's money.
 *
 * An item gift (doc 81 §5) is a card listing its rows ("Oran Berry ×3"),
 * with the note, Accept and Decline; accepted, it says where the rows went:
 * the bag, Kangaskhan Storage, left behind at the make-room panel, or owed
 * in town until there is room.
 *
 * A gift with nothing else (#3380) is a message card from the developer: the
 * message, and "Got it" for Accept, with nothing about the roster and no
 * Decline. When messages are all that arrived, the title says a message has
 * arrived, not a gift, with no line under it. A gift that asked for a reply (`replyMode: 'freeText'`) grows a
 * reply box once accepted; the reply goes once, and then reads back on the
 * card, as does a reply written before.
 *
 * A gift that answers a report (`answers`, #7515) says which one above its
 * message: a bug report by its number, with the player's own words quoted
 * when it had any; a report of another player by its date and reason alone,
 * never by who it was about. The rest of the card is the letter's.
 *
 * A message runs to 1,000 characters, so past `max-height` its text scrolls
 * inside the card, line breaks kept, and the card's buttons stay on screen
 * under it. Its scrollbar is a stop before Accept: the arrows, the d-pad and
 * the triggers move it, and Left/Right or Tab goes on to the buttons.
 *
 * Opened unasked, so first focus is the title, never Accept: a button press
 * that reaches it unread (a held A from walking in) must not take a final
 * action, and A or Enter on a heading does nothing (`openGiftsDialog`). The
 * frame's X, Esc and B close it with nothing decided, which leaves an
 * arrival pending — it is offered again on the next load.
 */
@Component({
    selector: 'app-gifts-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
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
            @if (!messagesArrived) {
            <p class="note">{{ t(data.mode === 'arrival' ? 'story.gift.intro.arrival' : 'story.gift.intro.mailbox') }}</p>
            }
            <ul class="gifts">
                @for (gift of cards(); track gift.id) {
                @let result = results().get(gift.id);
                <li class="gift" [class.letter]="isLetter(gift)" [class.money]="gift.money !== null" [class.items]="gift.items !== null">
                    @if (gift.pokemon; as mon) {
                    <p class="name" [id]="'gift-name-' + gift.id" [attr.aria-label]="nameAria(gift)">
                        <span aria-hidden="true">{{ name(gift) }}@if (mon.shiny) {<span class="shiny"> ★</span>}@if (genderGlyph(gift); as glyph) {<span class="gender"> {{ glyph }}</span>}</span>
                        <span class="level" aria-hidden="true">{{ t('story.gift.level', { level: mon.level }) }}</span>
                        @if (gift.status === 'declined' && !result) {
                        <span class="chip">{{ t('story.gift.declinedChip') }}</span>
                        }
                    </p>
                    @if (mon.moves.length > 0) {
                    <p class="detail">{{ t('story.gift.moves', { moves: mon.moves.join(', ') }) }}</p>
                    }
                    @if (heldItemName(gift); as item) {
                    <p class="detail">@if (mon.heldItem; as id) {@if (showsIcon(id)) {<app-item-icon class="item-art" [itemId]="id" (failed)="iconFailed(id)" />}}{{ t('story.gift.holding', { item: item }) }}</p>
                    }
                    } @else if (gift.money !== null) {
                    <p class="name" [id]="'gift-name-' + gift.id">
                        <span class="poke">{{ name(gift) }}</span>
                        @if (gift.status === 'declined' && !result) {
                        <span class="chip">{{ t('story.gift.declinedChip') }}</span>
                        }
                    </p>
                    } @else if (gift.items; as rows) {
                    <p class="name" [id]="'gift-name-' + gift.id">
                        <span>{{ name(gift) }}</span>
                        @if (gift.status === 'declined' && !result) {
                        <span class="chip">{{ t('story.gift.declinedChip') }}</span>
                        }
                    </p>
                    <ul class="item-rows">
                        @for (row of rows; track row.itemId) {
                        <li class="detail">@if (showsIcon(row.itemId)) {<app-item-icon class="item-art" [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />}{{ rowText(row.itemId, row.qty) }}</li>
                        }
                    </ul>
                    } @else {
                    <p class="name" [id]="'gift-name-' + gift.id">
                        <span>{{ t('story.gift.letter.from') }}</span>
                        @if (gift.status === 'declined' && !result) {
                        <span class="chip">{{ t('story.gift.declinedChip') }}</span>
                        }
                    </p>
                    }
                    @if (gift.answers; as answers) {
                    <h3 class="about" [id]="'gift-about-' + gift.id">{{ aboutText(answers) }}</h3>
                    @if (answers.type === 'player-report') {
                    <p class="detail about-reason">{{ t(reasonKeys[answers.reason]) }}</p>
                    } @else {
                    @if (answers.quote; as quote) {
                    <p class="quote-label" [id]="'gift-quote-' + gift.id">{{ t('story.gift.answers.youWrote') }}</p>
                    <app-pmd-scroll-shell thin class="message-shell quote-shell">
                        <div
                            appPmdDialogScroll
                            role="group"
                            class="quote"
                            [attr.aria-labelledby]="'gift-about-' + gift.id + ' gift-quote-' + gift.id">
                            <blockquote>{{ quote }}</blockquote>
                        </div>
                    </app-pmd-scroll-shell>
                    }
                    }
                    }
                    @if (gift.message; as message) {
                    <app-pmd-scroll-shell thin class="message-shell">
                        <p
                            appPmdDialogScroll
                            role="group"
                            [class]="isLetter(gift) ? 'letter-body' : 'message'"
                            [attr.aria-labelledby]="messageLabelledBy(gift)">{{ isLetter(gift) ? message : t('story.gift.note', { message }) }}</p>
                    </app-pmd-scroll-shell>
                    }
                    @if (!result?.settled) {
                    <div class="actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="accept"
                            [attr.aria-label]="acceptAria(gift)"
                            [attr.aria-describedby]="gift.answers ? 'gift-about-' + gift.id : null"
                            [attr.aria-disabled]="busy() ? 'true' : null"
                            (click)="accept(gift)">
                            {{ t(isLetter(gift) ? 'story.gift.letter.gotIt' : 'story.gift.accept') }}
                        </button>
                        @if (gift.status === 'pending' && !isLetter(gift)) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="decline"
                            [attr.aria-label]="declineAria(gift)"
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
                    @let draft = drafts().get(gift.id) ?? emptyDraft;
                    @if (gift.reply; as reply) {
                    @if (draft.sent) {
                    <p class="reply-sent" tabindex="-1" data-lib-focus-target [id]="'gift-reply-sent-' + gift.id">
                        {{ t('story.gift.reply.sent') }}
                    </p>
                    }
                    <div class="reply-read">
                        <p class="reply-label">{{ t('story.gift.reply.label') }}</p>
                        <p class="reply-text">{{ reply.text }}</p>
                    </div>
                    } @else if (canReply(gift)) {
                    <div class="reply">
                        <label class="reply-label" [for]="'gift-reply-' + gift.id">{{ t('story.gift.reply.label') }}</label>
                        <p class="reply-description" [id]="'gift-reply-desc-' + gift.id">
                            {{ t('story.gift.reply.description', { max: replyMax }) }}
                        </p>
                        <textarea
                            [id]="'gift-reply-' + gift.id"
                            rows="4"
                            [attr.maxlength]="replyMax"
                            [readOnly]="sending() === gift.id"
                            [value]="draft.text"
                            [attr.aria-invalid]="draft.error ? 'true' : null"
                            [attr.aria-describedby]="'gift-reply-desc-' + gift.id + ' gift-reply-count-' + gift.id + ' gift-reply-error-' + gift.id"
                            (input)="onDraft(gift.id, $event)"></textarea>
                        <p class="reply-count" [id]="'gift-reply-count-' + gift.id">
                            {{ t('story.gift.reply.remaining', { count: replyMax - draft.text.length }) }}
                        </p>
                        <p class="reply-error" role="alert" [id]="'gift-reply-error-' + gift.id">{{ draft.error ?? '' }}</p>
                        @if (sending() === gift.id) {
                        <p class="result" role="status">{{ t('story.gift.reply.sending') }}</p>
                        }
                        <div class="actions">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="submit-reply"
                                [disabled]="sending() === gift.id"
                                (click)="submitReply(gift)">
                                {{ t('story.gift.reply.submit') }}
                            </button>
                        </div>
                    </div>
                    }
                </li>
                } @empty {
                <li class="gift empty">{{ t('story.gift.empty') }}</li>
                }
            </ul>
            @if (hasDecidable()) {
            <p class="hint">{{ t('story.gift.finalNote') }}</p>
            }
            }
            }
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
                font-size: max(var(--ui-text-floor, 0px), 11px);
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

            .shiny,
            .poke {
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
                font-size: max(var(--ui-text-floor, 0px), 11px);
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
                white-space: pre-line;
                overflow-wrap: anywhere;
            }

            /* The admin's text scrolls in the card once it is this tall, so
               the buttons under it stay on screen. A share of the screen, x
               the pane zoom's inverse like every viewport length in a pane. */
            .message-shell {
                margin: 0 0 4px;
                /* The bar stays inside the card. On a phone the frame's body
                   is no scroll region, so its bleed would reach this shell. */
                --pmd-scroll-shell-bleed: 0px;
            }

            .message-shell > .message,
            .message-shell > .letter-body {
                margin: 0;
                max-height: calc(34dvh * var(--ui-dialog-zoom-inv, 0.3333));
                overflow-y: auto;
            }

            /* A note shares its card with what the gift is (a Pokémon has
               three lines of it), and Accept still has to fit under both on
               a phone held sideways (390px of height). */
            .message-shell > .message {
                max-height: calc(26dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .about {
                margin: 0 0 4px;
                font-size: 14px;
                font-weight: normal;
                line-height: 1.4;
                overflow-wrap: anywhere;
            }

            .quote-label {
                margin: 0;
                font-size: 12px;
                line-height: 1.45;
                color: var(--pmd-gold);
            }

            /* The quote and the reply share the card's height, and the reply
               is what the player opened it for: the quote takes the less. */
            .quote-shell > .quote {
                max-height: calc(14dvh * var(--ui-dialog-zoom-inv, 0.3333));
                overflow-y: auto;
            }

            .quote-shell ~ .message-shell > .letter-body {
                max-height: calc(26dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            blockquote {
                margin: 0;
                padding-inline-start: 8px;
                border-inline-start: 2px solid rgba(255, 255, 255, 0.5);
                font-size: 12px;
                line-height: 1.45;
                white-space: pre-line;
                overflow-wrap: anywhere;
            }

            .item-art {
                display: inline-flex;
                width: 1.4em;
                height: 1.4em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }

            .item-rows {
                list-style: none;
                margin: 0 0 4px;
                padding: 0;
            }

            .item-rows .detail {
                margin: 0;
            }

            .letter-body,
            .reply-text {
                margin: 0 0 4px;
                font-size: 13px;
                line-height: 1.5;
                white-space: pre-line;
                overflow-wrap: anywhere;
            }

            .reply,
            .reply-read {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 8px;
            }

            .reply-label {
                margin: 0;
                font-size: 12px;
                line-height: 1.45;
                color: var(--pmd-gold);
            }

            .reply-description,
            .reply-count,
            .reply-error,
            .reply-sent {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.45;
            }

            .reply-count {
                align-self: flex-end;
                opacity: 0.8;
                font-variant-numeric: tabular-nums;
            }

            .reply-error {
                color: var(--pmd-warn);
            }

            .reply-error:empty {
                display: none;
            }

            .reply-sent {
                margin-top: 6px;
                font-size: 12px;
                color: var(--pmd-ok);
            }

            textarea {
                box-sizing: border-box;
                width: 100%;
                min-height: 72px;
                max-height: calc(30vh * var(--ui-dialog-zoom-inv));
                resize: vertical;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                font-size: 12px;
                line-height: 1.35;
            }

            .result {
                margin: 6px 0 0;
                color: var(--pmd-info);
            }

            .actions {
                display: flex;
                gap: 8px;
                margin-top: 6px;
            }
        `,
    ],
})
export class GiftsDialogComponent {
    /**
     * Online only (gifts are sent through api-time): in the community build `DialogService.open`
     * shows the "not available in this build" notice instead
     * (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.gift.title.mailbox' } as const;

    private readonly trans = inject(TranslationService);
    private readonly gifts = inject(GiftService);
    private readonly story = inject(StoryStateService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    protected readonly data = inject<GiftsDialogData>(DIALOG_DATA);
    protected readonly replyMax = GIFT_LIMITS.replyMax;
    protected readonly emptyDraft = EMPTY_DRAFT;
    protected readonly reasonKeys = ANSWERED_REASON_KEYS;
    /** An arrival of messages alone: the title says so, and no line under it speaks of a gift. A mix is a gift's. */
    protected readonly messagesArrived = this.data.mode === 'arrival' && this.data.gifts.every(isMessageOnly);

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
    /** The final-accept note is for gifts with a Decline; a mailbox of messages alone has no use for it. */
    protected readonly hasDecidable = computed(() => this.cards().some(card => !isMessageOnly(card)));
    protected readonly drafts = signal<ReadonlyMap<string, ReplyDraft>>(new Map());
    /** The gift a reply is in flight for. */
    protected readonly sending = signal<string | null>(null);

    /** Items whose picture would not load: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected showsIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    constructor() {
        if (this.data.mode === 'mailbox') void this.load();
    }

    protected title(): string {
        if (this.data.mode === 'mailbox') return this.t('story.gift.title.mailbox');
        const many = this.data.gifts.length > 1;
        if (this.messagesArrived) return this.t(many ? 'story.gift.title.messageMany' : 'story.gift.title.message');
        return this.t(many ? 'story.gift.title.arrivalMany' : 'story.gift.title.arrival');
    }

    protected async load(): Promise<void> {
        this.view.set('loading');
        await this.gifts.recoverAccepts();
        const state = await this.gifts.refresh();
        this.cards.set(this.gifts.gifts());
        this.results.set(new Map());
        this.drafts.set(new Map());
        this.view.set(state);
    }

    protected async accept(gift: PlayerGift): Promise<void> {
        if (this.busy()) return;
        this.working.set(gift.id);
        try {
            const outcome = await this.gifts.accept(gift.id);
            if (outcome.ok) {
                // The card reads as the accepted gift now, which is what opens
                // its reply box when it asked for one.
                this.replaceCard(outcome.gift);
                const text = this.acceptedText(gift, outcome.money, outcome.items);
                this.record(gift.id, { text, settled: true });
            } else {
                this.record(gift.id, { text: this.refusalText(gift, outcome.reason), settled: refusalEndsGift(outcome.reason) });
            }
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
                this.replaceCard(outcome.gift);
                this.record(gift.id, { text: this.t('story.gift.declined'), settled: false });
            } else {
                this.record(gift.id, { text: this.refusalText(gift, outcome.reason), settled: refusalEndsGift(outcome.reason) });
            }
        } finally {
            this.working.set(null);
        }
    }

    /** An accepted gift that asked for a reply and has none yet. */
    protected canReply(gift: PlayerGift): boolean {
        return gift.status === 'accepted' && gift.replyMode === 'freeText' && !gift.reply;
    }

    protected onDraft(giftId: string, event: Event): void {
        const text = (event.target as HTMLTextAreaElement).value;
        this.updateDraft(giftId, draft => ({ ...draft, text }));
    }

    protected async submitReply(gift: PlayerGift): Promise<void> {
        if (this.sending()) return;
        const text = this.drafts().get(gift.id)?.text ?? '';
        this.sending.set(gift.id);
        this.updateDraft(gift.id, draft => ({ ...draft, error: null }));
        try {
            const outcome = await this.gifts.reply(gift.id, text);
            if (outcome.ok) {
                this.replaceCard(outcome.gift);
                this.updateDraft(gift.id, draft => ({ ...draft, sent: true }));
                this.focusAfterRender(`gift-reply-sent-${gift.id}`);
            } else {
                const error = this.t(giftRefusalKey(outcome.reason), { max: this.replyMax });
                this.updateDraft(gift.id, draft => ({ ...draft, error }));
                // The button was disabled under the player's focus; put them
                // back in the box, where the refusal it describes is read.
                this.focusAfterRender(`gift-reply-${gift.id}`);
            }
        } finally {
            this.sending.set(null);
        }
    }

    /** A gift with nothing but its message: "Got it", and no Decline. */
    protected isLetter(gift: PlayerGift): boolean {
        return isMessageOnly(gift);
    }

    protected name(gift: PlayerGift): string {
        if (gift.pokemon) return this.story.speciesName(gift.pokemon.species);
        if (gift.money !== null) return this.t('story.gift.money.amount', { amount: this.formatNumber(gift.money) });
        if (gift.items !== null) return this.t('story.gift.items.name');
        return this.t('story.gift.letter.from');
    }

    /** Which report a reply is about: a bug report's number, or the day a player report was sent. */
    protected aboutText(answers: GiftAnswers): string {
        if (answers.type === 'ticket') return this.t('story.gift.answers.ticket', { number: answers.ticketId });
        const date = new Intl.DateTimeFormat(documentLocale(this.document), { dateStyle: 'long' }).format(new Date(answers.reportedAt));
        return this.t('story.gift.answers.playerReport', { date });
    }

    /** What names the message's text: the card, and the report it answers when it answers one. */
    protected messageLabelledBy(gift: PlayerGift): string {
        const card = `gift-name-${gift.id}`;
        return gift.answers ? `${card} gift-about-${gift.id}` : card;
    }

    /** Accept's spoken name: the letter's own, the parcel with its rows, or the gift's name. */
    protected acceptAria(gift: PlayerGift): string {
        if (this.isLetter(gift)) return this.t('story.gift.letter.gotItAria');
        if (gift.items) return this.t('story.gift.items.acceptAria', { items: this.rowsText(gift.items) });
        return this.t('story.gift.acceptAria', { name: this.name(gift) });
    }

    protected declineAria(gift: PlayerGift): string {
        if (gift.items) return this.t('story.gift.items.declineAria', { items: this.rowsText(gift.items) });
        return this.t('story.gift.declineAria', { name: this.name(gift) });
    }

    /** One row of an item gift: "Oran Berry ×3", in the player's language. */
    protected rowText(itemId: string, qty: number): string {
        return this.t('story.gift.items.row', { item: this.itemName(itemId), qty });
    }

    /** What an accepted card says: who joined, the Poké added, where the items went, or thanks for reading. */
    private acceptedText(gift: PlayerGift, money: number | null, items: readonly GiftItemLanding[] | undefined): string {
        if (gift.pokemon) return this.t('story.gift.accepted', { name: this.name(gift) });
        if (gift.money !== null) return this.t('story.gift.money.added', { amount: this.formatNumber(money ?? gift.money) });
        if (gift.items !== null) return this.itemsLandedText(items ?? []);
        return this.t('story.gift.letter.read');
    }

    /**
     * Where an item gift's rows went, one sentence a destination, in a fixed
     * order: the bag, storage, left behind, still owed.
     */
    private itemsLandedText(landed: readonly GiftItemLanding[]): string {
        const lines: string[] = [];
        const say = (outcome: GiftItemLanding['outcome'], key: string) => {
            const rows = landed.filter(row => row.outcome === outcome);
            if (rows.length > 0) lines.push(this.t(key, { items: this.rowsText(rows) }));
        };
        say('bag', 'story.gift.items.toBag');
        say('storage', 'story.gift.items.toStorage');
        say('declined', 'story.gift.items.leftBehind');
        say('pending', 'story.gift.items.owed');
        return lines.join(' ');
    }

    /** "Oran Berry ×3, Reviver Seed ×1 and Max Elixir ×2", joined the way the active pack's language lists things. */
    private rowsText(rows: readonly { readonly itemId: string; readonly qty: number }[]): string {
        const parts = rows.map(row => this.rowText(row.itemId, row.qty));
        const lang = documentLocale(this.document);
        try {
            return new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts);
        } catch {
            return parts.join(', ');
        }
    }

    /** A refusal's line; an item gift accepted elsewhere says its items went there, not its Poké. */
    private refusalText(gift: PlayerGift, reason: GiftRefusal): string {
        if (reason === 'accepted-elsewhere' && gift.items !== null) return this.t('story.gift.refusal.acceptedElsewhereItems');
        return this.t(giftRefusalKey(reason));
    }

    /** "5,000", grouped the way the active pack's language writes numbers. */
    private formatNumber(value: number): string {
        const lang = documentLocale(this.document);
        try {
            return value.toLocaleString(lang);
        } catch {
            return String(value);
        }
    }

    protected nameAria(gift: PlayerGift): string {
        const parts = [this.name(gift)];
        const mon = gift.pokemon;
        if (!mon) return parts[0];
        if (mon.shiny) parts.push(this.t('story.gift.shinyAria'));
        if (mon.gender === 'M') parts.push(this.t('story.gift.maleAria'));
        if (mon.gender === 'F') parts.push(this.t('story.gift.femaleAria'));
        parts.push(this.t('story.gift.level', { level: mon.level }));
        return parts.join(', ');
    }

    protected genderGlyph(gift: PlayerGift): string | null {
        if (gift.pokemon?.gender === 'M') return '♂';
        if (gift.pokemon?.gender === 'F') return '♀';
        return null;
    }

    protected heldItemName(gift: PlayerGift): string | null {
        const id = gift.pokemon?.heldItem;
        if (!id) return null;
        return this.itemName(id);
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    private record(giftId: string, result: CardResult): void {
        this.results.update(results => new Map(results).set(giftId, result));
    }

    private replaceCard(next: PlayerGift): void {
        this.cards.update(cards => cards.map(card => (card.id === next.id ? next : card)));
    }

    private updateDraft(giftId: string, change: (draft: ReplyDraft) => ReplyDraft): void {
        this.drafts.update(drafts => new Map(drafts).set(giftId, change(drafts.get(giftId) ?? EMPTY_DRAFT)));
    }

    private focusAfterRender(id: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[id="${id}"]`)?.focus(), { injector: this.injector });
    }
}

