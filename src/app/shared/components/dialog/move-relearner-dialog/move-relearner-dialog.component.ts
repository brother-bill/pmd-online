import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';

import { BALANCE } from '../../../config/balance.config';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import {
    eggMoveBaseSpecies,
    eggMovesFor,
    normalizeMoveLinks,
    rankForRp,
    relearnableMoves,
} from '../../../lib/dungeon/progression';
import { describeMove } from '../../../lib/pokemon-data';

/** Which stock the counter is showing — the two prices are its two pages. */
type Page = 'relearn' | 'egg';

/** Where the cursor is. One flat union; the hint line reads it. */
type Step = 'member' | 'page' | 'move' | 'forget';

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
 * + Home/End + typeahead from `@angular/aria`, the d-pad and A/B from
 * `LibGamepadService`, and Enter/Space through the focused row's own click.
 * A move the player cannot take (already known, or beyond the purse) is
 * `disabled` on the option rather than missing from it, and the reason rides
 * the row's own label — a price you cannot pay is information, and a row
 * that vanished teaches nothing.
 *
 * The keep-4 flow is the game's existing one, asked here instead of in a
 * dungeon: a full moveset means picking what to forget, and backing out of
 * that page charges nothing.
 */
@Component({
    selector: 'app-move-relearner-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameMenuComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.relearner.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.relearner.title') }}</h2>
            <p class="hint">{{ hint() }}</p>

            <lib-game-menu
                [options]="options()"
                [ariaLabel]="hint()"
                (selected)="onSelected($event)"
                (back)="goBack()" />

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <div pmdDialogFooter class="foot">
                <span class="purse">{{ t('story.relearner.purse', { money: money() }) }}</span>
                <button type="button" class="pmd-button action" (click)="goBack()">
                    {{
                        step() === 'member'
                            ? t('story.relearner.leave')
                            : t('story.relearner.back')
                    }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* Its own line box: the Japanese title is CJK, which the game
               font does not carry, so the fallback face sizes the line and
               the global h2.title 0.625 would halve it. Specificity (0,2,2)
               beats the global rule outright (ui-scale.config.spec.ts). */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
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
                font-size: calc(11px * var(--ui-font-scale, 1));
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
    /** The move being bought, held while the keep-4 page asks what to forget. */
    private readonly pending = signal('');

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
                          label: `${entry.species}  Lv ${entry.level}`,
                          value: entry.id,
                      }))
                    : [{ label: this.t('story.relearner.no-party'), value: '', disabled: true }];
            case 'page':
                return this.pageOptions();
            case 'move':
                return this.moveOptions();
            case 'forget':
                return (this.member()?.moves ?? []).map(move => ({
                    label: move,
                    description: describeMove(move),
                    value: move,
                }));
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
                description: describeMove(move),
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
            case 'page':
                return this.t('story.relearner.hint.page', {
                    name: this.member()?.species ?? '',
                });
            case 'move':
                return this.page() === 'egg'
                    ? this.t('story.relearner.hint.egg', {
                          base: eggMoveBaseSpecies(this.member()?.species ?? ''),
                      })
                    : this.t('story.relearner.hint.relearn');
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
                this.step.set('page');
                return;
            case 'page':
                this.page.set(value as Page);
                this.notice.set('');
                this.stockLoad = this.loadStock();
                return;
            case 'move':
                this.pending.set(value);
                // Keep-4 (doc 03 §5): a full moveset gives something up
                // before it takes anything, and backing out here is free.
                if ((this.member()?.moves.length ?? 0) >= 4) {
                    this.step.set('forget');
                    return;
                }
                void this.buy(value, null);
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
        this.step.set('move');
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
                this.step.set('member');
                return;
            case 'move':
                this.step.set('page');
                return;
            case 'forget':
                this.step.set('move');
                return;
        }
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
                this.step.set('move');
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
                name: entry.species,
                move: learn,
                forgot: forget ?? '',
            }),
        );
        this.step.set('move');
    }
}
