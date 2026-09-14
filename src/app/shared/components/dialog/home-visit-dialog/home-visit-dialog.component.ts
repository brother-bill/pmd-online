import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeService } from '../../../../core/services/home/home.service';
import type { HomeDirectoryEntry } from '../../../../core/services/home/home.service';
import { HomeVisitStore } from '../../../../core/services/home/home-visit.store';
import type { VisitTarget } from '../../../../core/services/home/home-visit.store';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { HOME_VISIBILITIES } from '../../../lib/home/home-snapshot';
import type { HomeVisibility } from '../../../lib/home/home-snapshot';
import { HOME_TIERS } from '../../../config/home.config';

/**
 * The road sign (design doc 22 §6, T2c): "Visit — <team name>".
 *
 * Three tabs, one of which is currently hidden:
 *  - **Directory** — party members standing on the road right now (a LIVE
 *    visit, doc 22 §6.1) pinned above the public homes the server knows
 *    about (doc 22 §6.2).
 *  - **Friends** — doc 19 §4's friend codes. Those routes do not exist yet,
 *    so the tab is hidden rather than shown broken; it is data-driven off
 *    `HomeService.friendsAvailable`, so it appears the day they land.
 *  - **Model homes** — the three authored neighbours (doc 22 §3.1). Always
 *    available, no network, no account, no failure mode.
 *
 * **The offline face is the default, not the error path** (doc 19 §7). With
 * the API down the Directory tab reads "The road is quiet today." and shows
 * the model homes; a guest sees the same list plus an invitation to sign in.
 * There is no spinner state that can strand a player and no error dialog.
 */

type VisitTab = 'directory' | 'friends' | 'model';

/** What the sign hands back: a house to walk into, or "take me home". */
export type HomeVisitResult = VisitTarget | { kind: 'home' };

@Component({
    selector: 'app-home-visit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame
            role="dialog"
            [attr.aria-label]="t('story.home.visit.title')"
            scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.visit.title') }}</h2>

            <div class="tabs" role="tablist" pmdDialogHeader>
                @for (entry of tabs(); track entry.key) {
                <button
                    type="button"
                    role="tab"
                    class="pmd-button tab"
                    [attr.aria-selected]="tab() === entry.key"
                    [class.active]="tab() === entry.key"
                    (click)="tab.set(entry.key)">
                    {{ t(entry.labelKey) }}
                </button>
                }
            </div>

            <!-- Fixed-height panel: switching tabs must not resize the frame -->
            <div class="tab-panel" role="tabpanel">
                @if (tab() === 'directory') {

                <!-- Live visits first: a teammate on the road beats a row in
                     a list, and it is the one path that needs no account. -->
                @if (livePeers().length > 0) {
                <h3 class="section-title">{{ t('story.home.visit.party.title') }}</h3>
                <ul class="rows">
                    @for (peer of livePeers(); track peer.key) {
                    <li class="row">
                        <button type="button" class="pmd-button card" (click)="pick(peer.target)">
                            <span class="card-name">
                                <span aria-hidden="true">{{ peer.badge }}</span>
                                {{ peer.teamName }}
                            </span>
                            <span class="card-detail">
                                {{ peer.leaderSpecies }} · {{ t('story.home.visit.live') }}
                            </span>
                        </button>
                    </li>
                    }
                </ul>
                }

                <h3 class="section-title">{{ t('story.home.visit.directory.title') }}</h3>
                @if (quiet()) {
                <p class="quiet" role="note">{{ t('story.home.visit.quiet') }}</p>
                }
                <ul class="rows">
                    @for (entry of accountEntries(); track entry.key) {
                    <li class="row">
                        <button
                            type="button"
                            class="pmd-button card"
                            (click)="pickEntry(entry)">
                            <span class="card-name">
                                <span aria-hidden="true">{{ entry.badge }}</span>
                                {{ entry.teamName }}
                            </span>
                            <span class="card-detail">
                                {{ entry.leaderSpecies }} · {{ tierName(entry.tier) }}
                            </span>
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">{{ t('story.home.visit.directory.none') }}</li>
                    }
                </ul>

                @if (!signedIn()) {
                <p class="sign-in" role="note">{{ t('story.home.visit.sign-in') }}</p>
                }

                } @else if (tab() === 'friends') {
                <ul class="rows">
                    <li class="row empty">{{ t('story.home.visit.friends.none') }}</li>
                </ul>
                } @else {
                <p class="quiet" role="note">{{ t('story.home.visit.model.intro') }}</p>
                <ul class="rows">
                    @for (entry of modelEntries(); track entry.key) {
                    <li class="row">
                        <button
                            type="button"
                            class="pmd-button card"
                            (click)="pickEntry(entry)">
                            <span class="card-name">
                                <span aria-hidden="true">{{ entry.badge }}</span>
                                {{ entry.teamName }}
                            </span>
                            <span class="card-detail">
                                {{ entry.leaderSpecies }} · {{ tierName(entry.tier) }}
                            </span>
                            @if (entry.blurbKey) {
                            <span class="card-blurb">{{ t(entry.blurbKey) }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                }
            </div>

            <div class="footer" pmdDialogFooter>
                <!-- Who may walk through MY house. A local save field, so it
                     works offline; only publishing needs the network. -->
                <fieldset class="visibility">
                    <legend>{{ t('story.home.visit.visibility.legend') }}</legend>
                    @for (option of visibilityOptions; track option) {
                    <button
                        type="button"
                        class="pmd-button chip"
                        [attr.aria-pressed]="visibility() === option"
                        [class.active]="visibility() === option"
                        (click)="setVisibility(option)">
                        {{ visibilityLabel(option) }}
                    </button>
                    }
                </fieldset>

                <p class="notice" role="status">{{ notice() }}</p>

                <div class="actions">
                    @if (visiting()) {
                    <button type="button" class="pmd-button action" (click)="goHome()">
                        {{ t('story.home.visit.go-home') }}
                    </button>
                    }
                    <button type="button" class="pmd-button action" (click)="dialogRef.close()">
                        {{ t('story.home.visit.close') }}
                    </button>
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(85dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 6px;
            }

            /* Overrides only — the chrome (background, border, inherited
               colour/font, hover, disabled) comes from the global
               .pmd-button, exactly as .chip below does, and the gold
               selection ring from the one :focus rule beside it. */
            .tab {
                flex: 1;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 6px;
            }

            .tab.active {
                border-color: var(--pmd-gold);
                color: var(--pmd-gold-bright);
            }

            /* Constant frame across tabs; the panel owns the scroll
               (scroll="child" on the frame), min-height 0 lets it shrink. */
            .tab-panel {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
            }

            .section-title {
                margin: 6px 0 3px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                margin-bottom: 3px;
            }

            .row.empty {
                color: rgba(255, 255, 255, 0.75);
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 8px;
            }

            .card {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 1px;
                width: 100%;
                text-align: left;
                padding: 4px 8px;
            }

            .card-name {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .card-detail {
                color: rgba(255, 255, 255, 0.72);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .card-blurb {
                color: rgba(255, 255, 255, 0.6);
                font-size: calc(10px * var(--ui-font-scale, 1));
                font-style: italic;
            }

            .quiet,
            .sign-in {
                margin: 4px 0;
                color: rgba(255, 255, 255, 0.8);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .visibility {
                display: flex;
                align-items: center;
                gap: 4px;
                border: 0;
                margin: 0;
                padding: 0;
            }

            .visibility legend {
                float: left;
                margin-right: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.72);
            }

            .chip {
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 2px 8px;
            }

            .chip.active {
                border-color: var(--pmd-gold);
                color: var(--pmd-gold-bright);
            }

            .notice {
                margin: 0;
                min-height: calc(13px * var(--ui-font-scale, 1));
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                gap: 6px;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 12px;
            }
        `,
    ],
})
export class HomeVisitDialogComponent {
    protected readonly dialogRef = inject<DialogRef<HomeVisitResult | undefined>>(DialogRef);
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitStore);
    private readonly session = inject(PartySessionService);
    private readonly auth = inject(PmdAuthService);
    private readonly trans = inject(TranslationService);

    protected readonly tab = signal<VisitTab>('directory');
    protected readonly notice = signal('');
    protected readonly visibility = signal<HomeVisibility>('private');
    protected readonly signedIn = this.auth.isSignedIn;
    protected readonly visibilityOptions = HOME_VISIBILITIES;

    private readonly page = signal(this.homes.lastDirectory());

    protected readonly visiting = computed(() => this.visits.visit() !== null);

    protected readonly tabs = computed(() =>
        [
            { key: 'directory' as const, labelKey: 'story.home.visit.tab.directory' },
            ...(this.homes.friendsAvailable
                ? [{ key: 'friends' as const, labelKey: 'story.home.visit.tab.friends' }]
                : []),
            { key: 'model' as const, labelKey: 'story.home.visit.tab.model' },
        ],
    );

    /**
     * Teammates standing on the road. Only peers on the PLOT are offered:
     * a live visit needs the owner's client to answer, and a teammate deep
     * in a dungeon is not going to.
     */
    protected readonly livePeers = computed(() =>
        this.session
            .peers()
            .filter(peer => peer.location === 'plot' && peer.peerId !== this.session.selfId)
            .map(peer => ({
                key: peer.peerId,
                teamName: peer.name,
                leaderSpecies: peer.species,
                badge: peer.badge,
                target: {
                    kind: 'live' as const,
                    peerId: peer.peerId,
                    teamName: peer.name,
                },
            })),
    );

    protected readonly accountEntries = computed(() =>
        (this.page()?.entries ?? []).filter(entry => entry.kind === 'account'),
    );

    /** The model rows always come from the constant, never from the page. */
    protected readonly modelEntries = computed(() =>
        (this.page()?.entries ?? []).filter(entry => entry.kind === 'model'),
    );

    /**
     * "The road is quiet today." — shown when the server did not answer, or
     * answered with nobody. Never an error, never a spinner (doc 22 §6.3).
     */
    protected readonly quiet = computed(
        () => this.page()?.source === 'local' || this.accountEntries().length === 0,
    );

    constructor() {
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        // `directory()` never throws and always includes the model homes, so
        // there is no failure branch to write here — that is the point.
        const [page, visibility] = await Promise.all([
            this.homes.directory(),
            this.homes.visibility(),
        ]);
        this.page.set(page);
        this.visibility.set(visibility);
    }

    protected pickEntry(entry: HomeDirectoryEntry): void {
        const [prefix, ...rest] = entry.key.split(':');
        const id = rest.join(':');
        this.pick(
            prefix === 'model'
                ? { kind: 'model', id, teamName: entry.teamName }
                : { kind: 'async', userId: id, teamName: entry.teamName },
        );
    }

    protected pick(target: VisitTarget): void {
        this.dialogRef.close(target);
    }

    protected goHome(): void {
        this.dialogRef.close({ kind: 'home' });
    }

    protected visibilityLabel(option: HomeVisibility): string {
        return this.t(`story.home.visit.visibility.${option}`);
    }

    /**
     * Announced in the footer's live region, not merely applied (WCAG
     * 4.1.3). Going private also takes the server copy down.
     */
    protected async setVisibility(next: HomeVisibility): Promise<void> {
        this.visibility.set(next);
        this.notice.set(this.t(`story.home.visit.visibility.set.${next}`));
        await this.homes.setVisibility(next);
    }

    protected tierName(tier: number): string {
        const def = HOME_TIERS[Math.max(0, Math.min(HOME_TIERS.length - 1, tier))];
        return this.t(def.nameKey);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
