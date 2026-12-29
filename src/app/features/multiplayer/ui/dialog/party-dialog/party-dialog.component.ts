import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { TranslationService } from '@singularity/ngx-utils';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../services/party-session.service';
import { DojoSessionService } from '../../../services/dojo-session.service';
import { TurnCredentialsService } from '../../../services/turn-credentials.service';
import { OnlineConsentService } from '../../../../online-consent/services/online-consent.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { normalizeShareCode } from '../../../../../shared/lib/net/share-code';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { SparLobbyComponent } from '../spar-lobby/spar-lobby.component';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../../../shared/config/rank.config';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { openPartyStatus } from '../party-status-dialog/party-status-dialog.component';
import { ZosmaRowComponent } from '../../../../restaurant/ui/dialog/zosma-row/zosma-row.component';
import { openWorldRoster } from '../world-roster/world-roster-dialog.component';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { TradePromptService, type TradeBlock } from '../../../services/trade-prompt.service';
import type { TradeRequestRefusal } from '../../../services/trade-session.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { ACCOUNT_RESTRICTION } from '../../../../../core/services/online/account-restriction';
import { wareOfRow } from '../../../../../shared/lib/items/ware-trade';
import { TRADE_FURNITURE } from '../../../services/trade-furniture';
import { mayReclaim } from '../../../lib/trade/trade-machine';
import type { RequesterLedgerRow } from '../../../lib/trade-protocol';
import type { JoinUnanswered } from '../../../services/mp-event-log.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** Why every Trade button is off (doc 54 §6.1): the reason shown under the list. */
const TRADE_BLOCK_KEYS: Record<TradeBlock, string> = {
    busy: 'story.trade.blocked.busy',
    trading: 'story.trade.blocked.trading',
    'pending-full': 'story.trade.blocked.pendingFull',
    restricted: 'story.trade.blocked.restricted',
};

/** Why a press sent nothing after all: the state moved between the paint and the press. */
const TRADE_REFUSAL_KEYS: Record<TradeRequestRefusal, string> = {
    'not-started': 'story.trade.blocked.notStarted',
    absent: 'story.trade.blocked.absent',
    busy: 'story.trade.blocked.busy',
    trading: 'story.trade.blocked.trading',
    'pending-full': 'story.trade.blocked.pendingFull',
    restricted: 'story.trade.blocked.restricted',
};

/** One open escrow as the "unfinished trades" line reads it (doc 54 §6.4). */
interface UnfinishedTrade {
    readonly id: string;
    readonly name: string;
    /** "3 Oak Wood, 1 Big Apple". */
    readonly items: string;
    /** Past `reclaimAfterDays`: Take them back is offered. */
    readonly reclaimable: boolean;
}

let nextPartyDialogId = 0;

/**
 * "Play together" (doc 10 §2 session lifecycle): create a party (share the
 * code) or join with a friend's code. 2–4 players; entering a dungeon then
 * shares the run seed so everyone walks identical floors.
 *
 * The Spar tab (doc 25 §6) hangs off the same party: sparring needs exactly
 * the peers this dialog already gathered, so the seat list is the party
 * roster with seats on it.
 *
 * The Zosma row (doc 50 §7.3) sits above the party section and leaves it
 * exactly as it was: the world and a party are two rooms held at once, so a
 * player can be in either or both. With no world configured it renders
 * nothing.
 *
 * Each member row has a Trade button (doc 54 §6.1), and under the party
 * section a line lists the hand-overs still waiting on someone (§6.4). Both
 * are `TradePromptService`'s; the trade table itself opens over this dialog.
 * The buttons are `aria-disabled`, not `disabled`, while we are busy or
 * already trading, so a pad's focus can still land on one, and the reason
 * is one line under the list that each of them is described by.
 */
/**
 * The join notice's words. "Waiting" until `BALANCE.partyJoinNoPeerMs` has
 * passed with nobody there; then what to do about it (PMD-ONLINE-Y): check
 * the code and that the party is still open when a relay answered and found
 * nobody. When no relay delivered anything for the room (`no-signaling`,
 * after `BALANCE.partyNoSignalingMs`) nobody can say whether it is empty, so
 * the notice does not: the party service cannot be reached right now. Either
 * way the room stays open, so the notice says a teammate can still arrive.
 *
 * A teammate who answered and could not be reached (`no-route`) is a network
 * that blocks a direct path: two devices on one Wi-Fi with no hairpin and no
 * multicast, a school or work network, mobile data. The game's TURN relay
 * gets past most of those. Since 2026-12-06 api-time hands a guest a relay
 * set too (owner decision), so a player whose room holds one already has
 * what signing in would bring, and hears `no-route`. Only a guest whose room
 * holds none (an api-time from before guests, or no relay configured) is
 * told to sign in before Retry (`no-route-guest`, with a Sign in button).
 * `hasRelay` is "signed in, or the room holds TURN".
 */
export function joinNoticeKey(linked: boolean, unanswered: JoinUnanswered | null, hasRelay = true): string {
    if (linked) return 'story.party.join.connected';
    if (unanswered === 'no-peer') return 'story.party.join.no-peer';
    if (unanswered === 'no-signaling') return 'story.party.join.no-signaling';
    if (unanswered === 'no-route') return hasRelay ? 'story.party.join.no-route' : 'story.party.join.no-route-guest';
    return 'story.party.join.waiting';
}

@Component({
    selector: 'app-party-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        SparLobbyComponent,
        RankBadgeComponent,
        ZosmaRowComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.party.dialog.label')">
            <h2 class="title" pmdDialogHeader>{{ t('story.party.dialog.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                [ariaLabel]="t('story.party.dialog.tabs-aria')" />

            <div class="content">
            @if (tab() === 'spar') {
            <div
                role="tabpanel"
                [id]="strip.panelId('spar')"
                [attr.aria-labelledby]="strip.tabId('spar')">
                <app-spar-lobby />
            </div>
            } @else {
            <div
                role="tabpanel"
                [id]="strip.panelId('party')"
                [attr.aria-labelledby]="strip.tabId('party')">
            <app-zosma-row (rosterRequested)="openRoster()" />
            @if (session.unavailable()) {
            <p class="notice">{{ t(session.noWebRtc() ? 'story.party.dialog.no-webrtc' : 'story.party.dialog.unavailable') }}</p>
            } @if (session.isActive()) {
            <p class="code-row">
                {{ t('story.party.dialog.code-label') }} <strong class="code">{{ session.shareCode() }}</strong>
            </p>
            <p class="hint">{{ t('story.party.dialog.share-hint', { count: session.maxPlayers - 1 }) }}</p>
            <!-- The 2026-09-12 playtest found chat by not finding it. This is
                 the screen a player is already on when they want to talk to
                 the people they just invited, so it is where the shortcut
                 goes; the widget's own hint row is the other copy. -->
            <p class="hint">{{ chatHint() }}</p>
            <ul class="peer-list">
                <li class="peer self">{{ t('story.party.dialog.you') }}</li>
                @for (peer of session.peers(); track peer.peerId) {
                <li class="peer">
                    <app-rank-badge [rank]="rankBadge(peer)" />
                    <span class="peer-name">{{ peer.name }} ({{ peer.species }})</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="trade"
                        [attr.aria-disabled]="tradeBlockText() ? 'true' : null"
                        [attr.aria-describedby]="tradeBlockText() ? blockedId : null"
                        [attr.aria-label]="trans.instant('story.trade.buttonAria', { name: peer.name })"
                        (click)="trade(peer)">
                        {{ trans.instant('story.trade.button') }}
                    </button>
                </li>
                } @empty {
                <li class="peer waiting">{{ t('story.party.dialog.waiting-teammates') }}</li>
                }
            </ul>
            @if (session.peers().length > 0) {
            @if (tradeBlockText(); as reason) {
            <p class="trade-note blocked" [id]="blockedId">{{ reason }}</p>
            }
            @if (restriction.restricted()) {
            <button type="button" libGameBtn variant="secondary" class="trade why-closed" (click)="restriction.explain()">
                {{ trans.instant('player_notices.restriction.why') }}
            </button>
            }
            <p class="trade-note" role="status">{{ tradeNotice() }}</p>
            }
            <!-- HP, conditions and measured ping for everyone listed above:
                 the town's one live view of them since the town menu's
                 Connection row went (#6979). A join's attempts are Report a
                 bug's to carry, so nothing here opens them. -->
            <button type="button" libGameBtn variant="secondary" (click)="openStatus()">
                {{ trans.instant('story.party.status.open') }}
            </button>
            <button type="button" libGameBtn variant="secondary" (click)="leave()">{{ t('story.party.dialog.leave') }}</button>
            } @else {
            <button type="button" libGameBtn variant="secondary" (click)="create()">{{ t('story.party.dialog.create') }}</button>
            <!-- Its own group, a step below Create: the label is the field's
                 visible name (and its accessible one, through for/id), at the
                 body's size rather than a caption under the button above. -->
            <div class="join">
                <label class="join-label" [for]="codeInputId">{{ t('story.party.dialog.code-field') }}</label>
                <div class="join-row">
                    <!-- No maxlength: a pasted " QK7PW3 " or "QK7-PW3" is
                         longer than six, and truncating it before
                         normalizeShareCode repairs it rejects a good code. -->
                    <input
                        class="code-input"
                        [id]="codeInputId"
                        [value]="joinCode()"
                        (input)="joinCode.set(asInput($event).value)"
                        (keydown.enter)="join()"
                        autocapitalize="characters"
                        autocomplete="off"
                        spellcheck="false"
                        [placeholder]="t('story.party.dialog.code-placeholder')" />
                    <button type="button" libGameBtn variant="secondary" (click)="join()">{{ t('story.party.dialog.join') }}</button>
                </div>
            </div>
            } @if (session.refusedFull(); as code) {
            <!-- The session has already left: this replaces the join notice
                 rather than contradicting it. -->
            <p class="notice" role="alert">{{ fullNotice(code) }}</p>
            } @else if (joinNotice(); as text) {
            <!-- One element whose words follow the session: it says
                 "waiting" until a teammate's link is live, then "connected"
                 once — a single announcement, not one per transport step. -->
            <p class="notice join-notice" role="status">{{ text }}</p>
            @if (offerSignIn()) {
            <button type="button" libGameBtn variant="secondary" class="sign-in-join" (click)="signIn()">{{ t('story.party.dialog.sign-in') }}</button>
            }
            @if (canRetryJoin()) {
            <button type="button" libGameBtn variant="secondary" class="retry-join" (click)="retryJoin()">{{ t('story.party.dialog.retry') }}</button>
            }
            } @else if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            @if (unfinished().length > 0) {
            <section class="unfinished" [attr.aria-labelledby]="unfinishedId">
                <h3 class="unfinished-heading" [id]="unfinishedId">
                    {{ trans.instant('story.trade.pending.heading') }}
                </h3>
                <ul class="unfinished-list">
                    @for (row of unfinished(); track row.id) {
                    <li class="unfinished-row">
                        <p class="unfinished-text">
                            {{ trans.instant('story.trade.pending.line', { items: row.items, name: row.name }) }}
                        </p>
                        @if (row.reclaimable) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="reclaim"
                            [attr.aria-label]="trans.instant('story.trade.pending.reclaimAria', { items: row.items, name: row.name })"
                            (click)="takeBack(row)">
                            {{ trans.instant('story.trade.pending.reclaim') }}
                        </button>
                        }
                    </li>
                    }
                </ul>
            </section>
            }
            </div>
            }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 8px;
                /* The size every other dialog's action buttons use (the tabs
                   above are 12px too); unset, a game button inherits the
                   pane's 16px and Create and Join outsized the rest. */
                --lib-game-btn-font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
            }

            /* Hidden (no world configured) renders nothing, and takes no room. */
            app-zosma-row:not(:empty) {
                display: block;
                margin-bottom: 8px;
            }

            .code-row {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .code {
                color: var(--pmd-gold-bright);
                letter-spacing: 3px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .peer-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .peer {
                display: flex;
                align-items: center;
                gap: 4px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 5px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .peer-name {
                flex: 1;
            }

            .trade {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .trade-note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }

            .why-closed {
                align-self: flex-start;
            }

            .trade-note:empty {
                display: none;
            }

            .unfinished {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .unfinished-heading {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .unfinished-list {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .unfinished-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .unfinished-text {
                flex: 1;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .peer.self {
                border-color: var(--pmd-info);
            }

            .peer.waiting {
                opacity: 0.6;
            }

            .join {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 6px;
                padding-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .join-label {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .join-row {
                display: flex;
                gap: 6px;
                align-items: stretch;
            }

            .code-input {
                flex: 0 1 9em;
                min-width: 0;
                background: rgba(255, 255, 255, 0.1);
                border: 1px solid rgba(255, 255, 255, 0.4);
                border-radius: 4px;
                color: white;
                font: inherit;
                font-size: calc(14px * var(--ui-font-scale, 1));
                letter-spacing: 3px;
                text-transform: uppercase;
                padding: 6px 8px;
            }

            /* The example, legible (about 7:1 on the field) rather than the
               browser's faint grey, and not shouted in capitals twice. */
            .code-input::placeholder {
                color: rgba(255, 255, 255, 0.7);
                letter-spacing: 1px;
                text-transform: none;
                opacity: 1;
            }

            .notice {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class PartyDialogComponent {
    /**
     * Online only (a party pairs over public signaling relays): in the community build `DialogService.open`
     * shows the "not available in this build" notice instead
     * (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.party.dialog.label' } as const;

    private readonly inputDevice = inject(InputDeviceService);
    protected readonly trans = inject(TranslationService);
    private readonly dialogService = inject(DialogService);
    /**
     * The peer's rank badge — named, since the row says nothing else about
     * their rank. Older peers send the glyph without a tier; see
     * `PeerPresence.badge`.
     */
    protected rankBadge(peer: PeerPresence) {
        return rankBadgeView(peer.rankTier ?? 0, peer.badge);
    }

    /** One keyed line of this dialog, as a string. */
    protected t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }

    protected chatHint(): string {
        return this.trans.instant(this.inputDevice.isTouch() ? 'story.chat.hintTouch' : 'story.chat.hint', {
            key: this.inputDevice.choose('Y', 'SELECT'),
        });
    }

    /** `story.party.full` — the party we joined was already at the cap. */
    protected fullNotice(code: string): string {
        return this.trans.instant('story.party.full', { code, max: this.session.maxPlayers });
    }

    protected readonly session = inject(PartySessionService);
    private readonly dojo = inject(DojoSessionService);
    protected readonly trades = inject(TradePromptService);
    protected readonly restriction = inject(ACCOUNT_RESTRICTION);
    private readonly crashReports = inject(CrashReportService);
    private readonly furniture = inject(TRADE_FURNITURE);
    private readonly turnCredentials = inject(TurnCredentialsService);
    private readonly auth = inject(PmdAuthService);
    private readonly authFlow = inject(AuthFlowHostService);
    private readonly consent = inject(OnlineConsentService);

    private readonly uid = nextPartyDialogId++;
    /** The one reason line every disabled Trade button is described by. */
    protected readonly blockedId = `party-trade-blocked-${this.uid}`;
    protected readonly unfinishedId = `party-trade-unfinished-${this.uid}`;
    protected readonly codeInputId = `party-code-${this.uid}`;
    /** What the last Trade press came to, when it sent nothing. */
    protected readonly tradeNotice = signal('');

    protected readonly joinCode = signal('');
    protected readonly notice = signal('');
    /** The code `joinParty` opened a room for; the notice below reads the session for the rest. */
    protected readonly joinedCode = signal<string | null>(null);
    /**
     * `joinParty` resolving true means the ROOM opened, not that anybody is
     * in it — a Trystero room nobody else is in opens just the same. Whether
     * a teammate connected is the session's live-link state.
     *
     * A party service that cannot be reached is said of any room we are in,
     * joined here or not: one we created, one an invite opened, or this
     * dialog closed and opened again.
     */
    protected readonly joinNotice = computed(() => {
        if (this.unreachable()) {
            return String(this.trans.instant('story.party.join.no-signaling', { code: this.session.shareCode() }));
        }
        const code = this.joinedCode();
        if (code === null || this.session.shareCode() !== code) return null;
        return String(this.trans.instant(this.joinNoticeKey(), { code }));
    });
    private readonly unreachable = computed(() =>
        this.session.isActive() && this.session.joinUnanswered() === 'no-signaling' && !this.session.hasLivePeers());
    private readonly joinNoticeKey = computed(() =>
        joinNoticeKey(
            this.session.hasLivePeers(),
            this.session.joinUnanswered(),
            this.auth.isSignedIn() || this.session.turnInRoom() === true,
        ));
    /** A guest with no relay whose teammate could not be reached: signing in brings one (`no-route-guest`). */
    protected readonly offerSignIn = computed(() =>
        this.joinNotice() !== null && this.joinNoticeKey() === 'story.party.join.no-route-guest');

    /** The sign-in dialog over this one; Retry then joins with the TURN set the session brings. */
    protected signIn(): void {
        this.authFlow.openSignIn().catch(this.crashReports.reportRejection('PartyDialog.signIn'));
    }
    protected readonly tab = signal<'party' | 'spar'>('party');
    protected readonly tabs = [
        { key: 'party' as const, label: this.t('story.party.dialog.tab-party') },
        { key: 'spar' as const, label: this.t('story.party.dialog.tab-spar') },
    ];

    constructor() {
        // The lobby channels have to be live before the tab is opened —
        // a peer can toggle ready (or open a match) while we are still on
        // the Party tab, and that must not be missed
        this.dojo.listen();
        void this.dojo.refreshTickets();
        // Create and Join are both a join: fetch the TURN set while the
        // player reads the dialog, so the room opens with a relay (#1406
        // audit §3.4). Signed out, this asks for nothing.
        this.turnCredentials.prefetch();
    }

    protected asInput(event: Event): HTMLInputElement {
        return event.target as HTMLInputElement;
    }

    protected async create(): Promise<void> {
        this.joinedCode.set(null);
        // The online-play gate (`OnlineConsentService`): declining the notice
        // stays offline, and says nothing more here.
        if (!this.consent.allowedNow() && !(await this.consent.gate())) return;
        const code = await this.session.createParty({ retryOnce: true });
        this.notice.set(
            code
                ? this.t('story.party.dialog.created', { code })
                : this.t('story.party.dialog.no-signaling'),
        );
    }

    protected async join(): Promise<void> {
        const code = normalizeShareCode(this.joinCode());
        if (!code) {
            this.notice.set(this.t('story.party.dialog.bad-code'));
            return;
        }
        await this.openJoin(code);
    }

    /**
     * Retry is offered once the join notice says what went wrong
     * (`joinUnanswered`) and nobody is linked: it opens the same code afresh,
     * with its own one automatic retry, as Join did. A room this dialog did
     * not join (one we created) is reopened as it was.
     */
    protected readonly canRetryJoin = computed(() =>
        this.joinNotice() !== null && !this.session.hasLivePeers() && this.session.joinUnanswered() !== null);

    protected async retryJoin(): Promise<void> {
        const code = this.joinedCode();
        if (code !== null) {
            await this.openJoin(code);
            return;
        }
        if (!this.consent.allowedNow() && !(await this.consent.gate())) return;
        if (!(await this.session.reopenParty({ retryOnce: true }))) this.notice.set(this.t('story.party.dialog.no-signaling'));
    }

    private async openJoin(code: string): Promise<void> {
        this.joinedCode.set(null);
        if (!this.consent.allowedNow() && !(await this.consent.gate())) return;
        const joined = await this.session.joinParty(code, 'join', { retryOnce: true });
        this.joinedCode.set(joined ? code : null);
        this.notice.set(joined ? '' : this.t('story.party.dialog.no-signaling'));
    }

    protected openStatus(): void {
        openPartyStatus(this.dialogService);
    }

    protected openRoster(): void {
        openWorldRoster(this.dialogService);
    }

    /** Why a Trade press would send nothing, in words, or null while it would. */
    protected tradeBlockText(): string | null {
        const block = this.trades.blocked();
        return block === null
            ? null
            : String(this.trans.instant(TRADE_BLOCK_KEYS[block], { max: BALANCE.trade.maxPending }));
    }

    /** Ask this member to trade; the table opens over this dialog once the ask is out. */
    protected trade(peer: PeerPresence): void {
        if (this.trades.blocked() !== null) return;
        this.tradeNotice.set('');
        this.trades
            .request(peer.peerId)
            .then(outcome => {
                if (outcome === 'asked') return;
                this.tradeNotice.set(
                    String(
                        this.trans.instant(TRADE_REFUSAL_KEYS[outcome], {
                            name: peer.name,
                            max: BALANCE.trade.maxPending,
                        }),
                    ),
                );
            })
            .catch(this.crashReports.reportRejection('PartyDialogComponent.trade'));
    }

    /** The ledger's open escrows, oldest first, as the "unfinished trades" line reads them. */
    protected readonly unfinished = computed<UnfinishedTrade[]>(() => {
        const now = Date.now();
        return this.trades.pending().map(row => ({
            id: row.id,
            name: row.peerName,
            items: this.itemList(row),
            reclaimable: mayReclaim(row, now),
        }));
    });

    private goodName(itemId: string): string {
        const ware = wareOfRow(itemId);
        return ware === null ? itemNameText(itemId, (key, params) => this.t(key, params)) : this.furniture.name(ware);
    }

    private itemList(row: RequesterLedgerRow): string {
        return row.out
            .map(([itemId, qty]) =>
                this.t('story.trade.pending.item', {
                    count: qty,
                    item: this.goodName(itemId),
                }),
            )
            .join(', ');
    }

    /**
     * "Take them back" (doc 54 §4.4), behind a yes/no that says the risk:
     * if the partner did take the hand-over, this side now exists twice and
     * theirs is lost. Focus starts on keeping the wait.
     */
    protected async takeBack(row: UnfinishedTrade): Promise<void> {
        const agreed = await this.dialogService.confirm({
            title: String(this.trans.instant('story.trade.pending.confirm.title')),
            body: String(this.trans.instant('story.trade.pending.confirm.body', { name: row.name })),
            confirmLabel: String(this.trans.instant('story.trade.pending.confirm.yes')),
            cancelLabel: String(this.trans.instant('story.trade.pending.confirm.no')),
            defaultTo: 'cancel',
        });
        if (!agreed) return;
        await this.trades.reclaim(row.id);
    }

    protected async leave(): Promise<void> {
        this.joinedCode.set(null);
        await this.session.leaveParty();
        this.notice.set(this.t('story.party.dialog.left'));
    }
}
