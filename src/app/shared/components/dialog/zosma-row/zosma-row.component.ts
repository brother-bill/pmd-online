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
import { PartySessionService } from '../../../../features/multiplayer/services/party-session.service';
import { WorldDirectoryService } from '../../../../features/multiplayer/services/world-directory.service';
import { WorldConfigService } from '../../../../features/multiplayer/services/world-config.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SignInDialogComponent } from '../sign-in-dialog/sign-in-dialog.component';
import { PopulationService } from '../../../../features/multiplayer/services/population.service';
import { populationStats } from '../../../../features/multiplayer/lib/presence/population';
import { zosmaRowView, type ZosmaRowView } from './zosma-row-view';
import { LibDisclosureDirective, LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The Zosma row (doc 50 §7.3, §12): "Zosma 23/50" with Join or Leave, and a
 * face for every refusal — sign in, full (plus the next world's row), update,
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
 * rescue teams" and "37 players online", two stats from `PopulationService`
 * (`populationStats`, which leaves the live count out under its floor). They
 * used to stand in the square's corner, where players could not tell what
 * they counted; here they sit beside the world they invite you into.
 *
 * Under the buttons, "What is Zosma?": players were afraid to press Join, so
 * the row says what the world is, who sees what, that joining touches
 * nothing on the save, and that Leave is always there. It is ngx-ui's
 * disclosure on a native details element, not a hover tooltip, so a pointer,
 * a tap, Enter or Space, and the pad (the summary carries a tabindex so the
 * dialog's pad walk stops on it, as the Daily Dig's rules do) all open it,
 * and it stays open while it is read.
 *
 * Every control is a native button inside the dialog frame, so keyboard,
 * pad (the dialog service drives focus) and touch all reach it. The status
 * line is a polite live region: joining, a refusal or a lost world is
 * announced without moving focus.
 */
@Component({
    imports: [LibGameButtonDirective, LibDisclosureDirective],
    selector: 'app-zosma-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (view(); as v) {
        @if (v.kind !== 'hidden') {
        <section class="zosma" [attr.aria-label]="t('story.zosma.row.aria')">
            <p class="status" role="status">{{ statusText(v) }}</p>
            @if (stats().length) {
            <ul class="stats" [attr.aria-label]="t('story.zosma.row.stats')">
                @for (stat of stats(); track $index) {
                <li class="stat">{{ stat }}</li>
                }
            </ul>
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
                    {{ t('story.zosma.row.roster') }}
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
                    {{ t('story.zosma.row.count', { world: next.name, population: next.population, capacity: next.capacity }) }}
                </p>
                <button type="button" libGameBtn variant="secondary" class="join" (click)="join(next.id)">
                    {{ t('story.zosma.row.join-world', { world: next.name }) }}
                </button>
            </div>
            }
            <details libDisclosure class="about">
                <summary tabindex="0">{{ t('story.zosma.row.about.summary') }}</summary>
                <p>{{ t('story.zosma.row.about.town') }}</p>
                <p>{{ t('story.zosma.row.about.names') }}</p>
                <p>{{ t('story.zosma.row.about.safe') }}</p>
                <p>{{ t('story.zosma.row.about.leave') }}</p>
            </details>
        </section>
        }
        }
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

            .status {
                margin: 0;
                font-size: 12px;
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

            .about {
                color: inherit;
                font-size: 12px;
            }

            .about > summary {
                min-height: 24px;
                padding: 2px 4px;
            }

            .about p {
                margin: 0;
                padding: 2px 4px 4px 22px;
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
    /** "Who's here": the host opens the world roster. */
    readonly rosterRequested = output();

    private readonly configured = this.config.configured();
    /** undefined until `GET /worlds` has answered this dialog at least once. */
    private readonly worlds = signal<WorldDirectory | null | undefined>(undefined);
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
            requested: this.requested(),
        }),
    );

    /** "1,234 rescue teams", "37 players online": empty until a count has come back. */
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

    protected statusText(view: ZosmaRowView): string {
        switch (view.kind) {
            case 'join':
                return view.population === null
                    ? view.name
                    : this.t('story.zosma.row.count', {
                          world: view.name,
                          population: view.population,
                          capacity: view.capacity,
                      });
            case 'in':
                return this.t('story.zosma.row.in', {
                    world: view.name,
                    population: view.population,
                    capacity: view.capacity,
                });
            case 'connecting':
                return this.t('story.zosma.row.connecting', { world: view.name });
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
        void this.directory.load().then(worlds => this.worlds.set(worlds));
    }
}
