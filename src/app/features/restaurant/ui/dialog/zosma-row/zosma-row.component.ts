import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { WorldDirectoryService } from '../../../../multiplayer/services/world-directory.service';
import { WorldConfigService } from '../../../../multiplayer/services/world-config.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { PopulationService } from '../../../../multiplayer/services/population.service';
import { POPULATION_KEYS, populationStats } from '../../../../../shared/lib/population/population';
import { NgTemplateOutlet } from '@angular/common';
import { worldCountTone, zosmaRowView, type WorldCountTone, type ZosmaRowView } from './zosma-row-view';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** One world's head count as the row draws it: "In Zosma: 23 of 50", or "In Zosma: 50 of 50, full". */
interface WorldCount {
    /** "In Zosma:", the world the count is of. */
    where: string;
    number: string;
    tone: WorldCountTone;
    /** "of 50", or "of 50, full" at the cap. */
    cap: string;
    /** "23 players in Zosma, 50 at most": what a screen reader hears in place of the visible parts. */
    label: string;
}

/**
 * The Zosma row (doc 50 §7.3, §12): "Zosma (the shared town where players
 * meet)", then "In Zosma: 23 of 50" with Join or Leave, and a face for every refusal — sign in, full (plus the next world's row), update,
 * unavailable — or nothing at all when no world is configured or the beta
 * gate is shut.
 *
 * It sits ABOVE the party section in Play Together and changes nothing in
 * it: the world and the party are two rooms held at once (§7), so a player
 * can join Zosma, a party, or both. It also heads the world roster, which is
 * why the roster button can be switched off. The button asks its host to
 * open the roster (`rosterRequested`) rather than opening it, because the
 * roster embeds this row and the two must not import each other.
 *
 * Under the status line, the game's own counts (owner 2026-11-03): "1,234
 * rescue teams" and "37 playing now", two stats from `PopulationService`
 * (`populationStats`, which leaves the live count out under its floor). They
 * used to stand in the square's corner, where players could not tell what
 * they counted; here they sit beside the world they invite you into. Outside
 * a world one line follows them (`POPULATION_KEYS.soloHint`): the game is
 * solo until you team up, by a party or by joining Zosma.
 *
 * Two counts, so neither says "online" (owner 2026-12-02: "7 online" beside
 * a Zosma of two sent players looking for the other five). The game's count
 * is everyone with the game open, "playing now"; the world's is the people
 * in that world, and names it.
 *
 * The head count is never a bare fraction (owner playtest 2026-11-22: "0/50"
 * read as nothing a player could name). It names the world first, "In
 * Zosma:", the number in the info accent (muted at 0, the warn color and
 * "of 50, full" at the cap), the cap in a quieter "of 50", and a screen
 * reader hears one phrase for it instead ("23 players in Zosma, 50 at
 * most"). The head line's short gloss replaced the "What is Zosma?"
 * disclosure on 2026-11-22, at the owner's call.
 *
 * Every control is a native button inside the dialog frame, so keyboard,
 * pad (the dialog service drives focus) and touch all reach it. The status
 * line is a polite live region: joining, a refusal or a lost world is
 * announced without moving focus.
 */
@Component({
    imports: [LibGameButtonDirective, NgTemplateOutlet],
    selector: 'app-zosma-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (view(); as v) {
        @if (v.kind !== 'hidden') {
        <section class="zosma" [attr.aria-label]="t('story.zosma.row.aria')">
            <p class="head">
                <span class="name">{{ v.name }}</span>&ngsp;<span class="gloss">{{ t('story.zosma.row.gloss') }}</span>
            </p>
            <p class="status" role="status">
                @switch (v.kind) {
                @case ('join') {
                @if (v.population !== null) {
                <ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(v.population, v.capacity, v.name) }" />
                @if (v.stale) {
                &ngsp;<span class="stale">{{ t('story.zosma.row.stale') }}</span>
                }
                }
                }
                @case ('in') {
                <span class="you-are-in">{{ t('story.zosma.row.you-are-in') }}</span>&ngsp;<span class="sep" aria-hidden="true">·</span>&ngsp;<ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(v.population, v.capacity, v.name) }" />
                }
                @default {
                {{ statusText(v) }}
                }
                }
            </p>
            @if (stats().length) {
            <ul class="stats" [attr.aria-label]="t('story.zosma.row.stats')">
                @for (stat of stats(); track $index) {
                <li class="stat">{{ stat }}</li>
                }
            </ul>
            @if (v.kind !== 'in') {
            <p class="solo-hint">{{ t(soloHintKey) }}</p>
            }
            }
            <div class="actions">
                @switch (v.kind) {
                @case ('join') {
                <button type="button" libGameBtn variant="secondary" class="join" (click)="join('auto')">
                    {{ t('story.zosma.row.join') }}
                </button>
                }
                @case ('in') {
                @if (rosterButton()) {
                <button type="button" libGameBtn variant="secondary" class="roster" (click)="rosterRequested.emit()">
                    {{ t('story.zosma.row.roster', { world: v.name }) }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" class="leave" (click)="leave()">
                    {{ t('story.zosma.row.leave') }}
                </button>
                }
                @case ('connecting') {
                <button type="button" libGameBtn variant="secondary" class="leave" (click)="leave()">
                    {{ t('story.zosma.row.cancel') }}
                </button>
                }
                @case ('restarting') {
                <button type="button" libGameBtn variant="secondary" class="leave" (click)="leave()">
                    {{ t('story.zosma.row.cancel') }}
                </button>
                }
                @case ('sign-in') {
                <button type="button" libGameBtn variant="secondary" class="sign-in" (click)="signIn()">
                    {{ t('story.zosma.row.sign-in') }}
                </button>
                }
                @case ('unavailable') {
                <button type="button" libGameBtn variant="secondary" class="join" (click)="join(requested())">
                    {{ t('story.zosma.row.retry') }}
                </button>
                }
                }
            </div>
            @if (v.kind === 'full' && v.next; as next) {
            <!-- The next world's own row: the overflow a full Zosma opens (§4). -->
            <div class="next">
                <p class="status">
                    <ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(next.population, next.capacity, next.name) }" />
                </p>
                <button type="button" libGameBtn variant="secondary" class="join" (click)="join(next.id)">
                    {{ t('story.zosma.row.join-world', { world: next.name }) }}
                </button>
            </div>
            }
        </section>
        }
        }
        <ng-template #countTpl let-c>
            <span class="count" [class.empty]="c.tone === 'empty'" [class.full]="c.tone === 'full'">
                <span class="shown" aria-hidden="true">
                    <span class="where">{{ c.where }}</span>&ngsp;<span class="number">{{ c.number }}</span>&ngsp;<span class="cap">{{ c.cap }}</span>
                </span>
                <span class="sr-only">{{ c.label }}</span>
            </span>
        </ng-template>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and an explicit unitless
               line-height, per the pane rule. */
            .zosma {
                display: flex;
                flex-direction: column;
                gap: 6px;
                padding: 6px 8px;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.06);
                line-height: 1.35;
            }

            .head,
            .status {
                margin: 0;
                font-size: 12px;
            }

            /* "Zosma (the shared town where players meet)": the name, then the gloss a step quieter. */
            .head {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0 6px;
            }

            .head .name {
                font-size: 14px;
                color: var(--pmd-gold, #ffd76a);
            }

            .gloss,
            .sep,
            .cap,
            .stale,
            .solo-hint {
                color: rgba(255, 255, 255, 0.72);
            }

            .solo-hint {
                margin: 0;
                font-size: 12px;
            }


            /* Spaces between the parts are written as an explicit space entity,
               since the template drops whitespace-only text between elements. */

            /* The number in the info accent, muted at 0, warn at the cap. */
            .count {
                font-variant-numeric: tabular-nums;
            }

            .number {
                color: var(--pmd-info);
            }

            .count.empty .number {
                color: rgba(255, 255, 255, 0.72);
            }

            .count.full .number,
            .count.full .cap {
                color: var(--pmd-warn);
            }

            .actions,
            .next {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }

            .next {
                padding-top: 6px;
                border-top: 1px dashed rgba(255, 255, 255, 0.25);
            }

            .actions:empty {
                display: none;
            }

            /* Two stats side by side, wrapping onto two lines when narrow. */
            .stats {
                display: flex;
                flex-wrap: wrap;
                gap: 4px 12px;
                margin: 0;
                padding: 0;
                list-style: none;
                font-size: 12px;
                font-variant-numeric: tabular-nums;
                color: var(--pmd-gold, #ffd76a);
            }

        `,
    ],
})
export class ZosmaRowComponent {
    private readonly trans = inject(TranslationService);
    private readonly session = inject(PartySessionService);
    private readonly directory = inject(WorldDirectoryService);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly config = inject(WorldConfigService);
    private readonly population = inject(PopulationService);

    /** The roster opens from here in Play Together; the roster's own copy of the row switches it off. */
    readonly rosterButton = input(true);
    /** "Who's in Zosma": the host opens the world roster. */
    readonly rosterRequested = output();

    private readonly configured = this.config.configured();
    /** `GET /worlds` has answered since this dialog opened. */
    private readonly answered = signal(false);
    /**
     * The service's directory (fresh, or stale through a failed load). Until
     * this dialog's own load answers, a failure from before reads as "not
     * asked yet" rather than "unavailable"; a directory from before is shown
     * at once. The service's own re-checks land here too.
     */
    private readonly worlds = computed<WorldDirectory | null | undefined>(() => {
        const worlds = this.directory.worlds();
        return this.answered() ? worlds : (worlds ?? undefined);
    });
    /** What the last Join asked for, so a refusal names that world and Retry asks again. */
    protected readonly requested = signal('auto');

    protected readonly view = computed<ZosmaRowView>(() =>
        zosmaRowView({
            configured: this.configured,
            // A test relay's tickets need no session, so nobody is asked to sign in for one.
            signedIn: this.auth.isSignedIn() || this.config.ticketsWithoutSession(),
            state: this.session.worldState(),
            worldId: this.session.worldId(),
            rosterSize: this.session.worldRoster().length,
            directory: this.worlds(),
            stale: this.directory.stale(),
            requested: this.requested(),
        }),
    );

    /** The line under the counts outside a world: how to meet anyone at all. */
    protected readonly soloHintKey = POPULATION_KEYS.soloHint;

    /** "1,234 rescue teams", "37 playing now": empty until a count has come back. */
    protected readonly stats = computed(() =>
        populationStats(this.population.population(), (key, params) => this.t(key, params), document.documentElement.lang),
    );

    constructor() {
        if (!this.configured) return;
        // The counts are read while the row is up, and not for a hidden one.
        const shown = computed(() => this.view().kind !== 'hidden');
        effect(onCleanup => {
            if (!shown()) return;
            onCleanup(this.population.watch());
        });
        // Fresh on open, and again whenever a join lands, is refused or is
        // lost: "full, plus the next world" needs the population as it is
        // NOW, not as it was when the dialog opened.
        effect(() => {
            if (this.session.worldState().state !== 'connecting') untracked(() => this.refresh());
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** "In Zosma: 23 of 50" and its spoken phrase, in the page's language. */
    protected count(population: number, capacity: number, world: string): WorldCount {
        const lang = document.documentElement.lang || 'en-US';
        const tone = worldCountTone(population, capacity);
        const params = { count: formatNumber(population, lang), capacity: formatNumber(capacity, lang), world };
        const label =
            tone === 'full'
                ? this.t('story.zosma.row.count-aria-full', params)
                : this.t(
                      isOne(population, lang) ? 'story.zosma.row.count-aria.one' : 'story.zosma.row.count-aria.other',
                      params,
                  );
        return {
            where: this.t('story.zosma.row.in-world', params),
            number: params.count,
            tone,
            cap: tone === 'full' ? this.t('story.zosma.row.full-tag', params) : this.t('story.zosma.row.capacity', params),
            label,
        };
    }

    /** The live line's words for every face but join and in, which draw a count instead. */
    protected statusText(view: ZosmaRowView): string {
        switch (view.kind) {
            case 'join':
            case 'in':
                return '';
            case 'connecting':
                return this.t('story.zosma.row.connecting', { world: view.name });
            case 'restarting':
                return this.t('story.zosma.row.restarting', { world: view.name });
            case 'sign-in':
                return this.t('story.zosma.row.signed-out', { world: view.name });
            case 'full':
                return view.next
                    ? this.t('story.zosma.row.full', { world: view.name })
                    : this.t('story.zosma.row.all-full');
            case 'unavailable':
                return this.t('story.zosma.row.unavailable', { world: view.name });
            case 'update':
                return this.t('story.zosma.row.update', { world: view.name });
            case 'hidden':
                return '';
        }
    }

    protected join(world: string): void {
        this.requested.set(world);
        this.session.joinWorld(world);
    }

    protected leave(): void {
        this.session.leaveWorld();
    }

    protected signIn(): void {
        this.dialogs.open(SignInDialogComponent);
    }

    private refresh(): void {
        void this.directory.load().then(() => this.answered.set(true));
    }
}

function formatNumber(n: number, lang: string): string {
    try {
        return new Intl.NumberFormat(lang).format(n);
    } catch {
        return new Intl.NumberFormat('en-US').format(n);
    }
}

function isOne(n: number, lang: string): boolean {
    try {
        return new Intl.PluralRules(lang).select(n) === 'one';
    } catch {
        return n === 1;
    }
}
