import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { registerEvolution, registerSpeciesChange } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { BagExtrasService } from '../../../services/bag-extras.service';
import { EvolutionMovesService } from '../../../services/evolution-moves.service';
import { EvolutionSceneService } from '../../../services/evolution-scene.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import {
    EVOLUTION_HOURS,
    LUMINOUS_RIBBON_ID,
    evolutionHourAt,
    evolutionHourSpan,
    evolutionNeedsFor,
    evolutionOptionsFor,
    hourFormGroups,
    hourFormSwapFor,
    regionalSpringAt,
    spendableHeldItem,
} from '../../../../dungeon/lib/progression';
import type { EvolutionHour, EvolutionNeed, EvolutionOption, EvolutionSite, HourFormSwap } from '../../../../dungeon/lib/progression';
import { TownLightingService } from '../../../../../core/services/scene-lighting/town-lighting.service';
import { lightingPhaseAtTime } from '../../../../../shared/lib/lighting/lighting-clock';
import { HUB_CLOCK_PHASE_KEYS, formatTownTime } from '../../hub-clock/hub-clock.component';
import { REGIONS } from '../../../../../shared/config/regions/regions.config';
import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { itemSources } from '../../../../../shared/lib/items/treasure-rates';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { emitColumn } from '../../../../dungeon/lib/sheets/column-vfx';
import { COLUMN_HOLD_MS } from '../../../../../shared/config/column-vfx.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslateService } from '@ngx-translate/core';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { pmdGenerations } from '../../../../../shared/lib/pokemon-data';
import { hourFormChangeOpen, hourFormFixedFlag } from '../../../../../shared/config/hour-form-rule';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';

/** An item a need or an option names: its art, its name, and how many the player holds. */
interface ItemView {
    id: string;
    name: string;
    inBag: number;
    inStorage: number;
    /** This Pokémon holds a copy the Spring may spend (`spendableHeldItem`). */
    heldHere?: boolean;
    /** Another team member holding a copy it could give up. */
    heldBy?: string;
}

/** One evolution the Spring cannot offer yet, in words (`EvolutionNeed`). */
interface NeedView {
    toSpecies: string;
    /** The sentence before the item, or the whole requirement when there is no item. */
    text: string;
    /** The evolution item (or, for a ribbon need, the Luminous Ribbon) it takes. */
    item?: ItemView;
    /** Where that item comes from, one place a line: empty when the player has one. */
    sources: string[];
}

/**
 * Which Spring this is. The town's own (the Landing) opens with none; a
 * region map's Spring passes its region, and there the regional forms of
 * that region are on offer too (`REGIONAL_SPRINGS`).
 */
export interface LuminousSpringDialogData {
    regionId?: string;
}

/**
 * One form of an evolution the game clock decides (Rockruff's three
 * Lycanroc), as the Spring lists it: its window in the player's own time,
 * and either the option to take now or why it is locked.
 */
interface HourView {
    toSpecies: string;
    toTypes: string;
    hour: EvolutionHour;
    /** `Night, 9:00 PM to 5:00 AM`, in the player's time zone. */
    window: string;
    /** The game clock is in this window now (whatever the level). */
    now: boolean;
    /** On offer now: the button's option. */
    option?: EvolutionOption;
    /** Locked: when it opens (or that it is open now), and the level it still needs. Empty when on offer. */
    states: string[];
}

/** Each window's name, spelled out so the i18n key check sees every key. */
export const SPRING_HOUR_KEYS: Readonly<Record<EvolutionHour, string>> = {
    day: 'story.spring.hour.day',
    dusk: 'story.spring.hour.dusk',
    night: 'story.spring.hour.night',
};

/** How often an open Spring re-reads the game clock, so a window that opens or closes shows. */
export const SPRING_CLOCK_TICK_MS = 15_000;

/**
 * A Lycanroc that still has its one free change of form (owner 2026-12-19:
 * one from before the hour rule, `hourFormChangeOpen`), as the Spring lists
 * it: the form of the hour on offer, or, already in that form, which form
 * comes next and when.
 */
type FormView =
    | {
          kind: 'swap';
          swap: HourFormSwap;
          toTypes: string;
          /** The open window, `Night, 9:00 PM to 5:00 AM`, in the player's time zone. */
          window: string;
      }
    | {
          kind: 'current';
          /** `In the form of this hour: … The next form opens at …`. */
          line: string;
      };

/** One reading of the save and the game clock: everything the rows are worded from. */
interface SpringReading {
    roster: PmdRosterEntry[];
    bag: Awaited<ReturnType<SaveService['getBag']>>;
    storage: Awaited<ReturnType<SaveService['getStorage']>>;
    storyFlags: Awaited<ReturnType<SaveService['getProfile']>>['storyFlags'];
    now: Date;
}

interface EvolutionRow {
    member: PmdRosterEntry;
    options: EvolutionOption[];
    needs: NeedView[];
    /** The forms the game clock decides between, in the day's order (empty for most). */
    hours: HourView[];
    /** A Lycanroc's one free change into the form of the hour; absent for most, and for every Lycanroc whose form is fixed. */
    form?: FormView;
}

/**
 * Luminous Spring (design doc 12): evolve eligible roster members. Level
 * conditions come straight from dex data; an item evolution consumes its
 * own item (a Moon Stone, a Razor Fang), and only an evolution that needs no
 * item consumes a Luminous Ribbon. Species/dexNo change on the roster doc —
 * id, slot, level, xp, and moves are preserved. Then the move the new
 * species learns on evolving, if it has one, is offered free
 * (`EvolutionMovesService`).
 *
 * A region's own Spring (Saltlight, the Observatory, Harrowfield) offers
 * that region's regional forms beside the usual ones, so a Pikachu with a
 * Thunder Stone there chooses between Raichu and Alolan Raichu. Anywhere
 * else a regional form a member is ready for is a line naming the region
 * whose Spring offers it. That holds for a registered Pokémon too: the
 * Guild Register accepts each usual → regional pair (#6996: a registered
 * Cubone takes Alolan Marowak at Saltlight). A registered Pokémon is still
 * never offered a form the register would refuse (`registerEvolution`), and
 * is told so: a guard for an edge the register has not learned yet.
 *
 * A member whose evolution needs more than a level is listed even before it
 * can evolve, with what it needs (player reports 2026-12-04: Skitty, Gligar
 * and Buneary were missing from the Spring, and the Ribbon would not take
 * them, with nothing saying why). An item need names the item with its
 * icon, how many the player holds and where one comes from (`itemSources`,
 * the published treasure odds' own reading).
 *
 * The item or Ribbon the Pokémon itself holds counts as one in the bag, and
 * evolving spends that held copy first (player reports 2026-12-04: a Gligar
 * given its Razor Fang to hold, as the main series has it, was told it had
 * none). A copy another team member holds is named in the need line.
 *
 * An evolution the game clock decides (owner 2026-12-14: a Rockruff
 * becomes the Lycanroc of the hour; a player raised one for Midnight,
 * evolved it at midnight and got Midday, with no sign of any rule) lists
 * every form it can take, with each window written out in the player's own
 * time: the open one is the button, the others say when they open. The
 * game clock is the town sky's (`TownLightingService.now()`, New York
 * time), and one line says so, naming the phase it is in now.
 *
 * A Lycanroc's form is permanent (owner 2026-12-19, replacing #6651's free
 * change as often as wanted), and one line says that rule wherever a row
 * depends on the hour. A Lycanroc from before the hour rule gets ONE free
 * change into the form of the hour (`hourFormChangeOpen`): a button behind
 * a confirm, after which its form is fixed (`hourFormFixedFlag`). Already in
 * the hour's form, it gets a quiet line instead: the form it is in, and
 * when its one change could bring the next. A Rockruff that evolves here
 * is fixed as it evolves. A registered Lycanroc is offered only a change
 * the Guild Register accepts (`registerSpeciesChange`).
 */
@Component({
    selector: 'app-luminous-spring-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.spring.title')">
            <h2 class="title fallback-face" pmdDialogHeader>✨ {{ t('story.spring.title') }}</h2>
            <p class="hint">
                {{ t('story.spring.hint') }}
                @if (ribbons() > 0) { {{ t('story.spring.ribbons', { count: ribbons() }) }} }
            </p>
            <p class="hint">{{ t('story.spring.ribbon-covers') }}</p>
            @if (regionalSpring; as spring) {
            <p class="hint">{{ t(spring.hintKey) }}</p>
            }
            @if (hasHours()) {
            <p class="hint clock" data-testid="spring-clock">{{ clockLine() }}</p>
            <p class="hint" data-testid="spring-form-rule">{{ t('story.spring.form-rule') }}</p>
            }
            <!-- Above the rows: below them it was under the fold on a short screen. -->
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <ul class="rows">
                @for (row of rows(); track row.member.id) {
                <li class="row">
                    <span class="name">
                        {{ nameOf(row.member) }} <small>{{ t('common_units.level', { level: row.member.level }) }}</small>
                    </span>
                    @if (row.options.length > 0) {
                    <span class="options">
                        @for (option of row.options; track option.toSpecies) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="
                                t('story.spring.evolve-aria', { species: nameOf(row.member), into: option.toSpecies })
                            "
                            (click)="evolve(row.member, option)">
                            → {{ option.toSpecies }}
                            <small class="types">{{ option.toTypes.join('/') }}</small>
                            @if (usesHeld(row.member, option)) {
                            <small class="cost">{{ t('story.spring.cost-held', { item: costItemName(option) }) }}</small>
                            } @else if (option.condition === 'ribbon') {
                            <small class="cost">{{ t('story.spring.cost-ribbon') }}</small>
                            } @else if (option.condition === 'item') {
                            <small class="cost">
                                @if (option.evoItem && hasIcon(option.evoItem)) {
                                <span class="item-art" aria-hidden="true">
                                    <app-item-icon class="art" [itemId]="option.evoItem" (failed)="iconFailed(option.evoItem)" />
                                </span>
                                }
                                ({{ costItemName(option) }})
                            </small>
                            } @else if (option.condition === 'iq') {
                            <small class="cost">{{ t('story.spring.cost-iq', { iq: option.iqReq }) }}</small>
                            }
                        </button>
                        }
                    </span>
                    }
                    @if (row.form; as form) {
                    @if (form.kind === 'swap') {
                    <span class="options">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            data-testid="spring-form-change"
                            [attr.aria-label]="
                                t('story.spring.form-aria', { species: nameOf(row.member), into: form.swap.toSpecies, window: form.window })
                            "
                            (click)="changeForm(row.member, form.swap)">
                            → {{ form.swap.toSpecies }}&ngsp;
                            <small class="types">{{ form.toTypes }}</small>&ngsp;
                            <span class="window">{{ form.window }}</span>&ngsp;
                            <small class="open">{{ t('story.spring.form-free') }}</small>
                        </button>
                    </span>
                    } @else {
                    <span class="form-current" data-testid="spring-form-current">{{ form.line }}</span>
                    }
                    }
                    @if (row.hours.length > 0) {
                    <ul class="hours">
                        @for (form of row.hours; track form.toSpecies) {
                        <li class="hour" [class.now]="form.now" [attr.data-hour]="form.hour">
                            @if (form.option; as option) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [attr.aria-label]="
                                    t('story.spring.evolve-hour-aria', { species: nameOf(row.member), into: option.toSpecies, window: form.window })
                                "
                                (click)="evolve(row.member, option)">
                                → {{ form.toSpecies }}&ngsp;
                                <small class="types">{{ form.toTypes }}</small>&ngsp;
                                <span class="window">{{ form.window }}</span>&ngsp;
                                <small class="open">{{ t('story.spring.hour-open') }}</small>
                            </button>
                            } @else {
                            <!-- The ngsp spaces keep a screen reader from running the parts together. -->
                            <span class="hour-line">
                                {{ form.toSpecies }}&ngsp;
                                <small class="types">{{ form.toTypes }}</small>&ngsp;
                                <span class="window">{{ form.window }}</span>
                                @for (state of form.states; track state) {
                                &ngsp;<span class="locked">{{ state }}</span>
                                }
                            </span>
                            }
                        </li>
                        }
                    </ul>
                    }
                    @if (row.needs.length > 0) {
                    <ul class="needs">
                        @for (need of row.needs; track need.toSpecies) {
                        <li class="need">
                            <span class="need-line">
                                {{ need.text }}
                                @if (need.item; as item) {
                                <span class="item">
                                    @if (hasIcon(item.id)) {
                                    <span class="item-art" aria-hidden="true">
                                        <app-item-icon class="art" [itemId]="item.id" (failed)="iconFailed(item.id)" />
                                    </span>
                                    }
                                    {{ item.name }}
                                </span>
                                <span class="have">{{ haveText(item) }}</span>
                                }
                            </span>
                            @if (need.sources.length > 0) {
                            <span class="where">{{ t('story.spring.where') }}</span>
                            <ul class="sources">
                                @for (source of need.sources; track source) {
                                <li>{{ source }}</li>
                                }
                            </ul>
                            }
                        </li>
                        }
                    </ul>
                    }
                </li>
                } @empty {
                <li class="row quiet">
                    {{ t('story.spring.empty') }}
                </li>
                }
            </ul>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 10px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .row.quiet {
                opacity: 0.7;
            }

            .name {
                min-width: 9em;
            }

            .options {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .types {
                color: var(--pmd-info);
                margin-left: 4px;
            }

            .cost {
                color: var(--pmd-gold-bright);
                margin-left: 4px;
            }

            .hours {
                flex: 1 0 100%;
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .hour {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            /* The window the game clock is in: a gold edge, so the open
               form reads at a glance even while its level is not reached
               (and the words say it too). */
            .hour.now {
                border-left: 3px solid var(--pmd-gold);
                padding-left: 6px;
            }

            .form-current {
                flex: 1 0 100%;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.8;
            }

            .hour-line {
                display: inline-flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 2px 6px;
            }

            .window {
                margin-left: 4px;
            }

            .hour-line .window {
                margin-left: 0;
            }

            .open {
                color: var(--pmd-ok);
                margin-left: 4px;
            }

            .locked {
                color: var(--pmd-warn);
            }

            .needs {
                flex: 1 0 100%;
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .need {
                margin-top: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .item {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                color: var(--pmd-gold-bright);
            }

            .item-art {
                display: inline-flex;
                vertical-align: middle;
            }

            .item-art .art {
                width: 18px;
                height: 18px;
            }

            .have {
                color: var(--pmd-warn);
                margin-left: 4px;
            }

            .where {
                display: block;
                margin-top: 2px;
                opacity: 0.8;
            }

            .sources {
                margin: 0;
                padding-left: 1.2em;
                opacity: 0.8;
            }

            .notice {
                margin: 8px 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class LuminousSpringDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<LuminousSpringDialogData | null>(DIALOG_DATA, { optional: true });
    /** This Spring's regional forms, or null for the town's Spring. */
    protected readonly regionalSpring = regionalSpringAt(this.data?.regionId);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly evolutionScene = inject(EvolutionSceneService);
    private readonly evolutionMoves = inject(EvolutionMovesService);
    private readonly sync = inject(SyncService);
    private readonly bagExtras = inject(BagExtrasService);
    private readonly crashReports = inject(CrashReportService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    /** The game clock: the town sky's instant (a developer's pinned hour included). */
    private readonly lighting = inject(TownLightingService);

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, unknown>): string {
        this.language();
        const value: unknown = this.translate.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** What the last `refresh` read; the rows are worded from it, so they follow a language switch. */
    private readonly read = signal<SpringReading | null>(null);
    protected readonly rows = computed<EvolutionRow[]>(() => {
        const read = this.read();
        return read ? this.rowsOf(read) : [];
    });
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    protected readonly ribbons = signal(0);
    protected readonly notice = signal('');
    /** The game clock when the rows were last read (`SPRING_CLOCK_TICK_MS`). */
    private readonly now = signal(new Date(0));
    /** A row whose form the hour decides: a Rockruff's evolution, or a Lycanroc's change of form. */
    protected readonly hasHours = computed(() => this.rows().some(row => row.hours.length > 0 || row.form !== undefined));
    /** The one line saying whose clock the hours are on, and where it is now. */
    protected readonly clockLine = computed(() => {
        const now = this.now();
        return this.t('story.spring.clock', {
            phase: this.t(HUB_CLOCK_PHASE_KEYS[lightingPhaseAtTime(now)]),
            townTime: formatTownTime(now, documentLocale(this.host.nativeElement.ownerDocument)),
            time: this.localTime(now),
        });
    });

    /** The white column chases the green one; cleared if the dialog closes
     *  first, so a timer cannot fire a beam into a torn-down scene. */
    private columnTimer?: ReturnType<typeof setTimeout>;
    /** Re-reads the game clock while the Spring is open. */
    private readonly clockTimer: ReturnType<typeof setInterval>;

    constructor() {
        void this.refresh();
        this.clockTimer = setInterval(() => this.tick(), SPRING_CLOCK_TICK_MS);
        this.dialogRef.closed.subscribe(() => {
            clearTimeout(this.columnTimer);
            clearInterval(this.clockTimer);
        });
        inject(DestroyRef).onDestroy(() => clearInterval(this.clockTimer));
    }

    /**
     * The clock moved on: a new window re-reads the rows (the open form
     * changes), anything else only the clock line's time.
     */
    private tick(): void {
        const now = this.lighting.now();
        if (!this.hasHours()) return;
        if (evolutionHourAt(now) !== evolutionHourAt(this.now())) {
            void this.refresh();
            return;
        }
        this.now.set(now);
    }

    protected async evolve(member: PmdRosterEntry, option: EvolutionOption): Promise<void> {
        // The rows were read a few seconds ago at most; the hour may have
        // turned since, and the form is the hour's, never the row's.
        if (option.condition === 'time' && option.hour !== evolutionHourAt(this.lighting.now())) {
            await this.refresh();
            this.notice.set(this.t('story.spring.hour-passed'));
            return;
        }
        if (option.condition === 'ribbon') {
            const spent = await this.spend(member, LUMINOUS_RIBBON_ID);
            if (!spent) {
                this.notice.set(this.t('story.spring.need-ribbon'));
                return;
            }
        } else if (option.condition === 'item' && option.evoItem) {
            const spent = await this.spend(member, option.evoItem);
            if (!spent) {
                this.notice.set(
                    option.evoItemName
                        ? this.t('story.spring.need-item', { item: this.costItemName(option) })
                        : this.t('story.spring.need-special-item'),
                );
                return;
            }
        }
        // The spring's two columns (doc 30 §3.3, A5): green while the old
        // form goes, white while the new one arrives. Emitted with no tile,
        // so the hub anchors them on the leader — the dialog knows the
        // roster and not the map, and the spring is where the leader stands.
        emitColumn('evolution-start');
        this.columnTimer = setTimeout(() => emitColumn('evolution-finish'), COLUMN_HOLD_MS);
        // Saved first, played after: a tab closed mid-scene keeps the evolution.
        const evolved = await this.save.applyEvolution(member.id, option.toSpecies, option.toDexNo);
        // A Rockruff becomes a Lycanroc for good: its form is fixed as it evolves.
        if (evolved && option.hour !== undefined) await this.save.setStoryFlag(hourFormFixedFlag(member.id));
        this.sync.markDirty();
        await this.refresh();
        if (!evolved) return;
        await this.evolutionScene.playRoster(member, evolved);
        await this.teachEvolutionMoves(evolved);
        await this.tellBoostsBack();
        afterNextRender(() => this.refocus(), { injector: this.injector });
    }

    /**
     * A Lycanroc's one free change into the form of the hour (owner
     * 2026-12-19): asked first, since it cannot be undone, then saved as an
     * evolution is (`applyEvolution` keeps its id, level, moves, IQ, held
     * item and nickname) and marked spent (`hourFormFixedFlag`). The hour may
     * have turned since the rows were read, and the form is the hour's, never
     * the row's; the change is read fresh after the question, so a second
     * press, or another tab, never spends it twice.
     */
    protected async changeForm(member: PmdRosterEntry, swap: HourFormSwap): Promise<void> {
        if (swap.hour !== evolutionHourAt(this.lighting.now())) {
            await this.refresh();
            this.notice.set(this.t('story.spring.hour-passed'));
            return;
        }
        const sure = await this.dialogs.confirm({
            title: this.t('story.spring.form-confirm-title'),
            body: this.t('story.spring.form-confirm-body', { species: this.nameOf(member), into: swap.toSpecies }),
            confirmLabel: this.t('story.spring.form-confirm-yes'),
            cancelLabel: this.t('story.spring.form-confirm-no'),
            defaultTo: 'cancel',
        });
        // Not now: the confirm hands focus back to the button that asked.
        if (!sure) return;
        if (swap.hour !== evolutionHourAt(this.lighting.now())) {
            await this.refresh();
            this.notice.set(this.t('story.spring.hour-passed'));
            return;
        }
        const fresh = (await this.save.getRoster()).find(entry => entry.id === member.id);
        if (!fresh || fresh.species !== member.species || !hourFormChangeOpen(fresh, (await this.save.getProfile()).storyFlags)) {
            await this.refresh();
            return;
        }
        emitColumn('evolution-start');
        this.columnTimer = setTimeout(() => emitColumn('evolution-finish'), COLUMN_HOLD_MS);
        // Saved first, played after: a tab closed mid-scene keeps the change.
        // The form is changed before the change is marked spent, so a write
        // that fails between the two leaves the player their change rather
        // than taking it for nothing.
        const changed = await this.save.applyEvolution(member.id, swap.toSpecies, swap.toDexNo);
        if (changed) await this.save.setStoryFlag(hourFormFixedFlag(member.id));
        this.sync.markDirty();
        await this.refresh();
        if (!changed) return;
        await this.evolutionScene.playRoster(member, changed, 'form');
        await this.tellBoostsBack();
        afterNextRender(() => this.refocus(), { injector: this.injector });
    }

    /**
     * The moves the new species learns on evolving, offered once the scene is
     * over, and what became of each on the notice line. The evolution is
     * already saved: a failed write costs the move alone, and Electivire
     * still has it.
     */
    private async teachEvolutionMoves(evolved: PmdRosterEntry): Promise<void> {
        const lines = await this.evolutionMoves
            .teach(evolved.id)
            .catch(this.crashReports.reportRejection('spring/evolution-moves'));
        this.notice.set((lines ?? []).map(line => this.t(line.key, line.params)).join(' '));
    }

    /** What the new species' lower limits gave back, told once the scene is over. */
    private async tellBoostsBack(): Promise<void> {
        await this.bagExtras.tellBoosts(() => true).catch(this.crashReports.reportRejection('spring/boost-returns'));
    }

    /**
     * Spend one `itemId` for `member`'s evolution: the copy it holds first
     * (read fresh, so a copy taken back meanwhile is not spent twice), else
     * one from the bag.
     */
    private async spend(member: PmdRosterEntry, itemId: string): Promise<boolean> {
        const fresh = (await this.save.getRoster()).find(entry => entry.id === member.id);
        if (fresh && spendableHeldItem(fresh) === itemId) {
            await this.save.updateRosterEntry(fresh.id, { heldItem: null });
            return true;
        }
        return this.save.removeFromBag(itemId, 1);
    }

    /** This option spends the item the member holds rather than a bag copy. */
    protected usesHeld(member: PmdRosterEntry, option: EvolutionOption): boolean {
        const item = option.condition === 'ribbon' ? LUMINOUS_RIBBON_ID : option.condition === 'item' ? option.evoItem : undefined;
        return item !== undefined && spendableHeldItem(member) === item;
    }

    /** The name of the item an option spends. */
    protected costItemName(option: EvolutionOption): string {
        const itemId = option.condition === 'ribbon' ? LUMINOUS_RIBBON_ID : option.evoItem;
        return itemId ? this.itemName(itemId) : '';
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /**
     * The button that opened the scene left with the row it evolved, so the
     * scene's focus restore has nowhere to land: the next evolution, else the
     * close button, keeps a keyboard or pad player inside the spring. After
     * a render, so the rows it picks from are the refreshed ones.
     */
    private refocus(): void {
        const host = this.host.nativeElement;
        if (!host.isConnected) return;
        // What the evolution taught, before the focus: the press may have come from far down the list.
        host.querySelector('.notice')?.scrollIntoView?.({ block: 'nearest' });
        const active = host.ownerDocument.activeElement;
        if (active && active !== host.ownerDocument.body && host.contains(active)) return;
        (host.querySelector<HTMLElement>('button.action') ?? host.querySelector<HTMLElement>('button'))?.focus();
    }

    /** What the team calls this Pokémon: its nickname, else its species. */
    protected nameOf(member: PmdRosterEntry): string {
        return pokemonName(member);
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set([...set, itemId]));
    }

    /** "You have none", or where the copies the player does have are. */
    protected haveText(item: ItemView): string {
        if (item.heldHere) return this.t('story.spring.have-held');
        if (item.inBag > 0) return this.t('story.spring.have-bag', { count: item.inBag });
        if (item.inStorage > 0) return this.t('story.spring.have-storage', { count: item.inStorage });
        if (item.heldBy) return this.t('story.spring.have-held-by', { name: item.heldBy });
        return this.t('story.spring.have-none');
    }

    private async refresh(): Promise<void> {
        const [roster, bag, storage, profile] = await Promise.all([
            this.save.getRoster(),
            this.save.getBag(),
            this.save.getStorage(),
            this.save.getProfile(),
        ]);
        const now = this.lighting.now();
        this.now.set(now);
        this.ribbons.set(bag.find(e => e.itemId === LUMINOUS_RIBBON_ID)?.qty ?? 0);
        this.read.set({ roster, bag, storage, storyFlags: profile.storyFlags, now });
    }

    /** The rows of one reading of the save, in the player's language. */
    private rowsOf({ roster, bag, storage, storyFlags, now }: SpringReading): EvolutionRow[] {
        const ribbons = bag.find(e => e.itemId === LUMINOUS_RIBBON_ID)?.qty ?? 0;
        const bagItemIds = bag.map(e => e.itemId);
        const held = (itemId: string, member: PmdRosterEntry): Omit<ItemView, 'id' | 'name'> => {
            const holder = roster.find(other => other.id !== member.id && spendableHeldItem(other) === itemId);
            return {
                inBag: bag.find(e => e.itemId === itemId)?.qty ?? 0,
                inStorage: storage.find(e => e.itemId === itemId)?.qty ?? 0,
                ...(spendableHeldItem(member) === itemId ? { heldHere: true } : {}),
                ...(holder ? { heldBy: pokemonName(holder) } : {}),
            };
        };
        return roster
            .map(member => {
                // Its own held item counts as one in the bag (`spend` takes it first).
                const own = spendableHeldItem(member);
                const args = [
                    member.species,
                    member.level,
                    ribbons + (own === LUMINOUS_RIBBON_ID ? 1 : 0),
                    member.iq ?? 0,
                    own ? [...bagItemIds, own] : bagItemIds,
                    member.moves,
                    member.gender,
                    this.siteFor(member, now),
                ] as const;
                const options = evolutionOptionsFor(...args);
                const needs = evolutionNeedsFor(...args);
                return {
                    member,
                    options: options.filter(option => option.condition !== 'time'),
                    needs: needs
                        .filter(need => need.need !== 'time')
                        .map(need => this.needView(need, member, id => held(id, member))),
                    hours: this.hourViews(member, options, needs, now),
                    form: hourFormChangeOpen(member, storyFlags) ? this.formView(member, now) : undefined,
                };
            })
            .filter(
                row => row.options.length > 0 || row.needs.length > 0 || row.hours.length > 0 || row.form !== undefined,
            );
    }

    /**
     * This Spring, for `member`: its region, and for a registered Pokémon
     * the Guild Register's own test, so the Spring never makes a species
     * the register would refuse on the next sync.
     */
    private siteFor(member: PmdRosterEntry, at: Date): EvolutionSite {
        const species = member.species;
        return {
            springRegion: this.regionalSpring?.regionId ?? null,
            at,
            ...(member.registered === true ? { accepts: (to: string) => registerEvolution(species, to) !== null } : {}),
        };
    }

    /**
     * The forms the game clock decides between, in the day's order: an
     * option the clock and the level allow now, or a `time` need, each with
     * its window in the player's own time.
     */
    private hourViews(
        member: PmdRosterEntry,
        options: readonly EvolutionOption[],
        needs: readonly EvolutionNeed[],
        now: Date,
    ): HourView[] {
        const open = evolutionHourAt(now);
        const views: HourView[] = [];
        for (const hour of EVOLUTION_HOURS) {
            const option = options.find(row => row.condition === 'time' && row.hour === hour);
            const need = needs.find(row => row.need === 'time' && row.hour === hour);
            const toSpecies = option?.toSpecies ?? need?.toSpecies;
            if (!toSpecies) continue;
            const span = evolutionHourSpan(hour, now);
            const window = this.t('story.spring.hour-window', {
                window: this.t(SPRING_HOUR_KEYS[hour]),
                start: this.localTime(span.start),
                end: this.localTime(span.end),
            });
            const states: string[] = [];
            if (!option) {
                states.push(
                    hour === open
                        ? this.t('story.spring.hour-open')
                        : this.t('story.spring.hour-opens', { time: this.localTime(span.start) }),
                );
                // Only a level it has not reached: a level-30 Rockruff waits for the hour alone.
                if (need?.level && member.level < need.level) {
                    states.push(this.t('story.spring.hour-level', { level: need.level }));
                }
            }
            views.push({
                toSpecies,
                toTypes: (option?.toTypes ?? this.typesOf(need?.toSpecies)).join('/'),
                hour,
                window,
                now: hour === open,
                ...(option ? { option } : {}),
                states,
            });
        }
        return views;
    }

    /**
     * A member of a family the hour decides (a Lycanroc) that still has its
     * one free change (the caller asks `hourFormChangeOpen`): the form of the
     * hour to change into, or, when it is already that form, a line naming it
     * and when its change could bring the next form. Undefined for any other
     * Pokémon, and for a registered one whose change the Guild Register would
     * refuse (mirroring `siteFor`).
     */
    private formView(member: PmdRosterEntry, now: Date): FormView | undefined {
        const swap = hourFormSwapFor(member.species, now);
        if (swap) {
            if (member.registered === true && registerSpeciesChange(member.species, swap.toSpecies) === null) {
                return undefined;
            }
            const span = evolutionHourSpan(swap.hour, now);
            return {
                kind: 'swap',
                swap,
                toTypes: swap.toTypes.join('/'),
                window: this.t('story.spring.hour-window', {
                    window: this.t(SPRING_HOUR_KEYS[swap.hour]),
                    start: this.localTime(span.start),
                    end: this.localTime(span.end),
                }),
            };
        }
        const name = pmdGenerations.get(9).species.get(member.species)?.name;
        if (!name || !hourFormGroups().some(group => group.includes(name))) return undefined;
        // Already the form of the hour: the next window, and the form it brings.
        const hour = evolutionHourAt(now);
        const nextHour = EVOLUTION_HOURS[(EVOLUTION_HOURS.indexOf(hour) + 1) % EVOLUTION_HOURS.length];
        const opens = evolutionHourSpan(nextHour, now).start;
        const next = hourFormSwapFor(member.species, opens);
        return {
            kind: 'current',
            line: this.t('story.spring.form-current', {
                form: name,
                next: next?.toSpecies ?? '',
                window: this.t(SPRING_HOUR_KEYS[nextHour]),
                time: this.localTime(opens),
            }),
        };
    }

    /** A species' types, for a locked form's line. */
    private typesOf(species: string | undefined): readonly string[] {
        return species ? (pmdGenerations.get(9).species.get(species)?.types ?? []) : [];
    }

    /** `9:00 PM`: an instant on the player's own clock, in the page's language. */
    private localTime(instant: Date): string {
        const lang = documentLocale(this.host.nativeElement.ownerDocument);
        try {
            return new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' }).format(instant);
        } catch {
            return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(instant);
        }
    }

    /** A game region's name, in the player's language. */
    private regionName(regionId: string): string {
        const region = REGIONS.find(row => row.id === regionId);
        return region ? this.t(`${region.keyBase}.name`) : regionId;
    }

    /** One `EvolutionNeed` in the player's words, with its item and where that item comes from. */
    private needView(
        need: EvolutionNeed,
        member: PmdRosterEntry,
        held: (itemId: string) => Omit<ItemView, 'id' | 'name'>,
    ): NeedView {
        const into = need.toSpecies;
        const itemView = (id: string): ItemView => ({ id, name: this.itemName(id), ...held(id) });
        switch (need.need) {
            case 'item': {
                const item = itemView(need.item ?? '');
                return {
                    toSpecies: into,
                    text: this.t('story.spring.need-item-line', { into }),
                    item,
                    sources: item.inBag + item.inStorage > 0 || item.heldHere || item.heldBy ? [] : this.sourceLines(item.id),
                };
            }
            case 'ribbon': {
                const item = itemView(LUMINOUS_RIBBON_ID);
                return {
                    toSpecies: into,
                    text: this.t('story.spring.need-item-line', { into }),
                    item,
                    sources: item.inStorage > 0 || item.heldHere || item.heldBy ? [] : this.sourceLines(LUMINOUS_RIBBON_ID),
                };
            }
            case 'iq': {
                const params = { into, need: need.iqReq ?? 0, iq: member.iq ?? 0 };
                if (!need.needsRibbon) {
                    return { toSpecies: into, text: this.t('story.spring.need-iq-line', params), sources: [] };
                }
                const item = itemView(LUMINOUS_RIBBON_ID);
                return {
                    toSpecies: into,
                    text: this.t('story.spring.need-iq-ribbon-line', params),
                    item,
                    sources: item.inBag + item.inStorage > 0 || item.heldHere || item.heldBy ? [] : this.sourceLines(LUMINOUS_RIBBON_ID),
                };
            }
            case 'move':
                return {
                    toSpecies: into,
                    text: this.t('story.spring.need-move-line', { into, move: need.move ?? '', level: need.level ?? 1 }),
                    sources: [],
                };
            case 'region':
                return {
                    toSpecies: into,
                    text: this.t('story.spring.need-region-line', { into, region: this.regionName(need.regionId ?? '') }),
                    sources: [],
                };
            case 'register':
                return { toSpecies: into, text: this.t('story.spring.need-register-line', { into }), sources: [] };
            case 'time':
                // Listed in the row's hours (`hourViews`), never as a need line.
                return { toSpecies: into, text: '', sources: [] };
        }
    }

    /**
     * Where `itemId` comes from, one place a line, read off `itemSources`
     * (the published treasure odds: a place is named exactly when its odds
     * for the item are above zero).
     */
    private sourceLines(itemId: string): string[] {
        const sources = itemSources(itemId);
        const lines: string[] = [];
        if (sources.stallDungeons.length > 0) {
            const names = sources.stallDungeons.map(id => dungeonNameById(key => this.t(key), id) ?? id);
            lines.push(this.t('story.spring.source.stall', { dungeons: this.list(names, 'conjunction') }));
        }
        const boxNames = (filter: (box: (typeof sources.boxes)[number]) => boolean): string =>
            this.list(
                sources.boxes.filter(filter).map(box => this.itemName(box.boxId)),
                'disjunction',
            );
        if (sources.boxes.some(box => box.onFloors && box.inChambers)) {
            lines.push(this.t('story.spring.source.box-floor-chamber', { boxes: boxNames(box => box.onFloors && box.inChambers) }));
        }
        if (sources.boxes.some(box => box.onFloors && !box.inChambers)) {
            lines.push(this.t('story.spring.source.box-floor', { boxes: boxNames(box => box.onFloors && !box.inChambers) }));
        }
        if (sources.boxes.some(box => !box.onFloors && box.inChambers)) {
            lines.push(this.t('story.spring.source.box-chamber', { boxes: boxNames(box => !box.onFloors && box.inChambers) }));
        }
        if (sources.floor) lines.push(this.t('story.spring.source.floor'));
        if (sources.greenCounter) lines.push(this.t('story.spring.source.counter'));
        if (sources.importStall) lines.push(this.t('story.spring.source.import'));
        if (lines.length === 0) lines.push(this.t('story.spring.source.none'));
        return lines;
    }

    private list(names: readonly string[], type: 'conjunction' | 'disjunction'): string {
        const lang = documentLocale(this.host.nativeElement.ownerDocument);
        try {
            return new Intl.ListFormat(lang, { style: 'long', type }).format(names);
        } catch {
            return names.join(', ');
        }
    }
}
