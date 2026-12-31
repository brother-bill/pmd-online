import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    InjectionToken,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../../../../core/services/asset.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { MINIGAME_VISITS } from '../../../../../core/services/play-numbers/minigame-visits';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { TYPE_LABEL_KEYS } from '../../../../../shared/config/type-labels.config';
import { friendAreaNameKey, isFriendAreaSlug } from '../../../../../shared/lib/camp-housing/camps.config';
import type { MinigameDef } from '../../../../../shared/lib/minigames/minigame-def';
import { mixSeed } from '../../../../../shared/lib/util/rng';
import {
    SENTRY_DUTY_KEYS,
    revealedClues,
    sentryDutyDef,
    sentryDutyMaxScore,
    sentryDutyReward,
    sentryDutySeed,
    type SentryDutyClue,
    type SentryDutyMove,
    type SentryDutyReward,
    type SentryDutyState,
} from '../../../lib/sentry-duty/sentry-duty';
import { claimSentryDutyDay, sentryDutyPaidToday } from '../../../lib/sentry-duty/sentry-duty-day';
import { loadSentryFootprint, sentryDutyFootprint } from '../../../lib/sentry-duty/sentry-duty-footprints';
import { loadSentrySilhouette } from '../../../lib/sentry-duty/sentry-duty-silhouette';

/** Where the watch is: offered, being played, or over. */
export type SentryDutyPhase = 'loading' | 'intro' | 'watch' | 'done';

/** What the dialog hands back: the last finished watch, or undefined. */
export interface SentryDutyOutcome {
    score: number;
    /** True when the watch was today's paid one. */
    paid: boolean;
    /** What it paid; null for practice. */
    reward: SentryDutyReward | null;
}

/**
 * A visitor's silhouette: a data URL of the species' sprite painted in one
 * flat ink (`loadSentrySilhouette`), or null for the blank shape. A token so
 * a spec can stand in for the canvas, which jsdom does not have.
 */
export const SENTRY_SILHOUETTES = new InjectionToken<(species: string) => Promise<string | null>>('SENTRY_SILHOUETTES', {
    providedIn: 'root',
    factory: () => {
        const assets = inject(AssetService);
        const options = { resolveUrl: (rel: string) => assets.getAssetUrl(rel) };
        return (species: string) => loadSentrySilhouette(options, species);
    },
});

/**
 * A visitor's footprint print: the card's CDN key → the print repainted as a
 * data URL (`loadSentryFootprint`), or null when it cannot be had. A token
 * for the same reason as `SENTRY_SILHOUETTES`.
 */
export const SENTRY_FOOTPRINTS = new InjectionToken<(key: string) => Promise<string | null>>('SENTRY_FOOTPRINTS', {
    providedIn: 'root',
    factory: () => {
        const assets = inject(AssetService);
        const options = { resolveUrl: (key: string) => assets.getAssetUrl(key) };
        return (key: string) => loadSentryFootprint(options, key);
    },
});

/** The footprint card beside the silhouette: a print, or the bare sand of a visitor that leaves none. */
export type SentryFootprintCard = { readonly blank: false; readonly url: string } | { readonly blank: true };

/** The make-room panel's `story.grant.from.*` suffix for the day's item. */
export const SENTRY_DUTY_GRANT_SOURCE = 'sentry';

/**
 * Sentry Duty (doc 87 §5): Sentret's gate watch on the guild hall's floor,
 * on the pure seeded engine in `features/town/lib/sentry-duty/`.
 *
 * Ten visitors come to the gate one at a time. The clues arrive one per
 * wrong name, vague to exact; naming the visitor on the first clue earns 3,
 * then 2, then 1, and the last choice standing pays nothing. Loudred, on
 * the gate with Sentret, shouts each answer in its result line.
 *
 * **One paid watch a day.** The day's watch is the engine's seeded deal for
 * this player (`sentryDutySeed`), and it is taken in the town records'
 * `ticketDay` map when it STARTS (`claimSentryDutyDay`, which says why).
 * It pays at the end through the existing grant paths: the item through
 * `ItemGrantService` under the grant id `sentry-duty:<day>` with the
 * explicit source `sentry`, Poké through `earnMoney` and rank points through
 * `awardRp`. Every later watch that day is practice, on a fresh deal, and
 * pays nothing.
 *
 * **No timer.** Nothing here runs on a clock: a visitor waits at the gate
 * for as long as the player thinks.
 *
 * **Accessibility (WCAG 2.2 AA).** The four choices are `libGameBtn`
 * cards, so a keyboard (Tab, arrows, Enter and Space), the pad (the dialog
 * layer's roving d-pad and A) and a tap all name a visitor. A ruled-out
 * choice stays a focusable stop marked `aria-disabled`, so a wrong press
 * never drops focus onto the page. The score and every result (each wrong
 * name, each named visitor and the end of the watch) go to one
 * `role="status"` region. The visitor's silhouette is decoration over the
 * text clue it comes with; its walk-in is skipped under reduced motion.
 *
 * **The silhouette never gives the answer away.** It is the species'
 * SPRITE painted in one ink (`sentry-duty-silhouette.ts`), so the image
 * itself holds no color; it cannot be dragged, selected or long-pressed
 * (pointer events pass through it), and no attribute names the species.
 *
 * **The footprint sits beside it** (owner 2026-12-20,
 * `sentry-duty-footprints.ts`): the print on a sand card the dialog draws,
 * or the bare sand for a visitor that leaves no footprint, captioned so the
 * empty card reads as a clue and not as missing art. A species with no card
 * gets no slot at all, and a print that has not loaded shows nothing (never
 * the bare sand, which would say the wrong thing). Like the silhouette it is
 * decoration over the text clue, and repainted so its `src` names nothing.
 */
@Component({
    selector: 'app-sentry-duty-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, NgTemplateOutlet, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.sentry_duty.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.sentry_duty.title') }}</h2>

            <p class="speaker" pmdDialogHeader>
                <span class="who">{{ t('story.sentry_duty.ui.clerk') }}:</span>
                {{ speakerLine() }}
            </p>

            @switch (phase()) {
                @case ('intro') {
                    <p class="rules">{{ t('story.sentry_duty.ui.rules') }}</p>
                    <p class="pay" [class.practice]="!paidAvailable()">
                        {{ t(paidAvailable() ? 'story.sentry_duty.ui.paid' : 'story.sentry_duty.ui.practice') }}
                    </p>
                }
                @case ('watch') {
                    <div class="gate">
                        <!-- Each visitor swaps the branch, so the shape is a new
                             element and walks in again; nothing waits on the walk. -->
                        <div class="visitor" aria-hidden="true">
                            @if (visitorParity() === 0) {
                                <ng-container [ngTemplateOutlet]="shape" />
                            } @else {
                                <ng-container [ngTemplateOutlet]="shape" />
                            }
                        </div>
                        @if (footprint(); as card) {
                            <div class="footprint" aria-hidden="true">
                                <span class="sand" [class.blank]="card.blank">
                                    @if (!card.blank) {
                                        <img class="print" [src]="card.url" alt="" draggable="false" />
                                    }
                                </span>
                                <span class="footprint-caption">
                                    {{ t(card.blank ? 'story.sentry_duty.ui.no_footprint' : 'story.sentry_duty.ui.footprint') }}
                                </span>
                            </div>
                        }
                        <ng-template #shape>
                            @if (silhouetteUrl(); as url) {
                                <img class="silhouette" [class.walk-in]="walkIn()" [src]="url" alt="" draggable="false" />
                            } @else {
                                <span class="silhouette-blank" [class.walk-in]="walkIn()"></span>
                            }
                        </ng-template>
                        <div class="clue-box">
                            <h3 class="clues-title">{{ t('story.sentry_duty.ui.clues') }}</h3>
                            <ol class="clues">
                                @for (clue of clues(); track $index) {
                                    <li class="clue">{{ clue }}</li>
                                }
                            </ol>
                        </div>
                    </div>
                }
                @case ('done') {
                    <ul class="summary">
                        @for (line of summary(); track $index) {
                            <li>{{ line }}</li>
                        }
                    </ul>
                }
            }

            <!-- The one announcement channel: the score, each result, the end. -->
            <p class="announce" role="status">{{ announcement() }}</p>

            <div class="footer" pmdDialogFooter>
                @switch (phase()) {
                    @case ('intro') {
                        <button type="button" libGameBtn class="action" data-sentry-start (click)="start()">
                            {{ t('story.sentry_duty.ui.start') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="leave()">
                            {{ t('story.sentry_duty.ui.not_now') }}
                        </button>
                    }
                    @case ('watch') {
                        <ul class="choices" [attr.data-pmd-hold-subject]="state()?.current" [attr.aria-label]="t('story.sentry_duty.ui.choose')">
                            @for (choice of choices(); track $index) {
                                <li>
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="card"
                                        class="choice"
                                        [attr.aria-disabled]="choice.ruledOut ? 'true' : null"
                                        [attr.aria-label]="choice.label"
                                        (click)="name(choice.species)"
                                    >
                                        <span class="choice-name">{{ choice.species }}</span>
                                        @if (choice.ruledOut) {
                                            <span class="choice-out">{{ t('story.sentry_duty.ui.ruled_out') }}</span>
                                        }
                                    </button>
                                </li>
                            }
                        </ul>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="leave()">
                            {{ t('story.sentry_duty.ui.leave') }}
                        </button>
                    }
                    @case ('done') {
                        <button type="button" libGameBtn class="action" data-sentry-again (click)="start()">
                            {{ t('story.sentry_duty.ui.again') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="leave()">
                            {{ t('story.sentry_duty.ui.done') }}
                        </button>
                    }
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }
            .title {
                margin: 0 0 4px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .speaker {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .who {
                color: var(--pmd-gold-bright);
            }
            .rules,
            .pay,
            .summary,
            .clue {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .rules {
                margin: 0 0 6px;
            }
            .pay {
                margin: 0 0 8px;
                border-left: 2px solid var(--pmd-gold);
                padding-left: 6px;
            }
            .pay.practice {
                border-left-color: var(--pmd-info);
            }
            .summary {
                margin: 0 0 8px;
                padding-left: 16px;
            }
            .gate {
                display: flex;
                gap: 10px;
                align-items: flex-start;
                margin-bottom: 6px;
            }
            .visitor {
                flex: 0 0 auto;
                width: 64px;
                height: 64px;
                overflow: hidden;
                /* Nothing to drag, select, save or long-press: a press
                   lands on the pane behind the shape. */
                pointer-events: none;
                user-select: none;
                -webkit-user-select: none;
                -webkit-user-drag: none;
                -webkit-touch-callout: none;
            }
            .silhouette,
            .silhouette-blank {
                display: block;
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
                pointer-events: none;
                -webkit-user-drag: none;
            }
            /* A shape at the gate, never a face: the sprite comes already
               painted in ink, cropped to the body and fitted to the box.
               The picture is decoration over the text clue it arrives with. */
            .silhouette {
                object-fit: contain;
                opacity: 0.85;
            }
            .silhouette-blank {
                background: var(--pmd-panel-bg, transparent);
                border-radius: 50%;
                opacity: 0.4;
            }
            /* The visitor walking up to the gate. Bound only when the player
               has not asked for reduced motion, and --ui-motion-shift (0
               under the app's opt-out) takes the travel out besides. */
            .walk-in {
                animation: sentry-walk-in 450ms ease-out;
            }
            @keyframes sentry-walk-in {
                from {
                    opacity: 0;
                    transform: translateX(calc(48px * var(--ui-motion-shift, 1)));
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }
            /* The footprint card: the print on packed sand, drawn here at
               2x the 32 px art (doc 87 section 5.3). The sand's grain edge is
               an inset ring so the print keeps the whole 64 px box. */
            .footprint {
                flex: 0 0 auto;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                width: 64px;
                pointer-events: none;
                user-select: none;
                -webkit-user-select: none;
                -webkit-user-drag: none;
                -webkit-touch-callout: none;
            }
            .sand {
                display: block;
                width: 64px;
                height: 64px;
                background: #d9bf8c;
                box-shadow: inset 0 0 0 2px #c9ab74;
                border-radius: 2px;
            }
            .print {
                display: block;
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
                pointer-events: none;
                -webkit-user-drag: none;
            }
            .footprint-caption {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                text-align: center;
            }
            .clue-box {
                flex: 1 1 auto;
                min-width: 0;
            }
            .clues-title {
                margin: 0 0 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                text-transform: uppercase;
                letter-spacing: 0.08em;
                opacity: 0.8;
            }
            .clues {
                margin: 0;
                padding-left: 16px;
            }
            .announce {
                margin: 0 0 6px;
                min-height: calc(13px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-gold-bright);
            }
            .footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: wrap;
            }
            .choices {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 6px;
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1 1 100%;
            }
            .choice {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 2px;
                width: 100%;
                /* 44px pointer target (WCAG 2.5.8) before the pane zoom. */
                min-height: calc(44 * var(--ui-real-px, 1px));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                padding: 6px 8px;
            }
            .choice[aria-disabled='true'] {
                opacity: 0.55;
            }
            .choice-out {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
            }
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 12px;
            }
        `,
    ],
})
export class SentryDutyDialogComponent {
    private readonly dialogRef = inject<DialogRef<SentryDutyOutcome | undefined>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly clock = inject(ServerClock);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly silhouettes = inject(SENTRY_SILHOUETTES);
    private readonly footprints = inject(SENTRY_FOOTPRINTS);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    /** This stay at the gate, for the player numbers. A round of it is a whole watch, paid or practice. */
    private readonly visit = inject(MINIGAME_VISITS).open('sentry-duty');
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    protected readonly phase = signal<SentryDutyPhase>('loading');
    /** Today's paid watch is still to be taken. */
    protected readonly paidAvailable = signal(false);
    protected readonly state = signal<SentryDutyState | null>(null);
    protected readonly announcement = signal('');
    protected readonly summary = signal<readonly string[]>([]);
    /** Each visitor species' painted silhouette (a data URL), once loaded. */
    private readonly silhouetteUrls = signal<Readonly<Record<string, string>>>({});
    /** Each footprint card's repainted print (a data URL) by CDN key, once loaded. */
    private readonly footprintUrls = signal<Readonly<Record<string, string>>>({});
    /** Prints that could not be had this visit: asked for once, not on every deal. */
    private readonly footprintMisses = new Set<string>();

    /** The game day the dialog opened on: the paid watch belongs to it. */
    private dayKey = '';
    private daySeed = 0;
    private def: MinigameDef<SentryDutyState, SentryDutyMove> | null = null;
    /** The watch on the board is today's paid one. */
    private paidWatch = false;
    /** Practice watches dealt this visit, each on its own seed. */
    private practiceCount = 0;
    /** A start is taking the day: a second press must not deal twice. */
    private starting = false;
    private outcome: SentryDutyOutcome | undefined;

    /** Resolves once the save has been read and the watch can be offered. */
    readonly ready: Promise<void>;

    constructor() {
        this.destroyRef.onDestroy(() => this.visit.close());
        this.ready = this.load().catch(error => {
            this.crashReports.reportRejection('sentry-duty/load')(error);
            // A save that cannot be read still offers practice: nothing is paid.
            this.def ??= sentryDutyDef([]);
            this.paidAvailable.set(false);
            this.phase.set('intro');
        });
    }

    /** Which of the two shape branches the visitor at the gate takes (0 or 1). */
    protected readonly visitorParity = computed(() => (this.state()?.current ?? 0) % 2);

    /** The walk-in plays unless the player asked for reduced motion. */
    protected readonly walkIn = computed(() => !this.uiSettings.reduceMotion());

    /** Sentret's line: the offer, the watch, the sign-off. Loudred's shouts are the result lines. */
    protected readonly speakerLine = computed(() => {
        switch (this.phase()) {
            case 'loading':
                return '';
            case 'intro':
                return this.t(this.paidAvailable() ? 'story.sentry_duty.sentret.offer' : 'story.sentry_duty.sentret.practice');
            case 'watch':
                return this.t('story.sentry_duty.sentret.watch');
            case 'done':
                return this.t('story.sentry_duty.sentret.done');
        }
    });

    /** The visitor at the gate's clues so far, as sentences. */
    protected readonly clues = computed(() => {
        const state = this.state();
        return state ? revealedClues(state).map(clue => this.clueText(clue)) : [];
    });

    protected readonly choices = computed(() => {
        const state = this.state();
        const visitor = state?.visitors[state.current];
        if (!state || !visitor) return [];
        return visitor.choices.map(species => {
            const ruledOut = state.removed.includes(species);
            return {
                species,
                ruledOut,
                label: this.t(ruledOut ? SENTRY_DUTY_KEYS.ruledOut : SENTRY_DUTY_KEYS.choice, { species }),
            };
        });
    });

    /** The visitor's silhouette, once a clue that carries it is showing. */
    protected readonly silhouetteUrl = computed(() => {
        const state = this.state();
        const visitor = state?.visitors[state.current];
        if (!state || !visitor) return null;
        if (!revealedClues(state).some(clue => clue.silhouette)) return null;
        return this.silhouetteUrls()[visitor.answer] ?? null;
    });

    /**
     * The visitor's footprint card, beside the silhouette and on the same
     * clue: the bare sand for a visitor that leaves no footprint, the print
     * once it has loaded, and nothing for a species with no card.
     */
    protected readonly footprint = computed((): SentryFootprintCard | null => {
        const state = this.state();
        const visitor = state?.visitors[state.current];
        if (!state || !visitor) return null;
        if (!revealedClues(state).some(clue => clue.silhouette)) return null;
        const footprint = sentryDutyFootprint(visitor.answer);
        if (!footprint) return null;
        if (footprint.kind === 'blank') return { blank: true };
        const url = this.footprintUrls()[footprint.key];
        return url ? { blank: false, url } : null;
    });

    /** Deal a watch: today's paid one if it is still to be taken, else practice. */
    protected async start(): Promise<void> {
        if (this.phase() === 'watch' || this.phase() === 'loading' || this.starting) return;
        const def = this.def;
        if (!def) return;
        this.starting = true;
        try {
            await this.deal(def);
        } finally {
            this.starting = false;
        }
    }

    private async deal(def: MinigameDef<SentryDutyState, SentryDutyMove>): Promise<void> {
        let paid = false;
        if (this.paidAvailable()) {
            // Taken BEFORE the deal is shown (sentry-duty-day.ts says why).
            // A refusal is another tab, or a reopen, that took it first.
            const today = this.dayKey;
            paid = await this.save.mutateTownRecords(current => {
                const claim = claimSentryDutyDay(current.ticketDay, today);
                return { patch: claim.paid ? { ticketDay: claim.ticketDay } : {}, result: claim.paid };
            });
            if (this.destroyRef.destroyed) return;
            this.paidAvailable.set(false);
        }
        this.paidWatch = paid;
        const seed = paid ? this.daySeed : mixSeed(this.daySeed, ++this.practiceCount);
        const state = def.init(seed, 1);
        this.state.set(state);
        this.outcome = undefined;
        this.phase.set('watch');
        this.visit.roundStarted();
        void this.preloadSilhouettes(state);
        void this.preloadFootprints(state);
        this.announcement.set(
            [paid ? '' : this.t('story.sentry_duty.ui.practice_start'), this.visitorLine(state)]
                .filter(Boolean)
                .join(' '),
        );
        this.focusAfterRender('button.choice');
    }

    /** Name the visitor at the gate. A ruled-out choice does nothing. */
    protected name(species: string): void {
        const def = this.def;
        const state = this.state();
        if (!def || !state || this.phase() !== 'watch') return;
        if (!def.legal(state, 0).some(move => move.species === species)) return;
        const visitor = state.visitors[state.current];
        const next = def.apply(state, 0, { species });
        this.state.set(next);
        if (next.current === state.current) {
            // Wrong: that choice is ruled out and the next clue shows.
            const clue = revealedClues(next).at(-1);
            this.announcement.set(
                [this.t('story.sentry_duty.result.wrong', { species }), clue ? this.clueText(clue) : '']
                    .filter(Boolean)
                    .join(' '),
            );
            return;
        }
        // Right: Loudred shouts it, the points land, the next visitor walks up.
        const result = next.results.at(-1);
        const parts = [
            this.t('story.sentry_duty.loudred.shout', { species: visitor.answer }),
            result && result.points > 0
                ? this.t('story.sentry_duty.result.points', { points: result.points })
                : this.t('story.sentry_duty.result.none'),
            this.t('story.sentry_duty.result.score', { score: next.score, max: sentryDutyMaxScore() }),
        ];
        if (def.terminal(next)) {
            parts.push(this.t(SENTRY_DUTY_KEYS.end));
            this.announcement.set(parts.join(' '));
            void this.finish(next).catch(this.crashReports.reportRejection('sentry-duty/finish'));
            return;
        }
        parts.push(this.visitorLine(next));
        this.announcement.set(parts.join(' '));
    }

    /** Close, handing back the last finished watch (undefined: none). */
    protected leave(): void {
        this.dialogRef.close(this.outcome);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async load(): Promise<void> {
        const today = this.clock.gameDay();
        const [profile, roster, town] = await Promise.all([
            this.save.getProfile(),
            this.save.getRoster(),
            this.save.getTownRecords(),
        ]);
        this.dayKey = today;
        // One deal a day per save: the hero's roster id is minted once and
        // travels with the save, so the same player gets the same paid watch
        // on any device.
        this.daySeed = sentryDutySeed(today, profile.heroRosterId ?? profile.id);
        this.def = sentryDutyDef(roster.map(entry => entry.species));
        this.paidAvailable.set(!sentryDutyPaidToday(town.ticketDay, today));
        this.phase.set('intro');
        this.focusAfterRender('[data-sentry-start]');
    }

    /** The watch is over: say so, and pay today's watch. */
    private async finish(state: SentryDutyState): Promise<void> {
        const paid = this.paidWatch;
        this.paidWatch = false;
        this.visit.roundEnded('done');
        const reward = paid ? sentryDutyReward(state.score) : null;
        this.outcome = { score: state.score, paid, reward };
        const lines = [this.t('story.sentry_duty.done.score', { score: state.score, max: sentryDutyMaxScore() })];
        if (reward) {
            lines.push(
                this.t('story.sentry_duty.done.paid', {
                    poke: reward.poke,
                    item: itemNameText(reward.itemId, (key, params) => this.t(key, params)),
                }),
            );
            if (reward.rankPoints > 0) {
                lines.push(this.t('story.sentry_duty.done.rank', { points: reward.rankPoints }));
            }
        } else {
            lines.push(this.t('story.sentry_duty.done.practice'));
        }
        this.summary.set(lines);
        this.phase.set('done');
        this.focusAfterRender('[data-sentry-again]');
        if (reward) await this.pay(reward);
    }

    /**
     * Credit the paid watch. The day was taken when it started, so this runs
     * once a day. The item is OWED through the grant ledger, not pushed into
     * the bag: a full bag would leave it nowhere to go with the day spent.
     */
    private async pay(reward: SentryDutyReward): Promise<void> {
        const delivery = await this.grants.grant({
            id: `sentry-duty:${this.dayKey}`,
            itemId: reward.itemId,
            source: SENTRY_DUTY_GRANT_SOURCE,
            interactive: false,
        });
        if (reward.poke > 0) await this.save.earnMoney(reward.poke);
        const crossed = reward.rankPoints > 0 ? (await this.save.awardRp(reward.rankPoints)).crossed : [];
        this.sync.markDirty();
        // A rank-up's prizes are queued too: place them now, while a modal
        // is safe, and ask for room only if something does not fit.
        if ((delivery === 'pending' || crossed.length > 0) && !this.destroyRef.destroyed) {
            await this.grants.drain({ interactive: true });
        }
    }

    private visitorLine(state: SentryDutyState): string {
        const visitor = state.visitors[state.current];
        if (!visitor) return '';
        const first = revealedClues(state)[0];
        return [
            this.t('story.sentry_duty.ui.visitor', { visitor: state.current + 1, total: state.visitors.length }),
            first ? this.clueText(first) : '',
        ]
            .filter(Boolean)
            .join(' ');
    }

    /** A clue as a sentence: a type or a Friend Area named in the player's language. */
    private clueText(clue: SentryDutyClue): string {
        const params: Record<string, string | number> = { ...clue.params };
        for (const name of ['type', 'type2'] as const) {
            const type = params[name];
            if (typeof type === 'string') {
                const key = TYPE_LABEL_KEYS[type as keyof typeof TYPE_LABEL_KEYS];
                if (key) params[name] = this.t(key);
            }
        }
        const area = params['area'];
        if (typeof area === 'string' && isFriendAreaSlug(area)) params['area'] = this.t(friendAreaNameKey(area));
        return this.t(clue.key, params);
    }

    /** Paint every visitor's silhouette, in the order they come. Decoration: a miss is a blank shape. */
    private async preloadSilhouettes(state: SentryDutyState): Promise<void> {
        for (const visitor of state.visitors) {
            if (this.destroyRef.destroyed) return;
            if (this.silhouetteUrls()[visitor.answer]) continue;
            try {
                const url = await this.silhouettes(visitor.answer);
                if (url) this.silhouetteUrls.update(urls => ({ ...urls, [visitor.answer]: url }));
            } catch {
                /* no sprite: the blank shape and the text clues carry it */
            }
        }
    }

    /** Repaint every visitor's footprint print, in the order they come. Decoration: a miss shows no card. */
    private async preloadFootprints(state: SentryDutyState): Promise<void> {
        for (const visitor of state.visitors) {
            if (this.destroyRef.destroyed) return;
            const footprint = sentryDutyFootprint(visitor.answer);
            if (footprint?.kind !== 'print') continue;
            const { key } = footprint;
            if (this.footprintUrls()[key] || this.footprintMisses.has(key)) continue;
            try {
                const url = await this.footprints(key);
                if (url) this.footprintUrls.update(urls => ({ ...urls, [key]: url }));
                else this.footprintMisses.add(key);
            } catch {
                /* not on the CDN yet, or a failed fetch: no card, and the text clues carry it */
                this.footprintMisses.add(key);
            }
        }
    }

    /** Put focus on the phase's first control once it is drawn: the old one just left the DOM. */
    private focusAfterRender(selector: string): void {
        afterNextRender(
            {
                write: () => {
                    if (this.destroyRef.destroyed) return;
                    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
                },
            },
            { injector: this.injector },
        );
    }
}
