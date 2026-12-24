import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { ColosseumMatchup, ColosseumSide, KitPiece } from '../lib/colosseum-types';
import { affixLines, affixReach, colosseumT, kitLineParams, type KitLine } from './colosseum-hud.model';

/**
 * One kit piece, in plain words (owner 2026-10-26: "+.15% per ally past
 * three? .15% of what?"): its rarity, then per affix WHAT it adds (the stat
 * and the amount) and WHEN and ON WHOM (the detail line), and, when the
 * bout is known, how many of the backed side's fighters it reaches.
 *
 * Presentation only: it is the content of a lib button (`libGameBtn variant="card"`)
 * in the Spoils and the stall, and of a plain row in the kit panel, so it
 * owns no focus, hover or selected state.
 */
@Component({
    selector: 'app-colosseum-piece',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <span class="rarity" [class]="'rarity ' + piece().rarity">{{ rarityLabel() }}</span>
        @if (named(); as n) {
            <span class="affix" data-testid="colosseum-piece-named">
                <span class="what">{{ n.name }}</span>
                <span class="when">{{ n.text }}</span>
                @if (rows()[0]?.reach; as reach) {
                    <span class="reach" [class.none]="!rows()[0]!.applies">{{ reach }}</span>
                }
            </span>
        } @else {
            @for (row of rows(); track $index) {
                <span class="affix">
                    <span class="what">{{ row.what }}</span>
                    <span class="when">{{ row.when }}</span>
                    @if (row.reach) {
                        <span class="reach" [class.none]="!row.applies">{{ row.reach }}</span>
                    }
                </span>
            }
        }
        <ng-content />
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 8px;
                min-width: 0;
                text-align: left;
            }
            .rarity {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                letter-spacing: 0.02em;
                color: #d8d8d8;
            }
            .rarity.uncommon {
                color: #7fe09a;
            }
            .rarity.rare {
                color: var(--pmd-gold, #f8d030);
            }
            .rarity.legendary {
                color: #ff9de2;
            }
            .affix {
                display: flex;
                flex-direction: column;
                gap: 3px;
            }
            .what {
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.15;
                color: #fff;
            }
            .when {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: #c9d4e8;
            }
            .reach {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-info, #9fd3ff);
            }
            .reach.none {
                color: var(--pmd-warn, #ffb347);
            }
        `,
    ],
})
export class ColosseumPieceComponent {
    readonly piece = input.required<KitPiece>();
    /** The bout it would fight in, and the side, for the "reaches" line. */
    readonly matchup = input<ColosseumMatchup | null>(null);
    readonly side = input<ColosseumSide | null>(null);

    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);

    protected rarityLabel(): string {
        return this.t(`story.colosseum.rarity.${this.piece().rarity}`);
    }

    /**
     * A templated piece (2026-10-27 kit) names itself: its item name and
     * one plain sentence, both i18n keys with their params on the piece.
     * A piece saved before then has neither and reads as its affix lines.
     */
    protected readonly named = computed(() => {
        const piece = this.piece();
        if (!piece.name || !piece.text) return null;
        const params = piece.params ?? {};
        return { name: this.t(piece.name, params), text: this.t(piece.text, params) };
    });

    protected readonly rows = computed(() => {
        const piece = this.piece();
        const matchup = this.matchup();
        const side = this.side();
        const lines = affixLines(piece.affixes);
        return lines.map(line => {
                const affix = piece.affixes.find(a => a.kind === line.key && (a.type ?? '') === (line.type ?? ''))!;
                const row: { what: string; when: string; reach?: string; applies: boolean } = {
                    what: this.what(line),
                    when: this.t(`story.colosseum.affixDetail.${line.key}`, kitLineParams(line)),
                    applies: true,
                };
                if (matchup && side) {
                    const reach = affixReach(affix, matchup, side);
                    row.applies = reach.applies;
                    row.reach = reach.applies
                        ? this.t('story.colosseum.kit.applies', {
                              side: this.t(`story.colosseum.side.${side}`),
                              n: reach.count,
                              total: matchup[side].length,
                              groups: reach.groups.map(g => (g.count > 1 ? `${g.species} ×${g.count}` : g.species)).join(', '),
                          })
                        : this.t('story.colosseum.kit.noEffect', { side: this.t(`story.colosseum.side.${side}`) });
                }
                return row;
        });
    });

    private what(line: KitLine): string {
        return this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line));
    }
}
