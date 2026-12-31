import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';

import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import {
    eggMoveBaseSpecies,
    eggMovesFor,
    normalizeMoveLinks,
    ppAfterTm,
    rankForRp,
    relearnableMoves,
} from '../../../../dungeon/lib/progression';
import { MoveDetailsComponent } from '../../../../../shared/components/move-details/move-details.component';
import { WikiMoveButtonComponent } from '../../../../../shared/components/wiki-move-button/wiki-move-button.component';
import { MoveColumnsDirective } from '../../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../../shared/components/move-row/move-row.component';
import {
    moveRowAriaLabel,
    moveRowFacts,
    type MoveRowFacts,
    type MoveRowPp,
} from '../../../../../shared/components/move-row/move-row-label';
import type { CraftIngredient } from '../../../../../shared/config/craft-recipes.config';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { craftCounts, ingredientSpendPlan } from '../../../../../shared/lib/craft-resolver/craft-resolver';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import {
    TM_TUTOR_MATERIALS,
    canPayTutor,
    tmShortfall,
    tmTutorCost,
    tmTutorMoves,
    type TmMaterialSource,
} from '../../../lib/tm-tutor';
import { hatchedHere } from '../../../lib/eggs/hatched-here';
import { tmLearners, tmOtherLearnersLine, withoutMember, type TmLearners } from '../../../lib/tm-learners';

/**
 * Which stock the counter is showing: each page is one price. `tm` is the
 * one paid in crafted materials rather than Poké.
 */
type Page = 'relearn' | 'egg' | 'tm';

/** Where the cursor is. One flat union; the hint line reads it. */
type Step = 'member' | 'page' | 'move' | 'confirm' | 'forget';

/** The confirm page's two rows. */
const TEACH = 'teach';
const OTHER = 'other';

/**
 * What a move page's row hands `app-move-row` (doc 85 §3): the move's
 * registry facts, its PP, the known word and the price.
 */
interface RelearnerMoveRow extends MoveRowFacts {
    readonly name: string;
    /**
     * The move's full PP, `now/max` at its max: what a taught move arrives
     * with, and on the keep-4 page the figure the details box beside it
     * shows (this counter does not read the member's spent PP).
     */
    readonly pp: MoveRowPp;
    /** "already knows it", or ''. */
    readonly state: string;
    /** What it costs on this page ("500 Poké", "5 × Plank, 5 × Nails"), or '' (known, or the keep-4 page). */
    readonly price: string;
    /** The TM page's price, material by material, for their pictures; none on a Poké page. */
    readonly materials: readonly MaterialPart[];
}

/** One material of a price: "5 × Plank". */
interface MaterialPart {
    readonly itemId: string;
    readonly text: string;
}

/** Each open counter's details panel gets its own DOM id. */
let nextDetailsId = 0;

/**
 * Electivire's counter on the Guild Grounds — the move relearner and the
 * egg-move tutor, which are one Pokémon at one stall because they are the
 * same question asked twice (doc 30 §1.5).
 *
 * ## The two pages, and why they are priced apart
 *
 * *Relearn* gives back a LEVEL-UP move the Pokémon could already have known
 * — nothing it has not reached the level for, nothing from a TM. That is
 * Explorers of Sky's relearner exactly, and it is the cheap page
 * (`BALANCE.relearnCost`) because it undoes a mistake rather than granting
 * anything new.
 *
 * *Egg moves* are never taught in Explorers of Sky. The page lists its egg
 * moves for the line's BASE form and the main series' together
 * (`eggMovesFor`). They cost more (`BALANCE.eggMoveCost`), less for a
 * Pokémon the player hatched (`BALANCE.eggMoveHatchedCost`, `hatchedHere`),
 * which the page row and the stock's hint say, and they are gated on rank
 * (`BALANCE.eggMoveRankTier`, doc 04's ladder — Silver by default), because
 * a move a line cannot reach at any level is a real power spike and the rank
 * ladder is where this game puts those.
 *
 * *TM moves* (Discord, owner-approved 2026-12-10, epic #84) are any TM's
 * move the species can learn, taught without the disc and paid for in
 * CRAFTED materials from the bag and storage, never Poké
 * (`features/town/lib/tm-tutor.ts`, `BALANCE.tmSupply.tutorCost`): the
 * price follows the disc's tier, and the materials a page needs are listed
 * under it with how many the player holds, so a greyed row says why. When
 * a move on the page cannot be paid for, the hint adds what is missing and
 * where each piece is made (station, tools, inputs, and whether its recipe
 * comes from a scroll), derived from `CRAFT_RECIPES` by `tmShortfall`, and
 * that stations and tools are on the Workshop shelf at Sudowoodo Wares: a
 * new player holds none of it, and every row greyed with no reason taught
 * nothing (2026-12-19, parent #6397).
 *
 * Any page can be turned off (`moveRelearnerEnabled`, `eggMovesEnabled`,
 * `tmSupply.tutorEnabled`). With all three off the station does not stand
 * at all — the scene checks the same flags before drawing the keeper — so
 * this component never has to render an empty counter.
 *
 * ## Keyboard, pad and reader
 *
 * Every page is one `lib-game-menu`: roving tabindex (ONE Tab stop), arrows
 * + Home/End + typeahead from `@angular/aria`, and Enter/Space through the
 * focused row's own click. The list is the dialog's arrow owner
 * (`data-pmd-arrow-owner`): `DialogService` forwards the d-pad to it as
 * arrow keys and A clicks the focused row, so the menu's own pad actions
 * are off (one press, one move). Before 2026-12-07 it was not, and the
 * dialog's walk, which skips the menu's `tabindex="-1"` rows, took every
 * Down from the first row straight to Back: no other row could be reached
 * by the arrow keys. Left/Right hand focus back to that walk (`onListKey`).
 * A move the player cannot take (already known, or beyond the purse) is
 * `disabled` on the option rather than missing from it, and the reason rides
 * the row's own label — a price you cannot pay is information, and a row
 * that vanished teaches nothing.
 *
 * The stock and keep-4 pages draw each move as `app-move-row` (doc 85 §3,
 * §10): the type badge, the name, the category glyph, power and PP in
 * columns, with the price (or "already knows it") after the name. The row
 * is only how it looks; the option keeps its label (typeahead's words) and
 * gets the row's accessible name, `moveRowAriaLabel` with the price or the
 * known word as its state. The member, page and confirm pages stay plain
 * labels.
 *
 * The keep-4 flow is the game's existing one, asked here instead of in a
 * dungeon: a full moveset means picking what to forget, and backing out of
 * that page charges nothing.
 *
 * ## What a move does, before it is paid for
 *
 * A player spent 2000 Poké on egg moves without knowing what they did
 * (Discord pass dec7, owner-approved 2026-12-06). So every page that names a
 * move draws `app-move-details` beside the list (type, category, power,
 * accuracy, PP, range, targets and the effect): the row under the cursor on
 * the stock and the keep-4 pages, the chosen move on the confirm page. It is
 * a polite live region, the main menu's description strip's rule, so a
 * screen reader hears the details as the cursor moves.
 *
 * Picking a move from the stock never pays. It opens the CONFIRM page (the
 * move's details, then Teach it for the price, or Choose another), because a
 * tap or a pad's A on a row is also how a touch player would first see
 * that row: with the purchase on the pick, the only way to read a move was
 * to buy it.
 *
 * Beside Back, "Read more in the Wiki" opens that move in the wiki
 * over the counter, which waits on the same page and row (doc 101 §8,
 * ticket 13).
 */
@Component({
    selector: 'app-move-relearner-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        LibGameMenuComponent,
        LibGameMenuRowDirective,
        MoveDetailsComponent,
        MoveColumnsDirective,
        MoveRowComponent,
        WikiMoveButtonComponent,
        ItemIconComponent,
    ],
    host: { '(keydown)': 'onListKey($event)' },
    template: `
        <app-pmd-dialog-frame [label]="t('story.relearner.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.relearner.title') }}</h2>
            <p class="hint">{{ hint() }}</p>

            <div class="counter" [class.with-details]="shownMove() !== null">
                <!-- The list owns Up/Down (the dialog's walk stands down and
                     forwards the d-pad to it as arrow keys); Left/Right hand
                     focus back to the walk, so the pad reaches Back. -->
                <div class="list" data-pmd-arrow-owner [attr.data-pmd-hold-subject]="step()" [appMoveColumns]="moveColumns()">
                    <lib-game-menu
                        [options]="options()"
                        [ariaLabel]="hint()"
                        [gamepadEnabled]="false"
                        [crossAxisNav]="false"
                        [(activeIndex)]="activeIndex"
                        (selected)="onSelected($event)"
                        (back)="onMenuBack()">
                        <!-- A move page's row is app-move-row (doc 85 §3);
                             the option's aria-label says it in words. Every
                             other page keeps its label. -->
                        <ng-template [libGameMenuRow]="options()" let-row let-i="index">
                            @if (moveRows()[i]; as move) {
                            <span class="move-cell">
                            <app-move-row
                                [name]="move.name"
                                [type]="move.type"
                                [category]="move.category"
                                [power]="move.power"
                                [pp]="move.pp"
                                [state]="stateOrPrice(move)" />
                            <!-- The TM page's price is a line of its own: beside
                                 the name it left the name no room. A move
                                 already known keeps the line, empty, so the
                                 rows stay one height. -->
                            @if (onTmStock()) {
                            <span class="price materials">
                                @for (part of move.materials; track part.itemId) {
                                <span class="material">@if (hasIcon(part.itemId)) {<app-item-icon class="item-art" [itemId]="part.itemId" (failed)="iconFailed(part.itemId)" />}{{ part.text }}{{ $last ? '' : materialsSeparator() }}</span>
                                }
                            </span>
                            }
                            </span>
                            } @else {
                            <span>
                                @for (itemId of rowArt(row.value); track itemId) {
                                <app-item-icon class="item-art" [itemId]="itemId" (failed)="iconFailed(itemId)" />
                                }
                                {{ row.label }}
                            </span>
                            }
                        </ng-template>
                    </lib-game-menu>
                </div>

                @if (shownMove() !== null) {
                <div class="details" aria-live="polite" aria-atomic="true">
                    <app-move-details [id]="detailsId" [move]="shownMove()" />
                    @if (otherLearners(); as line) {
                    <p class="others">{{ line }}</p>
                    }
                </div>
                }
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <!-- Leaving is the frame's X; Back walks the deeper pages up. -->
            <div pmdDialogFooter class="foot">
                @if (onTmPage()) {
                <span class="purse">{{ materialsHeld() }}</span>
                } @else {
                <span class="purse">{{ t('story.relearner.purse', { money: money() }) }}</span>
                }
                @if (step() !== 'member') {
                <span class="actions">
                    <!-- Down here a long stock or a long effect never
                         scrolls it away. -->
                    @if (shownMove(); as shown) {
                    <app-wiki-move-button [move]="shown" />
                    }
                    <button type="button" libGameBtn variant="secondary" class="action" (click)="goBack()">
                        {{ t('story.relearner.back') }}
                    </button>
                </span>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                /* Room for the list and the move's details side by side,
                   bounded by the screen the pane has (a zoomed pane, so the
                   viewport length is multiplied back down). */
                width: min(720px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            /* The list takes the room the details can spare: a move with its
               word, or three materials, is one line (the two still sit side by
               side at 1280x720). The list and the details side by side, the details held
               in view while a long stock scrolls; they stack when the pane is
               too narrow for both. */
            .counter.with-details {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-start;
                gap: 12px;
            }

            .counter.with-details .list {
                flex: 4 1 270px;
                min-width: 0;
            }

            .details {
                flex: 1 1 230px;
                min-width: 0;
                position: sticky;
                top: 0;
            }

            /* Who else could be taught the move: a fact about the player's
               team, in the good-news color the words carry on their own. */
            .others {
                margin: 8px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-ok);
            }

            .notice {
                margin: 8px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold);
            }

            /* Sized to its content and allowed to yield (flex: 0 1 auto), the
               rule the frame's doc comment sets for every footer: it must not
               reserve a block for text it does not hold. */
            .foot {
                display: flex;
                flex: 0 1 auto;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .purse {
                min-width: 0;
                opacity: 0.8;
            }

            .actions {
                display: flex;
                flex: none;
                align-items: stretch;
                gap: 6px;
            }

            /* A move row's price, after the name: a step smaller than the
               name, on one line, at the row's own color (it is read, so no
               dimming beyond what a greyed row already gets). */
            .price {
                font-size: max(var(--ui-text-floor, 0px), 0.86em);
                white-space: nowrap;
            }

            .move-cell {
                --move-row-wrap: wrap;
                --move-row-name-space: normal;
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-width: 0;
            }

            /* Under the move, in line with its badge. Whole materials wrap
               when a narrow pane has no room for all three. */
            .materials {
                display: flex;
                flex-wrap: wrap;
                column-gap: 0.25em;
                font-size: max(var(--ui-text-floor, 0px), 0.8em);
                min-height: 1.3em;
                line-height: 1.3;
            }

            /* A list of moves needs the menu's own inset for its columns. */
            .counter.with-details lib-game-menu {
                --lib-game-menu-border-width: 0;
                --lib-game-menu-item-padding: 10px 8px 10px 26px;
            }

            /* A material's picture beside its name. The negative margins
               leave the line box to the text, so a row is as tall with a
               picture as without one. */
            .item-art {
                display: inline-flex;
                width: 1.2em;
                height: 1.2em;
                margin-block: -0.5em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }
        `,
    ],
})
export class MoveRelearnerDialogComponent {
    protected readonly dialogRef = inject(DialogRef);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly dialogs = inject(DialogService);
    private readonly sync = inject(SyncService);

    protected readonly step = signal<Step>('member');
    protected readonly notice = signal('');
    protected readonly money = signal(0);
    /** Rank tier now — the egg page's gate (doc 04). */
    private readonly rankTier = signal(1);
    /** Usable copies of every item in the bag and storage: the TM page's purse. */
    private readonly materials = signal<ReadonlyMap<string, number>>(new Map());

    private readonly party = signal<PmdRosterEntry[]>([]);
    /** The save's Eggs, as stored: which older hatchlings are the player's own (`hatchedHere`). */
    private readonly eggs = signal<unknown>(null);
    /**
     * The whole roster, party and Friend Areas alike: the TM page names
     * who ELSE could be taught the move under the cursor (`tm-learners.ts`,
     * Discord 12-11, owner-approved 2026-12-19).
     */
    private readonly roster = signal<PmdRosterEntry[]>([]);
    /** Who can learn each TM move the page has shown, over `roster`; absent while it is read. */
    private readonly learners = signal<ReadonlyMap<string, TmLearners>>(new Map());
    private readonly learnsetCache = new Map<string, Promise<boolean>>();
    private readonly memberId = signal('');
    private readonly page = signal<Page>('relearn');
    /** The stock for the chosen member + page; empty while it loads. */
    private readonly stock = signal<string[]>([]);
    /** The move being bought, held through the confirm and keep-4 pages. */
    private readonly pending = signal('');
    /** The menu's cursor, read for the details panel. */
    protected readonly activeIndex = signal(0);
    protected readonly detailsId = `relearner-move-details-${nextDetailsId++}`;

    protected readonly member = computed(
        () => this.party().find(entry => entry.id === this.memberId()) ?? null,
    );

    /** The player hatched the chosen Pokémon, so its egg moves cost less. */
    private readonly hatched = computed(() => {
        const member = this.member();
        return member !== null && hatchedHere(member, this.eggs());
    });

    /** The TM page's stock, confirm or keep-4 page is up: its purse is materials. */
    protected readonly onTmPage = computed(() => this.page() === 'tm' && this.step() !== 'member' && this.step() !== 'page');

    /** The TM page's stock is up: each row carries its price on a second line. */
    protected readonly onTmStock = computed(() => this.page() === 'tm' && this.step() === 'move');

    constructor() {
        void this.reload();
        effect(() => {
            const move = this.page() === 'tm' ? this.shownMove() : null;
            const roster = this.roster();
            if (move) untracked(() => this.readLearners(move, roster));
        });
    }

    /**
     * The line under the move's details on the TM page: who else of the
     * player's Pokémon can learn it. Null on every other page, and on the
     * keep-4 page, whose moves are the member's own.
     */
    protected readonly otherLearners = computed<string | null>(() => {
        if (this.page() !== 'tm' || this.step() === 'forget') return null;
        const move = this.shownMove();
        if (!move) return null;
        const learners = this.learners().get(move);
        return tmOtherLearnersLine(learners && withoutMember(learners, this.memberId()), (k, p) => this.t(k, p));
    });

    private readLearners(move: string, roster: readonly PmdRosterEntry[]): void {
        if (this.learners().has(move)) return;
        void tmLearners(move, roster, undefined, this.learnsetCache).then(found => {
            // A purchase re-reads the roster; an answer over the old one is dropped.
            if (this.roster() !== roster) return;
            this.learners.update(map => new Map(map).set(move, found));
        });
    }

    protected t(key: string, params?: object): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    /** Profile, roster and materials, re-read after every purchase so each purse is live. */
    private async reload(): Promise<void> {
        const [profile, roster, bag, storage, records] = await Promise.all([
            this.save.getProfile(),
            this.save.getRoster(),
            this.save.getBag(),
            this.save.getStorage(),
            this.save.getTownRecords(),
        ]);
        this.eggs.set(records.eggs);
        this.money.set(profile.money);
        this.materials.set(craftCounts(bag, storage));
        this.rankTier.set(rankForRp(profile.rankPoints).tier);
        this.roster.set(roster);
        // A taught move changes who knows what: every line is read again.
        this.learners.set(new Map());
        // The active party, leader first — a counter teaches moves to the
        // Pokémon you brought, not to the whole storage box.
        this.party.set(
            roster
                .filter(entry => entry.partySlot >= 0)
                .sort((a, b) => a.partySlot - b.partySlot),
        );
    }

    // ─── the four pages ───

    protected readonly options = computed<LibGameMenuOption<string>[]>(() => {
        switch (this.step()) {
            case 'member':
                return this.party().length
                    ? this.party().map(entry => ({
                          label: `${pokemonName(entry)}  Lv ${entry.level}`,
                          value: entry.id,
                      }))
                    : [{ label: this.t('story.relearner.no-party'), value: '', disabled: true }];
            case 'page':
                return this.pageOptions();
            case 'move':
                return this.moveOptions();
            case 'confirm':
                return [
                    {
                        label:
                            this.page() === 'tm'
                                ? this.t('story.relearner.confirm.tm-teach', { cost: this.materialsLabel(this.pending()) })
                                : this.t('story.relearner.confirm.teach', { cost: this.cost() }),
                        value: TEACH,
                    },
                    { label: this.t('story.relearner.confirm.other'), value: OTHER },
                ];
            case 'forget':
                return (this.member()?.moves ?? []).map(move => ({
                    label: move,
                    value: move,
                    ariaLabel: this.moveRowAria(this.moveRow(move, '', '')),
                }));
        }
    });

    /** The move page's columns, one entry a move. */
    protected readonly moveColumns = computed(() =>
        this.moveRows().map(row => row && { ...row, state: this.stateOrPrice(row) }),
    );

    /**
     * What stands beside a move's name: "already knows it", or else its price
     * in Poké (a price in materials has a line of its own). Never both, so the
     * two share the row's one column.
     */
    protected stateOrPrice(row: RelearnerMoveRow): string {
        return row.state || (row.materials.length === 0 ? row.price : '');
    }

    /**
     * What `app-move-row` draws for each option, by index: a row on the
     * stock and keep-4 pages, null on every other page and for the stock's
     * "nothing here" row.
     */
    protected readonly moveRows = computed<(RelearnerMoveRow | null)[]>(() => {
        const step = this.step();
        const options = this.options();
        if (step !== 'move' && step !== 'forget') return options.map(() => null);
        return options.map(option => {
            const move = option.value;
            if (!move) return null;
            return step === 'forget' ? this.moveRow(move, '', '') : this.stockRow(move);
        });
    });

    /**
     * The move the details panel shows, or null on a page that names none:
     * the row under the cursor on the stock (a known or unaffordable move
     * too, since reading it is free) and the keep-4 page, and the chosen
     * move on the confirm page.
     */
    protected readonly shownMove = computed<string | null>(() => {
        switch (this.step()) {
            case 'move':
            case 'forget':
                return this.options()[this.activeIndex()]?.value || null;
            case 'confirm':
                return this.pending() || null;
            default:
                return null;
        }
    });

    /**
     * The counter's two pages. The egg page is SHOWN while rank-locked and
     * disabled with its requirement in the label, rather than hidden: a
     * player has to be able to learn that egg moves exist and what opens
     * them, which a missing row cannot teach.
     */
    private pageOptions(): LibGameMenuOption<string>[] {
        const rows: LibGameMenuOption<string>[] = [];
        if (BALANCE.moveRelearnerEnabled) {
            rows.push({
                label: this.t('story.relearner.page.relearn-row', {
                    cost: BALANCE.relearnCost,
                }),
                value: 'relearn',
            });
        }
        if (BALANCE.eggMovesEnabled) {
            const locked = this.rankTier() < BALANCE.eggMoveRankTier;
            rows.push({
                label: locked
                    ? this.t('story.relearner.page.egg-locked')
                    : this.t(this.hatched() ? 'story.relearner.page.egg-row-hatched' : 'story.relearner.page.egg-row', {
                          cost: this.eggMoveCost(),
                          full: BALANCE.eggMoveCost,
                      }),
                value: 'egg',
                disabled: locked,
            });
        }
        if (BALANCE.tmSupply.tutorEnabled) {
            rows.push({ label: this.t('story.relearner.page.tm-row'), value: 'tm' });
        }
        return rows;
    }

    /**
     * The stock, priced. A move already in the moveset is listed and
     * disabled ("already knows it") rather than dropped, so the list a
     * player reads is the same list every time they open it.
     */
    private moveOptions(): LibGameMenuOption<string>[] {
        if (this.page() === 'tm') return this.tmMoveOptions();
        const known = new Set(this.member()?.moves ?? []);
        const cost = this.cost();
        const rows = this.stock().map(move => {
            const isKnown = known.has(move);
            const tooDear = !isKnown && this.money() < cost;
            return {
                label: isKnown
                    ? this.t('story.relearner.move.known', { move })
                    : this.t('story.relearner.move.row', { move, cost }),
                value: move,
                disabled: isKnown || tooDear,
                ariaLabel: this.moveRowAria(this.stockRow(move)),
            };
        });
        return rows.length
            ? rows
            : [{ label: this.t('story.relearner.move.none'), value: '', disabled: true }];
    }

    /**
     * The TM page's stock: each move priced in its tier's materials, greyed
     * (not dropped) when already known or when the bag and storage cannot
     * pay, the money page's rule.
     */
    private tmMoveOptions(): LibGameMenuOption<string>[] {
        const known = new Set(this.member()?.moves ?? []);
        const rows = this.stock().map(move => {
            const isKnown = known.has(move);
            return {
                label: isKnown
                    ? this.t('story.relearner.move.known', { move })
                    : this.t('story.relearner.move.tm-row', { move, cost: this.materialsLabel(move) }),
                value: move,
                disabled: isKnown || !canPayTutor(tmTutorCost(move), this.materials()),
                ariaLabel: this.moveRowAria(this.stockRow(move)),
            };
        });
        return rows.length
            ? rows
            : [{ label: this.t('story.relearner.move.none'), value: '', disabled: true }];
    }

    /**
     * A stock row: the known word for a move the member already has, the
     * page's price otherwise (Poké, or the TM page's materials).
     */
    private stockRow(move: string): RelearnerMoveRow {
        if (this.member()?.moves.includes(move)) return this.moveRow(move, this.knownWord(move), '');
        if (this.page() !== 'tm') return this.moveRow(move, '', this.t('common_units.poke', { amount: this.cost() }));
        return this.moveRow(move, '', this.materialsLabel(move), this.materialParts(tmTutorCost(move)));
    }

    private moveRow(name: string, state: string, price: string, materials: readonly MaterialPart[] = []): RelearnerMoveRow {
        const full = getPMDMove(name).pp;
        return { name, ...moveRowFacts(name), pp: { now: full, max: full }, state, price, materials };
    }

    /**
     * "already knows it": the known row's line with the move's name taken
     * off its front, which is where all three packs put it. A translation
     * that does not open with the name keeps its whole line.
     */
    private knownWord(move: string): string {
        const line = this.t('story.relearner.move.known', { move });
        return line.startsWith(move) ? line.slice(move.length).replace(/^[\s:：]+/u, '') : line;
    }

    /** A move row's accessible name (`moveRowAriaLabel`), its state the price or the known word. */
    private moveRowAria(row: RelearnerMoveRow): string {
        return moveRowAriaLabel(
            { ...row, states: [row.state, row.price] },
            (key, params) => this.t(key, params),
        );
    }

    /** `move`'s price as words: "5 × Plank, 5 × Nails". */
    private materialsLabel(move: string): string {
        return this.ingredientsLabel(tmTutorCost(move));
    }

    private ingredientsLabel(inputs: readonly CraftIngredient[]): string {
        return this.materialParts(inputs)
            .map(part => part.text)
            .join(this.materialsSeparator());
    }

    private materialParts(inputs: readonly CraftIngredient[]): MaterialPart[] {
        return inputs.map(({ itemId, qty }) => ({
            itemId,
            text: this.t('story.relearner.materials.part', { qty, name: this.itemName(itemId) }),
        }));
    }

    protected materialsSeparator(): string {
        return this.t('story.relearner.materials.separator');
    }

    /** The pictures before a plain row's label: the materials that teaching the chosen TM move spends. */
    protected rowArt(value: string | undefined): readonly string[] {
        if (value !== TEACH || this.step() !== 'confirm' || this.page() !== 'tm') return [];
        return tmTutorCost(this.pending())
            .map(input => input.itemId)
            .filter(itemId => this.hasIcon(itemId));
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** Items whose every icon link failed: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemId));
    }

    /** The TM page's purse: how many of each tutor material the bag and storage hold. */
    protected materialsHeld(): string {
        const held = TM_TUTOR_MATERIALS.map(itemId => ({ itemId, qty: this.materials().get(itemId) ?? 0 }));
        return this.t('story.relearner.materials.have', { list: this.ingredientsLabel(held) });
    }

    protected hint(): string {
        switch (this.step()) {
            case 'member':
                return this.t('story.relearner.hint.member');
            case 'page': {
                const member = this.member();
                return this.t('story.relearner.hint.page', {
                    name: member ? pokemonName(member) : '',
                });
            }
            case 'move':
                if (this.page() === 'tm') return this.tmHint();
                return this.page() === 'egg' ? this.eggHint() : this.t('story.relearner.hint.relearn');
            case 'confirm': {
                const member = this.member();
                if (this.page() === 'tm') {
                    return this.t('story.relearner.hint.confirm-tm', {
                        name: member ? pokemonName(member) : '',
                        move: this.pending(),
                        cost: this.materialsLabel(this.pending()),
                    });
                }
                return this.t('story.relearner.hint.confirm', {
                    name: member ? pokemonName(member) : '',
                    move: this.pending(),
                    cost: this.cost(),
                });
            }
            case 'forget':
                return this.t('story.relearner.hint.forget', { move: this.pending() });
        }
    }

    /** The egg stock's hint: whose egg moves these are and, for a hatched Pokémon, its lower price. */
    private eggHint(): string {
        const member = this.member();
        const hint = this.t('story.relearner.hint.egg', { base: eggMoveBaseSpecies(member?.species ?? '') });
        if (!member || !this.hatched()) return hint;
        const price = { name: pokemonName(member), cost: this.eggMoveCost(), full: BALANCE.eggMoveCost };
        return `${hint} ${this.t('story.relearner.hint.egg-hatched', price)}`;
    }

    /**
     * The TM stock's hint. While any move on it the member does not know is
     * beyond the materials held, it goes on to say what is missing and where
     * each piece is made (`tmShortfall`, read off the recipes).
     */
    private tmHint(): string {
        const hint = this.t('story.relearner.hint.tm');
        const known = new Set(this.member()?.moves ?? []);
        const held = this.materials();
        const unpaid = this.stock()
            .filter(move => !known.has(move))
            .map(move => tmTutorCost(move))
            .filter(cost => !canPayTutor(cost, held));
        const short = tmShortfall(unpaid, held);
        if (short.length === 0) return hint;
        const list = short.map(source => this.sourceLabel(source)).join(this.materialsSeparator());
        return `${hint} ${this.t('story.relearner.sources.line', { list })}`;
    }

    /**
     * One missing material and where it is made:
     * "Iron Ingot (Anvil with Tongs, from 3 × Iron Ore; recipe from a scroll)".
     */
    private sourceLabel(source: TmMaterialSource): string {
        const params = {
            station: this.t(`story.crafting.station.${source.station}`),
            tools: source.tools.map(id => this.itemName(id)).join(this.materialsSeparator()),
            inputs: this.ingredientsLabel(source.inputs),
        };
        const made = this.t(source.tools.length ? 'story.relearner.sources.where-tools' : 'story.relearner.sources.where', params);
        const where = source.learn === 'scroll' ? this.t('story.relearner.sources.scroll', { where: made }) : made;
        return this.t('story.relearner.sources.part', { item: this.itemName(source.itemId), where });
    }

    /** What a Poké page charges (the TM page's price is per move: `tmTutorCost`). */
    private cost(): number {
        return this.page() === 'egg' ? this.eggMoveCost() : BALANCE.relearnCost;
    }

    private eggMoveCost(): number {
        return this.hatched() ? BALANCE.eggMoveHatchedCost : BALANCE.eggMoveCost;
    }

    // ─── moving between them ───

    protected onSelected(event: LibGameMenuSelectEvent<string>): void {
        const value = event.option.value ?? '';
        if (event.option.disabled || !value) return;
        switch (this.step()) {
            case 'member':
                this.memberId.set(value);
                this.notice.set('');
                this.showStep('page');
                return;
            case 'page':
                this.page.set(value as Page);
                this.notice.set('');
                this.stockLoad = this.loadStock();
                return;
            case 'move':
                // A pick only reads the move (the class doc): the price is
                // asked on the confirm page, under the move's details.
                this.pending.set(value);
                this.notice.set('');
                this.showStep('confirm');
                return;
            case 'confirm':
                if (value === OTHER) {
                    this.backToStock();
                    return;
                }
                // Keep-4 (doc 03 §5): a full moveset gives something up
                // before it takes anything, and backing out here is free.
                if ((this.member()?.moves.length ?? 0) >= 4) {
                    this.showStep('forget');
                    return;
                }
                this.purchase = this.pay(this.pending(), null);
                return;
            case 'forget':
                this.purchase = this.pay(this.pending(), value);
                return;
        }
    }

    /**
     * The stock read in flight. The dex loads learnsets lazily, so the FIRST
     * page open in a process is a real I/O wait, not a microtask — a spec
     * that drains the microtask queue and then reads the stock finds it
     * empty on a cold dex and full on a warm one. Awaiting this is what a
     * caller does instead of guessing.
     */
    protected stockLoad: Promise<void> = Promise.resolve();

    private async loadStock(): Promise<void> {
        const entry = this.member();
        if (!entry) return;
        this.stock.set([]);
        this.showStep('move');
        const page = this.page();
        const moves =
            page === 'tm'
                ? await tmTutorMoves(entry.species)
                : page === 'egg'
                  ? eggMovesFor(entry.species)
                  : await relearnableMoves(entry.species, entry.level);
        this.stock.set(moves);
    }

    protected goBack(): void {
        this.notice.set('');
        switch (this.step()) {
            case 'member':
                this.dialogRef.close();
                return;
            case 'page':
                this.showStep('member');
                return;
            case 'move':
                this.showStep('page');
                return;
            case 'confirm':
                this.backToStock();
                return;
            case 'forget':
                this.showStep('confirm');
                return;
        }
    }

    /** The menu's Escape, unless that Escape was the wiki's, closing over this dialog. */
    protected onMenuBack(): void {
        if (!this.dialogs.escapeWasForAnother(this.dialogRef)) this.goBack();
    }

    /** Left/Right leave the list for the dialog's walk; Up/Down stay the list's. */
    protected onListKey(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!(event.target instanceof Element) || !event.target.closest('.list')) return;
        event.preventDefault();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    /** A new page's menu opens on its first row. */
    private showStep(step: Step): void {
        this.activeIndex.set(0);
        this.step.set(step);
    }

    /** Back to the stock, the cursor on the move that was being looked at. */
    private backToStock(): void {
        const index = this.stock().indexOf(this.pending());
        this.activeIndex.set(Math.max(0, index));
        this.step.set('move');
    }

    // ─── the purchase ───

    /** The purchase in flight, for a spec to await (`stockLoad`'s reason). */
    protected purchase: Promise<void> = Promise.resolve();

    /** The page decides the currency: Poké, or the TM page's materials. */
    private pay(learn: string, forget: string | null): Promise<void> {
        return this.page() === 'tm' ? this.teachTm(learn, forget) : this.buy(learn, forget);
    }

    /**
     * The TM page's purchase: the materials and the roster in ONE
     * `SaveService.spendItems`, the roster write as its `record`, the town
     * TM's own order (`TownItemUseService.teach`). The copies are checked
     * against a fresh read, then the member is re-read and refused when its
     * moves are not the ones this page showed, and only then do the
     * materials leave. A refusal writes nothing and charges nothing.
     *
     * PP follows the TM rule (`ppAfterTm`): a replaced slot takes the new
     * move's full PP.
     */
    private async teachTm(learn: string, forget: string | null): Promise<void> {
        const entry = this.member();
        if (!entry || !learn) return;
        const [bag, storage] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
        const plan = ingredientSpendPlan(tmTutorCost(learn), bag, storage);
        let stale = false;
        const spent =
            plan !== null &&
            (await this.save.spendItems(plan, {
                record: async () => {
                    const fresh = (await this.save.getRoster()).find(row => row.id === entry.id);
                    if (!fresh || !sameMoves(fresh.moves, entry.moves)) {
                        stale = true;
                        return false;
                    }
                    const moves = [...fresh.moves];
                    const forgotIndex = forget ? moves.indexOf(forget) : -1;
                    if (forget && forgotIndex === -1) {
                        stale = true;
                        return false;
                    }
                    if (forgotIndex >= 0) moves[forgotIndex] = learn;
                    else moves.push(learn);
                    const pp = ppAfterTm(fresh.pp, forgotIndex, getPMDMove(learn).pp);
                    await this.save.updateRosterEntry(fresh.id, {
                        moves,
                        moveLinks: normalizeMoveLinks(moves, fresh.moveLinks),
                        ...(pp ? { pp } : {}),
                    });
                    return true;
                },
            }));
        await this.reload();
        if (!spent) {
            this.notice.set(this.t(stale ? 'story.relearner.refused.stale' : 'story.relearner.refused.materials'));
            this.backToStock();
            return;
        }
        this.sync.markDirty();
        this.notice.set(
            this.t(forget ? 'story.relearner.done.tm-swap' : 'story.relearner.done.tm-learn', {
                name: pokemonName(entry),
                move: learn,
                forgot: forget ?? '',
            }),
        );
        this.backToStock();
    }

    /**
     * Take the money, then write the roster. In that order on purpose:
     * `spendMoney` checks affordability and debits in ONE profile mutation,
     * so it is the only thing standing between two fast confirms and a free
     * move. A false from it means the purse moved under us (a second dialog,
     * a sync) — nothing is written and the counter says so.
     *
     * `forget` null appends into a free slot; a name replaces that slot IN
     * PLACE, which is what keeps the Pokémon's move LINKS (doc 30 §1.6)
     * pointing at the gaps the player arranged — only an append adds a gap,
     * and `normalizeMoveLinks` is what trims the flags to the new moveset.
     */
    private async buy(learn: string, forget: string | null): Promise<void> {
        const entry = this.member();
        if (!entry || !learn) return;
        const cost = this.cost();
        if (!(await this.save.spendMoney(cost))) {
            this.notice.set(this.t('story.relearner.refused.poor'));
            await this.reload();
            // Back to the stock, where the price it cannot pay is greyed.
            this.backToStock();
            return;
        }

        const moves = [...entry.moves];
        if (forget) {
            const index = moves.indexOf(forget);
            if (index === -1) {
                // The moveset changed under the page — refund rather than
                // guess which slot the player meant.
                await this.save.earnMoney(cost);
                this.notice.set(this.t('story.relearner.refused.stale'));
                await this.reload();
                this.backToStock();
                return;
            }
            moves[index] = learn;
        } else {
            moves.push(learn);
        }

        await this.save.updateRosterEntry(entry.id, {
            moves,
            moveLinks: normalizeMoveLinks(moves, entry.moveLinks),
        });
        await this.reload();
        this.notice.set(
            this.t(forget ? 'story.relearner.done.swap' : 'story.relearner.done.learn', {
                name: pokemonName(entry),
                move: learn,
                forgot: forget ?? '',
            }),
        );
        this.backToStock();
    }
}

function sameMoves(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}
