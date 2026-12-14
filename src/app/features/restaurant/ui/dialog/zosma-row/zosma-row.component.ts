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
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { OnlineConsentService } from '../../../../online-consent/services/online-consent.service';
import { WorldDirectoryService } from '../../../../multiplayer/services/world-directory.service';
import { WorldConfigService } from '../../../../multiplayer/services/world-config.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { PopulationService } from '../../../../multiplayer/services/population.service';
import { POPULATION_KEYS, populationStats } from '../../../../../shared/lib/population/population';
import { NgTemplateOutlet } from '@angular/common';
import {
    worldCountTone,
    worldList,
    worldListHome,
    zosmaRowView,
    type WorldCountTone,
    type WorldListEntry,
    type ZosmaRowInput,
    type ZosmaMoveNote,
    type ZosmaRowView,
} from './zosma-row-view';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';

/** Gives each row's lobby heading its own id, for the list's `aria-labelledby`. */
let nextLobbyId = 0;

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
 * meet)", then "In Zosma: 23 of 50" with Join or Leave, and a face for every refusal — sign in, full (with the list below), update,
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
 * Under it, the list of worlds (owner 2026-12-06, then 2026-12-09): every
 * world the directory lists, one button each, in the head line's words for
 * the count. A world with room says Join (Switch from inside another world:
 * `moveWorld(id)` opens the named one beside the one held and keeps the
 * seat until it welcomes us, doc 50 §4, and never touches the party, §7). The world the player is in says "You're
 * here", a full one Full, a closed one Closed, and those three are
 * `aria-disabled`, so a keyboard or pad still lands on them and hears why.
 * Nothing is left out: a full Zosma used to vanish, because the relay sends
 * a full world as `open: false` and the list dropped it as closed.
 *
 * The party's world (doc 50 §7a.2, #6464): its entry says "Your party: 2" in
 * words, never by color alone. Outside a world it is the one marked
 * Recommended when it has room. From inside another world the row says
 * "Your party is in Chertan" with a Move button when it has room, or that it
 * is full; nothing moves anyone without a press. A move under way, or
 * refused ("Chertan filled up before you got there; you're still in
 * Zosma"), is said in the status line, whose live region announces it.
 *
 * The world to pick is marked Recommended IN the list, and the
 * head's own Join is there only before the directory answers, so each world
 * has exactly one Join (it used to have two: the head's and its entry's).
 *
 * The list is one tab stop (doc 86 §2.1): an `appPmdCursorList`, Up and
 * Down (the d-pad) between worlds, Home and End to the ends, Left and Right
 * on to the dialog's walk, Enter, Space or A on the world. The tab stop
 * rests on the recommended world, or the one the player is in. While the
 * row is up the directory is asked again every
 * `BALANCE.worldAvailability.lobbyRefreshMs`, so a world that opens or fills
 * while the dialog is open shows up.
 *
 * Which friends are in each world is not shown: the roster carries only
 * pseudonyms and the directory only counts, so nothing on the client ties a
 * friend's account to a world. That would need the relay and the contracts.
 *
 * Every control is a native button inside the dialog frame, so keyboard,
 * pad (the dialog service drives focus) and touch all reach it. The status
 * line is a polite live region: joining, a refusal or a lost world is
 * announced without moving focus.
 */
@Component({
    imports: [
        LibGameButtonDirective,
        NgTemplateOutlet,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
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
                @if (v.population !== null && !worldList()) {
                <ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(v.population, v.capacity, v.name) }" />
                }
                @if (v.stale) {
                &ngsp;<span class="stale">{{ t('story.zosma.row.stale') }}</span>
                }
                }
                @case ('in') {
                <span class="you-are-in">{{ t('story.zosma.row.you-are-in') }}</span>&ngsp;<span class="sep" aria-hidden="true">·</span>&ngsp;<ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(v.population, v.capacity, v.name) }" />
                @if (v.move) {
                &ngsp;<span class="move-note">{{ moveText(v.move, v.name) }}</span>
                }
                }
                @default {
                {{ statusText(v) }}
                }
                }
            </p>
            @if (v.kind === 'in' && v.party) {
            <p class="party-world">
                {{ t(v.party.state === 'move' ? 'story.zosma.row.party-in' : 'story.zosma.row.party-full', { world: v.party.name }) }}
            </p>
            }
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
                <!-- Only until the list is up: then the recommended world's
                     own entry is its one Join (owner 2026-12-09). -->
                @if (!worldList()) {
                <button type="button" libGameBtn variant="secondary" class="join" (click)="join(v.worldId ?? 'auto')">
                    {{ t('story.zosma.row.join') }}
                </button>
                }
                }
                @case ('in') {
                @if (v.party; as offer) {
                @if (offer.state === 'move') {
                <button type="button" libGameBtn class="move" (click)="move(offer.worldId)">
                    {{ t('story.zosma.row.move', { world: offer.name }) }}
                </button>
                }
                }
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
            @if (worldList(); as worlds) {
            <!-- Every world, full and closed included, one Join each (owner 2026-12-09). -->
            <div class="lobby">
                <p class="lobby-head" [id]="lobbyHeadId">{{ t('story.zosma.lobby.heading') }}</p>
                <ul
                    class="worlds"
                    [appPmdCursorList]="worlds"
                    [pageSize]="pageSize"
                    #cursor="appPmdCursorList"
                    [attr.aria-labelledby]="lobbyHeadId">
                    @for (slot of cursor.window(); track slot.item.id) { @let w = slot.item;
                    <li
                        class="world"
                        [appPmdCursorRow]="slot"
                        [class.here]="w.state === 'here'"
                        [class.recommended]="w.recommended"
                        [attr.data-world]="w.id">
                        <!-- One button per world, the list's one tab stop
                             roving over them. Here, Full and Closed are
                             aria-disabled, not disabled: a keyboard or pad
                             still lands on them and hears why. -->
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="world-btn"
                            [class.join]="w.state === 'join'"
                            [class.switch]="w.state === 'switch'"
                            [class.full]="w.state === 'full'"
                            [class.closed]="w.state === 'closed'"
                            [class.here-btn]="w.state === 'here'"
                            [attr.aria-disabled]="actionable(w) ? null : 'true'"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="cursor.pointTo(slot.index)"
                            (focus)="cursor.pointTo(slot.index)"
                            (click)="choose(w)">
                            <span class="world-count">
                                <ng-container *ngTemplateOutlet="countTpl; context: { $implicit: count(w.population, w.capacity, w.name) }" />
                            </span>
                            @if (w.party > 0) {
                            &ngsp;<span class="tag party-tag">{{ t('story.zosma.lobby.party', { count: w.party }) }}</span>
                            }
                            @if (w.recommended) {
                            &ngsp;<span class="tag recommended-tag">{{ t('story.zosma.lobby.recommended') }}</span>
                            }
                            &ngsp;<span class="action">{{ actionText(w) }}</span>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="cursor" />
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
            .status,
            .party-world {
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

            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }

            .lobby {
                padding-top: 6px;
                border-top: 1px dashed rgba(255, 255, 255, 0.25);
            }

            /* The lobby: one line per world, its count then its button. */
            .lobby-head {
                margin: 0 0 4px;
                font-size: 12px;
                color: rgba(255, 255, 255, 0.72);
            }

            .worlds {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .world {
                font-size: 12px;
            }

            /* One line per world: its count, the Recommended tag, then what
               the button does, pushed to the far end. */
            .world-btn {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 8px;
                width: 100%;
                text-align: start;
            }

            .world-btn .action {
                margin-inline-start: auto;
            }

            .tag {
                padding: 0 4px;
                border: 1px solid currentColor;
                border-radius: 3px;
            }

            .recommended-tag,
            .party-tag,
            .here .action {
                color: var(--pmd-gold, #ffd76a);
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
    private readonly consent = inject(OnlineConsentService);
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

    private readonly rowInput = computed<ZosmaRowInput>(() => ({
        configured: this.configured,
        // A test relay's tickets need no session, so nobody is asked to sign in for one.
        signedIn: this.auth.isSignedIn() || this.config.ticketsWithoutSession(),
        state: this.session.worldState(),
        worldId: this.session.worldId(),
        rosterSize: this.session.worldRoster().length,
        directory: this.worlds(),
        stale: this.directory.stale(),
        requested: this.requested(),
        partyWorld: this.session.partyWorld(),
        move: this.session.worldMove(),
    }));

    protected readonly view = computed<ZosmaRowView>(() => zosmaRowView(this.rowInput()));

    /** Every listed world, full and closed included (`worldList`), or null while there is none to show. */
    protected readonly worldList = computed(() => worldList(this.rowInput(), this.view()));
    protected readonly lobbyHeadId = `zosma-lobby-${++nextLobbyId}`;
    /** Worlds on one page of the list: every default world at once (`WORLD_NAMES_DEFAULT`), the rail past that. */
    protected readonly pageSize = BALANCE.worldAvailability.listPageSize;
    private readonly cursorList = viewChild<PmdCursorListDirective<WorldListEntry>>(PmdCursorListDirective);

    /** The line under the counts outside a world: how to meet anyone at all. */
    protected readonly soloHintKey = POPULATION_KEYS.soloHint;

    /** "1,234 rescue teams", "37 playing now": empty until a count has come back. */
    protected readonly stats = computed(() =>
        populationStats(this.population.population(), (key, params) => this.t(key, params), documentLocale(document)),
    );

    constructor() {
        if (!this.configured) return;
        // The counts are read while the row is up, and not for a hidden one.
        const shown = computed(() => this.view().kind !== 'hidden');
        effect(onCleanup => {
            if (!shown()) return;
            onCleanup(this.population.watch());
        });
        // And the directory, again and again while the row is up: a world
        // that opens or fills while the dialog is open reaches the lobby.
        effect(onCleanup => {
            if (!shown()) return;
            const timer = setInterval(() => this.refresh(), BALANCE.worldAvailability.lobbyRefreshMs);
            onCleanup(() => clearInterval(timer));
        });
        // The list's tab stop rests on the recommended world (or the one
        // the player is in), and follows it when a refresh moves it. Never
        // while focus is in the list: a refresh must not move the player.
        effect(() => {
            const list = this.cursorList();
            const worlds = this.worldList();
            if (!list || !worlds) return;
            const home = worldListHome(worlds);
            untracked(() => {
                if (!list.holdsFocus()) list.moveTo(home);
            });
        });
        // Fresh on open, and again whenever a join lands, is refused or is
        // lost: "full, plus the next world" needs the population as it is
        // NOW, not as it was when the dialog opened.
        // A move refused or failed asks again too, so the party's world
        // reads as it is now (full, or room again) before a second try.
        effect(() => {
            const moveState = this.session.worldMove()?.state;
            if (this.session.worldState().state !== 'connecting' && moveState !== 'moving') {
                untracked(() => this.refresh());
            }
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** "In Zosma: 23 of 50" and its spoken phrase, in the page's language. */
    protected count(population: number, capacity: number, world: string): WorldCount {
        const lang = documentLocale(document);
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

    /**
     * A move's line in the live region: "Moving to Chertan…", or, refused,
     * that the player is still where they were (doc 50 §12).
     */
    protected moveText(move: ZosmaMoveNote, here: string): string {
        switch (move.state) {
            case 'moving':
                return this.t('story.zosma.row.moving', { world: move.name });
            case 'full':
                return this.t('story.zosma.row.move-full', { world: move.name, here });
            case 'failed':
                return this.t('story.zosma.row.move-failed', { world: move.name, here });
        }
    }

    /** Join and Switch do something; Here, Full and Closed only say so. */
    protected actionable(world: WorldListEntry): boolean {
        return world.state === 'join' || world.state === 'switch';
    }

    /** What a world's button says: what a press does, or why it does nothing. */
    protected actionText(world: WorldListEntry): string {
        switch (world.state) {
            case 'join':
                return this.t('story.zosma.row.join-world', { world: world.name });
            case 'switch':
                return this.t('story.zosma.lobby.switch', { world: world.name });
            case 'here':
                return this.t('story.zosma.lobby.here');
            case 'full':
                return this.t('story.zosma.lobby.full');
            case 'closed':
                return this.t('story.zosma.lobby.closed');
        }
    }

    protected choose(world: WorldListEntry): void {
        if (world.state === 'join') void this.join(world.id);
        else if (world.state === 'switch') void this.move(world.id);
    }

    /**
     * Join goes through the online-play gate (`OnlineConsentService`) before
     * the room opens: the notice when it is not accepted, the ban when one is
     * in force. Declining stays offline and opens nothing.
     */
    protected async join(world: string): Promise<void> {
        this.requested.set(world);
        if (!this.consent.allowedNow() && (!(await this.consent.gate()) || this.requested() !== world)) return;
        this.session.joinWorld(world);
    }

    /**
     * Switch, and the party's Move: `moveWorld` opens the new world beside
     * the one held, which is kept until the new one welcomes us and kept as
     * it was if that one refuses (doc 50 §4). Never `leaveWorld` first, and
     * never the party: it is another room. Through the online-play gate,
     * like Join.
     */
    protected async move(world: string): Promise<void> {
        if (!this.consent.allowedNow() && !(await this.consent.gate())) return;
        this.session.moveWorld(world);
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
