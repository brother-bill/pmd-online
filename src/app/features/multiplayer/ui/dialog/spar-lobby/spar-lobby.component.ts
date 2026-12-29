import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartySessionService } from '../../../services/party-session.service';
import { DojoSessionService } from '../../../services/dojo-session.service';
import type { SparBlockReason } from '../../../services/dojo-session.service';
import type { DojoHazards, DojoItems, DojoMode } from '../../../lib/dojo-ruleset';
import { teamLetter, teamShape } from '../../../lib/dojo-ruleset';
import { ACCOUNT_RESTRICTION } from '../../../../../core/services/online/account-restriction';
import { SparBettingComponent } from './spar-betting.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { freshSeed } from '../../../../../shared/lib/util/rng';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Sparring lobby (design doc 25 §6, doc 26 §3): seats, ready flags,
 * spectators, the ruleset, and Start.
 *
 * SCOPE NOTE — T5a's ruleset builder is not on this branch. The seat list
 * is the lobby host's replicated list (DojoSessionService, audit F5): Take
 * a seat is a request the host answers, so this view renders what the host
 * decided rather than what this client guessed. The ruleset is a compact
 * set of cycling controls rather than T5a's full builder, drop-in
 * replaceable — everything below reads DojoSessionService, so a richer
 * lobby swaps the view without touching the match.
 *
 * Accessibility (WCAG 2.2 AA): every control is a real focusable button, so
 * keyboard, gamepad (LibGamepadService drives the same buttons) and touch
 * are all first-class. Teams read as a LETTER plus a SHAPE, never a colour.
 * Ready/seated state is text, not styling. Refusals say which thing is
 * missing and are announced through a live region.
 */
@Component({
    selector: 'app-spar-lobby',
    standalone: true,
    imports: [LibGameButtonDirective, SparBettingComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="lobby">
            <p class="blurb">{{ t('story.dojo.lobby.blurb') }}</p>

            @if (session.unavailable()) {
            <p class="notice" role="status">{{ t(session.noWebRtc() ? 'story.party.dialog.no-webrtc' : 'story.dojo.lobby.offline') }}</p>
            }

            <!-- ─── seats ─── -->
            <h3 class="section">{{ t('story.dojo.lobby.seats') }}</h3>
            <ul class="seat-list">
                @for (seat of seatRows(); track seat.peerId) {
                <li class="seat">
                    <span class="team" aria-hidden="true">{{ seat.shape }}</span>
                    <span class="seat-name">
                        {{ seat.name }}
                        <span class="team-text">{{
                            t('story.dojo.lobby.team-label', { team: seat.letter })
                        }}</span>
                    </span>
                    <span class="seat-state">{{
                        seat.ready ? t('story.dojo.lobby.ready') : t('story.dojo.lobby.not-ready')
                    }}</span>
                </li>
                } @empty {
                <li class="seat empty">{{ t('story.dojo.lobby.seats-empty') }}</li>
                }
            </ul>

            <div class="row">
                @if (dojo.isSeated(session.selfId)) {
                <button
                    [disabled]="dojo.betting.active() || dojo.seatRequestPending()"
                    type="button"
                    libGameBtn variant="secondary"
                    (click)="leaveSeat()">
                    {{ t('story.dojo.lobby.leave-seat') }}
                </button>
                <button
                    [disabled]="dojo.betting.active()"
                    type="button"
                    libGameBtn variant="secondary"
                    [attr.aria-pressed]="selfReady()"
                    [attr.aria-disabled]="restriction.restricted() ? 'true' : null"
                    [attr.aria-describedby]="restriction.restricted() ? closedId : null"
                    (click)="toggleReady()">
                    {{ selfReady() ? '✓ ' : '' }}{{ t('story.dojo.lobby.ready-toggle') }}
                </button>
                } @else {
                <button
                    [disabled]="dojo.betting.active() || dojo.seatRequestPending()"
                    type="button"
                    libGameBtn variant="secondary"
                    [attr.aria-disabled]="restriction.restricted() ? 'true' : null"
                    [attr.aria-describedby]="restriction.restricted() ? closedId : null"
                    (click)="takeSeat()">
                    {{ t('story.dojo.lobby.take-seat') }}
                </button>
                }
            </div>
            <!-- aria-disabled, never [disabled]: whoever reaches the button hears why -->
            @if (restriction.restricted()) {
            <p class="notice" [id]="closedId">{{ t('story.dojo.lobby.restricted') }}</p>
            <button type="button" libGameBtn variant="secondary" class="why-closed" (click)="restriction.explain()">
                {{ t('player_notices.restriction.why') }}
            </button>
            }
            <!-- The lobby host decides every seat; until it answers, say so -->
            @if (dojo.seatRequestPending()) {
            <p class="hint" role="status">{{ t('story.dojo.lobby.seat-asking') }}</p>
            }

            <!-- Unseated party peers watch; they never join the fight. Each
                 one takes their own seat: nobody is seated on their behalf. -->
            <h3 class="section">{{ t('story.dojo.lobby.spectators') }}</h3>
            <ul class="seat-list">
                @for (peer of unseated(); track peer.peerId) {
                <li class="seat watching">
                    <span aria-hidden="true">👁</span>
                    <span class="seat-name">{{ peer.name }}</span>
                </li>
                } @empty {
                <li class="seat empty">{{ t('story.dojo.lobby.spectators-none') }}</li>
                }
            </ul>
            <p class="hint">{{ t('story.dojo.lobby.spectator-note') }}</p>

            <!-- ─── ruleset ─── -->
            <h3 class="section">{{ t('story.dojo.rules.title') }}</h3>
            <dl class="rules">
                <dt>{{ t('story.dojo.rules.mode') }}</dt>
                <dd>
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        (click)="cycleMode()">
                        {{ modeLabel() }}
                    </button>
                </dd>
                <dt>{{ t('story.dojo.rules.level-cap') }}</dt>
                <dd>
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        [attr.aria-pressed]="dojo.ruleset().levelSync"
                        (click)="toggleLevelSync()">
                        {{ syncLabel() }}
                    </button>
                    <!-- The cap is only offered while sync is on: a level
                         number sitting next to "no sync" reads as a rule
                         that still applies. -->
                    @if (dojo.ruleset().levelSync) {
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        (click)="cycleLevelCap()">
                        {{ t('common_units.level_dotted', { level: dojo.ruleset().levelCap }) }}
                    </button>
                    }
                </dd>
                <dt>{{ t('story.dojo.rules.items') }}</dt>
                <dd>
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        (click)="cycleItems()">
                        {{ itemsLabel() }}
                    </button>
                </dd>
                <dt>{{ t('story.dojo.rules.hazards') }}</dt>
                <dd>
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        (click)="cycleHazards()">
                        {{ hazardsLabel() }}
                    </button>
                </dd>
                <dt>{{ t('story.dojo.rules.turn-limit') }}</dt>
                <dd>{{ turnLimitLabel() }}</dd>
                <dt>{{ t('story.dojo.rules.best-of') }}</dt>
                <dd>
                    <button
                        [disabled]="dojo.betting.active()"
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        (click)="cycleBestOf()">
                        {{ dojo.ruleset().bestOf }}
                    </button>
                </dd>
            </dl>
            <p class="hint">
                {{
                    dojo.ruleset().levelSync
                        ? t('story.dojo.rules.level-cap-note')
                        : t('story.dojo.rules.no-sync-note')
                }}
            </p>

            <app-spar-betting />
            <!-- ─── start ─── -->
            <!-- The SAME two numbers the Mazes tab shows, off the same
                 ledger: what you hold, and what today's earn cap still
                 allows. Before this they were two unrelated counters that
                 both happened to print "12". -->
            <p class="tickets">
                {{
                    t('story.dojo.lobby.tickets', {
                        tickets: dojo.ticketsLeft(),
                        remaining: dojo.ticketsEarnableToday()
                    })
                }}
                <span class="hint">{{ t('story.dojo.lobby.tickets-shared') }}</span>
            </p>
            <button
                type="button"
                libGameBtn variant="secondary" class="start"
                [disabled]="blocked() !== null"
                (click)="start()">
                {{ t('story.dojo.lobby.start') }}
            </button>
            <!-- The refusal is announced, not merely shown: a greyed-out
                 button that will not explain itself is the failure mode -->
            <p class="notice" role="status">{{ blockedMessage() }}</p>
            <!-- A start some seat never received, or refused, is called off, not decided -->
            @if (dojo.abortedStart(); as aborted) {
            <p class="notice" role="status">
                {{ t(aborted.why === 'refused' ? 'story.dojo.lobby.aborted-refused' : 'story.dojo.match.aborted') }}
            </p>
            }
        </div>
    `,
    styles: [
        `
            .lobby {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .section {
                margin: 4px 0 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .blurb,
            .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .why-closed {
                align-self: flex-start;
            }

            .seat-list {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 3px;
            }

            .seat {
                display: flex;
                align-items: center;
                gap: 6px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 4px 8px;
            }

            .seat.empty {
                opacity: 0.6;
                justify-content: center;
            }

            .seat-name {
                flex: 1;
            }

            /* The shape is decorative reinforcement — the LETTER next to the
               name is what a screen reader announces and what survives
               greyscale */
            .team {
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .team-text,
            .seat-state {
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                margin-left: 4px;
            }

            .row {
                display: flex;
                gap: 4px;
            }

            .rules {
                display: grid;
                grid-template-columns: auto 1fr;
                gap: 3px 8px;
                margin: 0;
                align-items: center;
            }

            .rules dt {
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .rules dd {
                margin: 0;
            }

            .lib-game-btn.tiny {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px;
            }

            .tickets {
                margin: 4px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .start {
                align-self: stretch;
            }

            .start[disabled] {
                opacity: 0.5;
            }

            .notice {
                margin: 0;
                min-height: calc(14px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SparLobbyComponent {
    protected readonly session = inject(PartySessionService);
    protected readonly dojo = inject(DojoSessionService);
    protected readonly restriction = inject(ACCOUNT_RESTRICTION);
    /** The line that says why the seat is closed; one lobby is on screen at a time. */
    protected readonly closedId = 'spar-lobby-closed';
    private readonly trans = inject(TranslationService);

    /** Bumped by every lobby action so the derived views recompute. */
    private readonly revision = signal(0);

    protected readonly blocked = computed<SparBlockReason | null>(() => {
        this.revision();
        this.dojo.seats();
        this.dojo.ruleset();
        this.dojo.tickets();
        this.dojo.betting.pool();
        return this.dojo.blockReason();
    });

    /** Seats in seat order, with their team mark and ready state. */
    protected readonly seatRows = computed(() => {
        this.revision();
        const teams = this.dojo.teams();
        return this.dojo.seats().map(peerId => {
            const team = teams[peerId] ?? 'a';
            return {
                peerId,
                name: this.nameFor(peerId),
                letter: teamLetter(team),
                shape: teamShape(team),
                ready: this.dojo.isReady(peerId),
            };
        });
    });

    protected readonly unseated = computed(() => {
        this.revision();
        return this.dojo.spectators();
    });

    protected readonly selfReady = computed(() => {
        this.revision();
        return this.dojo.isReady(this.session.selfId);
    });

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    // Dynamic key families (registered in scripts/validate-story-keys.ts
    // VARIANTS): built as template literals so the validator's convention
    // for "keys a string scan cannot see" covers them
    protected modeLabel(): string {
        return this.t(`story.dojo.rules.mode-${this.dojo.ruleset().mode}`);
    }

    protected itemsLabel(): string {
        return this.t(`story.dojo.rules.items-${this.dojo.ruleset().items}`);
    }

    protected hazardsLabel(): string {
        return this.t(`story.dojo.rules.hazards-${this.dojo.ruleset().hazards}`);
    }

    protected turnLimitLabel(): string {
        const turns = this.dojo.ruleset().turnLimit;
        return turns > 0
            ? this.t('story.dojo.rules.turn-limit-value', { turns })
            : this.t('story.dojo.rules.turn-limit-none');
    }

    protected blockedMessage(): string {
        const reason = this.blocked();
        return reason === null ? '' : this.t(`story.dojo.lobby.blocked-${reason}`);
    }

    protected takeSeat(): void {
        this.dojo.takeSeat();
        this.revision.update(n => n + 1);
    }

    /** Standing up also un-readies: ready means "ready in this seat". */
    protected leaveSeat(): void {
        this.dojo.leaveSeat();
        this.revision.update(n => n + 1);
    }

    protected toggleReady(): void {
        this.dojo.setSelfReady(!this.selfReady());
        this.revision.update(n => n + 1);
    }

    protected cycleMode(): void {
        const order: DojoMode[] = ['1v1', '2v2', 'ffa'];
        this.cycle('mode', order, this.dojo.ruleset().mode);
    }

    protected cycleItems(): void {
        this.cycle('items', ['none', 'kit', 'bag'] as DojoItems[], this.dojo.ruleset().items);
    }

    protected syncLabel(): string {
        return this.t(
            this.dojo.ruleset().levelSync
                ? 'story.dojo.rules.level-sync-on'
                : 'story.dojo.rules.level-sync-off',
        );
    }

    /** Sync off = the unrestricted match: real levels, real moves, real bags. */
    protected toggleLevelSync(): void {
        this.dojo.setRuleset({ levelSync: !this.dojo.ruleset().levelSync });
        this.revision.update(n => n + 1);
    }

    protected cycleHazards(): void {
        const order: DojoHazards[] = ['none', 'traps', 'terrain', 'both'];
        this.cycle('hazards', order, this.dojo.ruleset().hazards);
    }

    protected cycleLevelCap(): void {
        // Coarse steps, clamped by normalizeRuleset — a level-by-level
        // spinner is T5a's builder, not this minimal lobby
        const steps = [5, 10, 20, 30, 50, 75, BALANCE.dojoLevelCapMax];
        const current = this.dojo.ruleset().levelCap;
        const next = steps.find(step => step > current) ?? steps[0];
        this.dojo.setRuleset({ levelCap: next });
        this.revision.update(n => n + 1);
    }

    protected cycleBestOf(): void {
        const current = this.dojo.ruleset().bestOf;
        const next = current + 2 > BALANCE.dojoBestOfMax ? 1 : current + 2;
        this.dojo.setRuleset({ bestOf: next });
        this.revision.update(n => n + 1);
    }

    protected async start(): Promise<void> {
        // The seed is rolled here and carried in dojoStart, so every seat
        // builds the identical arena (the shared run-seed trick, doc 25 §6)
        const seed = freshSeed({ nonZero: 'shift' });
        await this.dojo.start(seed);
        this.revision.update(n => n + 1);
    }

    private cycle<K extends 'mode' | 'items' | 'hazards', V extends string>(
        key: K,
        order: V[],
        current: V,
    ): void {
        const next = order[(order.indexOf(current) + 1) % order.length];
        this.dojo.setRuleset({ [key]: next });
        this.revision.update(n => n + 1);
    }

    private nameFor(peerId: string): string {
        if (peerId === this.session.selfId) return this.t('story.dojo.lobby.seat-you');
        return this.session.peers().find(p => p.peerId === peerId)?.name ?? peerId.slice(0, 6);
    }
}
