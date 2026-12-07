import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameMenuComponent, type LibGameMenuOption, type LibGameMenuSelectEvent } from '@singularity/ngx-ui';

import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import {
    eggMoveBaseSpecies,
    eggMovesFor,
    normalizeMoveLinks,
    rankForRp,
    relearnableMoves,
} from '../../../../dungeon/lib/progression';
import { MoveDetailsComponent } from '../../../../../shared/components/move-details/move-details.component';

/** Which stock the counter is showing — the two prices are its two pages. */
type Page = 'relearn' | 'egg';

/** Where the cursor is. One flat union; the hint line reads it. */
type Step = 'member' | 'page' | 'move' | 'confirm' | 'forget';

/** The confirm page's two rows. */
const TEACH = 'teach';
const OTHER = 'other';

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
 * *Egg moves* are not in Explorers of Sky at all. They are read off the
 * mainline egg learnset of the line's BASE form, they cost more
 * (`BALANCE.eggMoveCost`), and they are gated on rank
 * (`BALANCE.eggMoveRankTier`, doc 04's ladder — Silver by default), because
 * a move a line cannot reach at any level is a real power spike and the rank
 * ladder is where this game puts those.
 *
 * Either page can be turned off (`moveRelearnerEnabled`, `eggMovesEnabled`).
 * With both off the station does not stand at all — the scene checks the
 * same flags before drawing the keeper — so this component never has to
 * render an empty counter.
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
 */
@Component({
    selector: 'app-move-relearner-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, LibGameMenuComponent, MoveDetailsComponent],
    host: { '(keydown)': 'onListKey($event)' },
    template: `
        <app-pmd-dialog-frame [label]="t('story.relearner.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.relearner.title') }}</h2>
            <p class="hint">{{ hint() }}</p>

            <div class="counter" [class.with-details]="shownMove() !== null">
                <!-- The list owns Up/Down (the dialog's walk stands down and
                     forwards the d-pad to it as arrow keys); Left/Right hand
                     focus back to the walk, so the pad reaches Back. -->
                <div class="list" data-pmd-arrow-owner>
                    <lib-game-menu
                        [options]="options()"
                        [ariaLabel]="hint()"
                        [gamepadEnabled]="false"
                        [crossAxisNav]="false"
                        [(activeIndex)]="activeIndex"
                        (selected)="onSelected($event)"
                        (back)="goBack()" />
                </div>

                @if (shownMove() !== null) {
                <div class="details" aria-live="polite" aria-atomic="true">
                    <app-move-details [id]="detailsId" [move]="shownMove()" />
                </div>
                }
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <!-- Leaving is the frame's X; Back walks the deeper pages up. -->
            <div pmdDialogFooter class="foot">
                <span class="purse">{{ t('story.relearner.purse', { money: money() }) }}</span>
                @if (step() !== 'member') {
                <button type="button" libGameBtn variant="secondary" class="action" (click)="goBack()">
                    {{ t('story.relearner.back') }}
                </button>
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

            /* The list and the move's details side by side, the details held
               in view while a long stock scrolls; they stack when the pane is
               too narrow for both. */
            .counter.with-details {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-start;
                gap: 12px;
            }

            .counter.with-details .list {
                flex: 1 1 260px;
                min-width: 0;
            }

            .details {
                flex: 1 1 280px;
                min-width: 0;
                position: sticky;
                top: 0;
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
                opacity: 0.8;
            }
        `,
    ],
})
export class MoveRelearnerDialogComponent {
    protected readonly dialogRef = inject(DialogRef);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);

    protected readonly step = signal<Step>('member');
    protected readonly notice = signal('');
    protected readonly money = signal(0);
    /** Rank tier now — the egg page's gate (doc 04). */
    private readonly rankTier = signal(1);

    private readonly party = signal<PmdRosterEntry[]>([]);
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

    constructor() {
        void this.reload();
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Profile + roster, re-read after every purchase so the purse is live. */
    private async reload(): Promise<void> {
        const [profile, roster] = await Promise.all([
            this.save.getProfile(),
            this.save.getRoster(),
        ]);
        this.money.set(profile.money);
        this.rankTier.set(rankForRp(profile.rankPoints).tier);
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
                        label: this.t('story.relearner.confirm.teach', { cost: this.cost() }),
                        value: TEACH,
                    },
                    { label: this.t('story.relearner.confirm.other'), value: OTHER },
                ];
            case 'forget':
                return (this.member()?.moves ?? []).map(move => ({
                    label: move,
                    value: move,
                }));
        }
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
                    : this.t('story.relearner.page.egg-row', { cost: BALANCE.eggMoveCost }),
                value: 'egg',
                disabled: locked,
            });
        }
        return rows;
    }

    /**
     * The stock, priced. A move already in the moveset is listed and
     * disabled ("already knows it") rather than dropped, so the list a
     * player reads is the same list every time they open it.
     */
    private moveOptions(): LibGameMenuOption<string>[] {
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
            };
        });
        return rows.length
            ? rows
            : [{ label: this.t('story.relearner.move.none'), value: '', disabled: true }];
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
                return this.page() === 'egg'
                    ? this.t('story.relearner.hint.egg', {
                          base: eggMoveBaseSpecies(this.member()?.species ?? ''),
                      })
                    : this.t('story.relearner.hint.relearn');
            case 'confirm': {
                const member = this.member();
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

    /** What this page charges. */
    private cost(): number {
        return this.page() === 'egg' ? BALANCE.eggMoveCost : BALANCE.relearnCost;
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
                void this.buy(this.pending(), null);
                return;
            case 'forget':
                void this.buy(this.pending(), value);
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
        const moves =
            this.page() === 'egg'
                ? await eggMovesFor(entry.species)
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
