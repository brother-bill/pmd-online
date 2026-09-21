import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { HomeService } from '../../../../core/services/home/home.service';
import type { HomeDirectoryEntry } from '../../../../core/services/home/home.service';
import { HomeVisitStore } from '../../../../core/services/home/home-visit.store';
import type { VisitTarget } from '../../../../core/services/home/home-visit.store';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { HOME_VISIBILITIES } from '../../../lib/home/home-snapshot';
import type { HomeVisibility } from '../../../lib/home/home-snapshot';
import { HOME_TIERS } from '../../../config/home.config';
import { rankBadgeView } from '../../../config/rank.config';
import type { RankBadgeView } from '../../../config/rank.config';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';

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
 *
 * ## One windowed list, three tabs (doc 29 §7a / §7b)
 *
 * A row is a card with ONE button on it, so this is an `appPmdCursorList`
 * rather than an Aria grid; the window is measured (`pageSize="auto"`), an
 * `app-pmd-cursor-rail` replaces the bar, and the frame declares
 * `scroll="none"`.
 *
 * The Directory tab used to render TWO lists — live peers under one heading,
 * public homes under another. They are one list now, live rows pinned first,
 * and the live ones still say so on their own detail line. Two windowed
 * lists would have meant two 44px rails for a section that is empty unless a
 * teammate happens to be standing on the road; storage pays that price
 * because both of its lists always have contents, and this one does not.
 *
 * Row height is uniform WITHIN a tab, which is all a measured window needs:
 * directory rows are two lines, model rows are three (the authored
 * neighbours carry a blurb). `blurb` is `string | null` rather than an
 * optional, so a model entry whose blurb key is missing still renders the
 * line and cannot make one row shorter than its neighbours.
 */

type VisitTab = 'directory' | 'friends' | 'model';

/** What the sign hands back: a house to walk into, or "take me home". */
export type HomeVisitResult = VisitTarget | { kind: 'home' };

/** One card, whichever tab it came from (doc 29 §7b). */
interface VisitRow {
    key: string;
    /** Resolved once per row — the card is the only rank marker it has. */
    badge: RankBadgeView | null;
    teamName: string;
    detail: string;
    /**
     * The third line, or `null` when this TAB has none. Not optional: a tab
     * where one row skips the line has rows of two different heights, and a
     * measured window divides by ONE stride.
     */
    blurb: string | null;
    target: VisitTarget;
}

@Component({
    selector: 'app-home-visit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        RankBadgeComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <app-pmd-dialog-frame
            role="dialog"
            [attr.aria-label]="t('story.home.visit.title')"
            scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.visit.title') }}</h2>

            <div class="tabs" role="tablist" pmdDialogHeader>
                @for (entry of tabs(); track entry.key) {
                <button
                    type="button"
                    role="tab"
                    class="pmd-button tab"
                    [attr.aria-selected]="tab() === entry.key"
                    [class.active]="tab() === entry.key"
                    (click)="switchTab(entry.key)">
                    {{ t(entry.labelKey) }}
                </button>
                }
            </div>

            <div class="tab-panel" role="tabpanel">
                @if (tab() === 'directory') {
                <h3 class="section-title">{{ t('story.home.visit.directory.title') }}</h3>
                @if (quiet()) {
                <p class="quiet" role="note">{{ t('story.home.visit.quiet') }}</p>
                }
                } @else if (tab() === 'model') {
                <p class="quiet" role="note">{{ t('story.home.visit.model.intro') }}</p>
                }

                <!-- ONE list for every tab. A card is one button, so this is
                     a cursor list and not a grid (doc 29 §7a). -->
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="rows()"
                        pageSize="auto"
                        #list="appPmdCursorList"
                        [ariaLabel]="listLabel()">
                        @for (slot of list.window(); track slot.item.key) { @let row = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <button
                                type="button"
                                class="pmd-button card"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, list, slot.index)"
                                (focus)="list.pointTo(slot.index)"
                                (click)="pick(row.target)">
                                <span class="card-name" appAutoScrollLine>
                                    <app-rank-badge [rank]="row.badge" />
                                    {{ row.teamName }}
                                </span>
                                <span class="card-detail" appAutoScrollLine>{{ row.detail }}</span>
                                <!-- Rendered whenever the TAB has blurbs, even
                                     if this entry's is empty: one short row
                                     among tall ones is a window that no longer
                                     matches the stride it measured. -->
                                @if (row.blurb !== null) {
                                <span class="card-blurb" appAutoScrollLine>{{ row.blurb }}</span>
                                }
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ emptyMessage() }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="list" />
                </div>

                @if (tab() === 'directory' && !signedIn()) {
                <p class="sign-in" role="note">{{ t('story.home.visit.sign-in') }}</p>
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
                padding: 6px;
            }

            .tab.active {
                border-color: var(--pmd-gold);
                color: var(--pmd-gold-bright);
            }

            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            /* The list's box, stated here rather than on the panel. A
               measured window must not be derived from the rows it measures
               (doc 29 §3.6) — that is circular and settles on one row — but
               *definite* is the whole requirement, and a definite pane keeps
               this sign the size of the question it asks. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(260px * var(--ui-font-scale, 1));
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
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

            /* The cursor's row, so the window's position reads without
               waiting for the focus ring on the card inside it. */
            .row.pmd-cursor-active .card {
                border-color: var(--pmd-gold);
                background: rgba(128, 216, 255, 0.18);
            }

            .row.empty {
                color: rgba(255, 255, 255, 0.75);
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 8px;
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 two-line card  12 + 10 + 1 gap + 12 padding + 2 border = 37
                 three-line     + 10 + 1 gap                            = 48

               Uniform WITHIN a tab is all the measurement needs, and that is
               what a blurb of "string or null" buys: every row on a tab has
               the third line or none of them does. */
            .card {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 1px;
                width: 100%;
                box-sizing: border-box;
                min-height: calc(37px * var(--ui-font-scale, 1));
                text-align: left;
                padding: 6px 8px;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window. Each states its box —
               a team name can carry any glyph at all, and 'normal' is
               re-resolved and re-rounded at every used size in a zoomed pane
               (ui-scale.config.ts). NOT ellipsed: a visitor's blurb is the
               whole point of the row, so appAutoScrollLine pans each line
               (and owns its overflow) rather than cutting it. */
            .card-name,
            .card-detail,
            .card-blurb {
                display: block;
                width: 100%;
                white-space: nowrap;
                line-height: 1;
            }

            /* NOT a flex row, though the badge sits inline in it: the rule
               above makes this a nowrap block that appAutoScrollLine pans
               when a team name outgrows the card, and flex items SHRINK
               instead of overflowing — which would squash the badge and the
               name to fit and give the directive nothing to scroll. The
               badge's own host is inline-flex, so it rides the text's
               baseline here with the template's own whitespace for a gap. */
            .card-name {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .card-detail {
                color: rgba(255, 255, 255, 0.72);
                font-size: calc(10px * var(--ui-font-scale, 1));
                /* A stated MIN box, so a row whose detail is momentarily
                   empty is still the height its neighbours are. */
                min-height: calc(10px * var(--ui-font-scale, 1));
            }

            .card-blurb {
                color: rgba(255, 255, 255, 0.6);
                font-size: calc(10px * var(--ui-font-scale, 1));
                min-height: calc(10px * var(--ui-font-scale, 1));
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
                padding: 6px 8px;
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
                padding: 6px 12px;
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

    /** The one cursor list; the tabs take turns filling it. */
    private readonly list = viewChild(PmdCursorListDirective);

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
                badge: rankBadgeView(peer.rankTier ?? 0, peer.badge),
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
    /**
     * Every tab in one row shape. The live peers are PINNED FIRST rather
     * than living in their own list: a teammate on the road beats a row in a
     * directory, and their detail line still says "live".
     */
    protected readonly rows = computed<VisitRow[]>(() => {
        if (this.tab() === 'friends') return [];
        if (this.tab() === 'model') {
            return this.modelEntries().map(entry => ({
                key: entry.key,
                badge: rankBadgeView(entry.rankTier, entry.badge),
                teamName: entry.teamName,
                detail: `${entry.leaderSpecies} · ${this.tierName(entry.tier)}`,
                // Never undefined on this tab: a model entry with no blurb
                // still renders the line, or it would be one short row among
                // tall ones and the measured stride would stop matching.
                blurb: entry.blurbKey ? this.t(entry.blurbKey) : '',
                target: this.targetFor(entry),
            }));
        }
        return [
            ...this.livePeers().map(peer => ({
                key: peer.key,
                badge: peer.badge,
                teamName: peer.teamName,
                detail: `${peer.leaderSpecies} · ${this.t('story.home.visit.live')}`,
                blurb: null,
                target: peer.target as VisitTarget,
            })),
            ...this.accountEntries().map(entry => ({
                key: entry.key,
                badge: rankBadgeView(entry.rankTier, entry.badge),
                teamName: entry.teamName,
                detail: `${entry.leaderSpecies} · ${this.tierName(entry.tier)}`,
                blurb: null,
                target: this.targetFor(entry),
            })),
        ];
    });

    protected readonly listLabel = computed(() =>
        this.t(
            this.tab() === 'model'
                ? 'story.home.visit.tab.model'
                : this.tab() === 'friends'
                  ? 'story.home.visit.tab.friends'
                  : 'story.home.visit.directory.title',
        ),
    );

    protected readonly emptyMessage = computed(() =>
        this.t(
            this.tab() === 'friends'
                ? 'story.home.visit.friends.none'
                : 'story.home.visit.directory.none',
        ),
    );

    /**
     * Tabs share one list, so the cursor comes home with them: left where it
     * was, a stale OFFSET survives into a shorter tab and the window shows
     * page two's rows under a counter reading "Page 1" (doc 29 §3.1).
     */
    protected switchTab(tab: VisitTab): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        this.list()?.toEdge(-1);
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4) — a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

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

    /** Directory key -> visit target; the key's prefix says which kind. */
    private targetFor(entry: HomeDirectoryEntry): VisitTarget {
        const [prefix, ...rest] = entry.key.split(':');
        const id = rest.join(':');
        return prefix === 'model'
            ? { kind: 'model', id, teamName: entry.teamName }
            : { kind: 'async', userId: id, teamName: entry.teamName };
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
