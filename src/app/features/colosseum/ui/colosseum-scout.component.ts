import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { HudIconComponent } from '../../../shared/components/hud-icon/hud-icon.component';
import { MovePreviewDirective } from '../../../shared/components/move-details/move-preview.directive';
import { SpeciesArtCache } from '../../../shared/components/species-art-note/species-art-cache';
import { TypeChipComponent } from '../../../shared/components/type-chip/type-chip.component';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { ColosseumMatchup, ColosseumSide } from '../lib/colosseum-types';
import { colosseumT, scoutSide, type ScoutRow } from './colosseum-hud.model';

interface ScoutTeam {
    side: ColosseumSide;
    title: string;
    /** "6 fighters". */
    size: string;
    rows: ScoutRow[];
}

/**
 * Both teams before a bout (doc 64 polish, finding 11): your army on the
 * left, as on the sand, and the opponent on the right, so the two are read
 * against each other. One row a Pokémon: its face in its own coat, name,
 * level and types, and how many there are when there are two or more. Six
 * against six fits the panel at 1920×1080 without scrolling.
 *
 * A row is a `libGameBtn` (`aria-expanded`): pressing it opens its moves
 * under it, and closes whichever row was open on either team. Each move is a
 * `libGameBtn` with `appMovePreview`, so pointing, focus or a tap shows what
 * it does. That card stands beside BOTH teams (`data-move-list` is round the
 * two), over the arena, so the opponent's moves never cover your army.
 *
 * In a sheet under a portrait phone's canvas (`sheet`) the teams stack, your
 * army first, and the card stands off the one list of moves instead: there is
 * no room beside the teams.
 */
@Component({
    selector: 'app-colosseum-scout',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, MovePreviewDirective, TypeChipComponent],
    template: `
        <p class="hint">{{ t('story.colosseum.scout.hint') }}</p>
        <div class="teams" data-testid="colosseum-scout" [class.stacked]="sheet()" [attr.data-move-list]="sheet() ? null : ''">
            @for (team of teams(); track team.side) {
                <section class="team" [attr.data-testid]="'colosseum-scout-' + team.side" [attr.aria-labelledby]="'colosseum-scout-title-' + team.side">
                    <h3 class="team-head" [id]="'colosseum-scout-title-' + team.side">
                        <span [class]="'badge ' + team.side">{{ team.title }}</span>
                        <span class="size">{{ team.size }}</span>
                    </h3>
                    <ul class="rows">
                        @for (row of team.rows; track row.key; let i = $index) {
                            @let id = team.side + '-' + i;
                            <li [attr.data-species]="row.species">
                                <button type="button"
                                    libGameBtn variant="card"
                                    class="row"
                                    [attr.aria-expanded]="open() === id"
                                    [attr.aria-controls]="open() === id ? 'colosseum-scout-moves' : null"
                                    [attr.data-testid]="'colosseum-scout-' + id"
                                    (click)="toggle(id)">
                                    <span class="portrait" aria-hidden="true">
                                        @if (art.url(row.portrait); as url) {
                                            <img [src]="url" alt="" width="48" height="48" />
                                        } @else {
                                            <span class="placeholder">?</span>
                                        }
                                    </span>
                                    <span class="who">
                                        <span class="line">
                                            <span class="species" lang="en">{{ row.species }}</span>
                                            @if (row.count > 1) {
                                                <span data-testid="colosseum-scout-count">{{ t('story.colosseum.picker.count', { count: row.count }) }}</span>
                                            }
                                            <span class="level" data-testid="colosseum-scout-level">{{ t('story.colosseum.picker.level', { level: row.levels }) }}</span>
                                        </span>
                                        <span class="line tags">
                                            @if (row.types.length > 0) {
                                                <span class="types"
                                                    role="img"
                                                    [attr.aria-label]="t('story.colosseum.scout.types', { types: row.types.join(' / ') })"
                                                    [attr.data-testid]="'colosseum-types-' + team.side">
                                                    @for (type of row.types; track type) {
                                                        <app-type-chip [type]="type" />
                                                    }
                                                </span>
                                            }
                                            @if (row.shiny) {
                                                <span>{{ t('story.colosseum.picker.shiny') }}</span>
                                            }
                                            @if (row.mega) {
                                                <span lang="en">{{ row.mega }}</span>
                                            }
                                        </span>
                                    </span>
                                    <app-hud-icon class="fold" [name]="open() === id ? 'chevron-up' : 'chevron-down'" />
                                </button>
                                @if (open() === id) {
                                    <ul class="moves"
                                        id="colosseum-scout-moves"
                                        [attr.data-move-list]="sheet() ? '' : null"
                                        [attr.aria-label]="t('story.colosseum.picker.moves', { species: row.species })">
                                        @for (move of row.moves; track move) {
                                            <li>
                                                <button type="button"
                                                    libGameBtn variant="secondary"
                                                    class="move"
                                                    lang="en"
                                                    [attr.data-move]="move"
                                                    [appMovePreview]="move"
                                                    [movePreviewUser]="row">
                                                    {{ move }}
                                                </button>
                                            </li>
                                        }
                                    </ul>
                                }
                            </li>
                        }
                    </ul>
                </section>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                color: #c9d4e8;
            }
            .teams {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                align-items: start;
                gap: 12px;
            }
            .teams.stacked {
                grid-template-columns: minmax(0, 1fr);
            }
            .team,
            .rows {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            .rows,
            .moves {
                list-style: none;
                margin: 0;
                padding: 0;
            }
            .team-head {
                margin: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 10px;
                font-weight: normal;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1;
            }
            .badge {
                padding: 3px 10px;
                border-radius: 4px;
                color: #fff;
            }
            .badge.red {
                background: #b8322a;
            }
            .badge.blue {
                background: #2d5fc4;
            }
            .size {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: #c9d4e8;
            }
            .row {
                box-sizing: border-box;
                width: 100%;
                display: grid;
                grid-template-columns: 48px minmax(0, 1fr) auto;
                align-items: center;
                column-gap: 8px;
                /* Six of these and the rest of the panel fit 1080px. */
                padding: 4px 6px;
                text-align: start;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .portrait {
                width: 48px;
                height: 48px;
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
                border-radius: 4px;
                overflow: hidden;
            }
            .portrait img {
                width: 48px;
                height: 48px;
                image-rendering: pixelated;
            }
            .placeholder {
                opacity: 0.7;
            }
            .who {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
                line-height: 0.8;
            }
            /* Wrapped, never cut off: a long name puts its level under it. */
            .line,
            .types {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 6px;
            }
            .species {
                min-width: 0;
                overflow-wrap: anywhere;
            }
            .level {
                margin-left: auto;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
            }
            .tags {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }
            .fold {
                --hud-icon-size: 14px;
                opacity: 0.8;
            }
            .moves {
                margin-top: 4px;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }
            .move {
                padding: 3px 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
        `,
    ],
})
export class ColosseumScoutComponent {
    /** The next bout as it will be fought: your army is Red. */
    readonly matchup = input.required<ColosseumMatchup>();
    /** Drawn in a sheet under a portrait phone's canvas (`colosseum-sheet.scss`): the teams stack. */
    readonly sheet = input(false);

    protected readonly t = colosseumT(inject(TranslationService));
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);

    protected readonly teams = computed<ScoutTeam[]>(() => {
        const { red, blue } = this.matchup();
        return [
            { side: 'red', title: this.t('story.colosseum.scout.army'), size: this.fighters(red.length), rows: scoutSide(red) },
            { side: 'blue', title: this.t('story.colosseum.scout.opponent'), size: this.fighters(blue.length), rows: scoutSide(blue) },
        ];
    });

    /** The one row whose moves show ("blue-3"); none on a new bout. */
    protected readonly open = linkedSignal<string, string | null>({ source: () => this.matchup().id, computation: () => null });

    constructor() {
        effect(() => void this.art.load(this.teams().flatMap(team => team.rows.map(row => row.portrait))));
    }

    protected toggle(id: string): void {
        const opened = this.open() !== id;
        this.open.set(opened ? id : null);
        if (!opened) return;
        // The moves open under the row, past the fold of a phone's sheet for the last ones.
        afterNextRender(
            { read: () => this.host.querySelector('.moves')?.scrollIntoView?.({ block: 'nearest' }) },
            { injector: this.injector },
        );
    }

    private fighters(n: number): string {
        return n === 1 ? this.t('story.colosseum.scout.fighterOne') : this.t('story.colosseum.scout.fighters', { n });
    }
}
