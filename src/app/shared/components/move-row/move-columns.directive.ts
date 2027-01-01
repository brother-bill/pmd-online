import { computed, Directive, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { widestEntry } from '../../lib/columns/widest-entry';
import { moveBoxValues } from '../move-box/move-box-values';
import { MOVE_RANK_MAX, type MoveRankProgress } from '../../lib/pokemon-data';
import { MOVE_ROW_POWER_DASH, moveRowFacts, moveRowPower, type MoveRowPp } from './move-row-label';

/** One move of a list, as its row draws it. */
export interface MoveColumnsEntry {
    readonly name: string;
    /** The type the row shows, where its user's forme may change it; left out, the move's own. */
    readonly type?: string;
    /** The row's PP; left out where the row shows the move's own max, null where it shows none. */
    readonly pp?: MoveRowPp | null;
    /** The row's state word, translated. */
    readonly state?: string;
    /** A word the host puts in the row's marks ("Hits allies", a price), translated. */
    readonly mark?: string;
    readonly rank?: MoveRankProgress | null;
}

/**
 * The columns of a list of moves (owner, 2026-12-29: down the whole list every
 * type, category, power and PP starts at the same place, however long the
 * move's name). It goes on the element around the list, with ALL of the
 * list's moves, the ones on other pages too, and hands each column's
 * `widestEntry` down as a custom property. Every `app-move-row` and every
 * comparing `app-move-box` inside reads them, so the rows are cut from one
 * grid and wrap at the same place on a narrow screen.
 *
 * Null entries (a list's plain rows) are skipped.
 */
@Directive({
    selector: '[appMoveColumns]',
    exportAs: 'appMoveColumns',
    standalone: true,
    host: {
        '[style.--move-col-name]': 'columns().name',
        '[style.--move-col-type]': 'columns().type',
        '[style.--move-col-category]': 'columns().category',
        '[style.--move-col-power]': 'columns().power',
        '[style.--move-col-power-word]': 'columns().powerWord',
        '[style.--move-col-accuracy]': 'columns().accuracy',
        '[style.--move-col-range]': 'columns().range',
        '[style.--move-col-pp]': 'columns().pp',
        '[style.--move-col-state]': 'columns().state',
        '[style.--move-col-mark]': 'columns().mark',
        '[style.--move-col-rank]': 'columns().rank',
        '[style.--move-col-rank-max]': 'columns().rankMax',
    },
})
export class MoveColumnsDirective {
    readonly moves = input.required<readonly (MoveColumnsEntry | null)[]>({ alias: 'appMoveColumns' });

    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);

    /** Whether any move of the list ranks, so the ones that do not keep the meter's room. */
    readonly ranked = computed(() => this.moves().some(move => !!move?.rank));

    protected readonly columns = computed(() => {
        this.language();
        const t = (key: string, params?: Record<string, unknown>) => String(this.trans.instant(key, params));
        const moves = this.moves().filter(move => move !== null);
        const facts = moves.map(move => moveRowFacts(move.name));
        const values = moves.map(move => moveBoxValues(move.name, move.pp ?? null, t));
        const ranks = moves.flatMap(move => move.rank ?? []);
        return {
            name: widestEntry(moves.map(move => move.name)),
            type: widestEntry(facts.map((fact, i) => moves[i].type ?? fact.type)),
            category: widestEntry(values.map(value => value.category)),
            power: widestEntry(facts.map(fact => String(moveRowPower(fact.category, fact.power) ?? MOVE_ROW_POWER_DASH))),
            powerWord: widestEntry(values.map(value => value.power)),
            accuracy: widestEntry(values.map(value => value.accuracy)),
            range: widestEntry(values.map(value => value.range)),
            pp: widestEntry(values.map((value, i) => (moves[i].pp === null ? '' : value.pp))),
            state: widestEntry(moves.map(move => move.state ?? '')),
            mark: widestEntry(moves.map(move => move.mark ?? '')),
            rank: widestEntry(ranks.map(rank => t('story.moveRank.chip', { rank: rank.rank }))),
            rankMax: widestEntry(ranks.map(rank => (rank.rank === MOVE_RANK_MAX ? t('story.moveRank.max') : ''))),
        };
    });
}
