import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import type { LevelSyncRow } from '../../../lib/dungeon/dojo/level-sync';

/** One party member, plus the display name the caller resolved for it. */
export interface LevelSyncBriefRow extends LevelSyncRow {
    name: string;
}

export interface LevelSyncData {
    /** The ceiling the copies fight under; null on the open mat. */
    levelCap: number | null;
    /** What the bout is called, so the brief names the fight it is for. */
    boutName: string;
    rows: readonly LevelSyncBriefRow[];
}

/**
 * The level-sync brief (doc 25 §5.1) — what the mat is about to do to your
 * team, BEFORE it does it.
 *
 * A bout fights copies. Level sync caps the LEVEL those copies fight at and
 * touches nothing else: the moves you taught them come with them. That rule
 * was invisible in both directions — a player could not find out that the
 * cap existed, and (until the owner's call on 2026-09-12) could not find out
 * that it had swapped their moveset either, short of opening the move menu
 * mid-bout. This dialog states the level being applied, marks which copies
 * are capped, and lists the moves each one actually fights with.
 *
 * `levelCap: null` is the OPEN MAT: no sync at all, your bag on your hip,
 * and nothing earned. The brief says that too, because "nothing is earned"
 * is exactly the kind of term a player should agree to up front.
 *
 * Closes with `true` to step onto the mat, `false` to walk away. It opens on
 * EVERY bout, not only when something changes: a player who only ever sees
 * it when their team is about to be capped has still learned the rule too
 * late to plan around it.
 *
 * WCAG 2.2 AA: an `alertdialog` question, every row readable as text (the
 * capped state is never carried by colour alone — it is a sentence), move
 * lists in a `<ul>` so a screen reader can walk them, and both actions are
 * ordinary `.pmd-button`s, so keyboard, gamepad and touch all reach them.
 */
@Component({
    selector: 'app-level-sync-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <p class="bout" pmdDialogHeader>
                {{ t('story.dojo.sync.bout', { name: data.boutName }) }}
            </p>

            <app-pmd-scroll-shell>
            <div class="brief" appPmdDialogScroll>
                @if (cap(); as levelCap) {
                <p class="lede">{{ t('story.dojo.sync.lede', { cap: levelCap }) }}</p>
                <p class="lede">{{ t('story.dojo.sync.moves-note') }}</p>
                } @else {
                <p class="lede">{{ t('story.dojo.sync.open-lede') }}</p>
                <p class="lede">{{ t('story.dojo.sync.open-cost') }}</p>
                }

                <ul class="rows">
                    @for (row of data.rows; track row.rosterId) {
                    <li class="row">
                        <span class="row-title">
                            {{ row.name }}
                            <small class="level" [class.capped]="row.levelSynced">
                                {{
                                    row.levelSynced
                                        ? t('story.dojo.sync.row-level-capped', {
                                              own: row.ownLevel,
                                              fight: row.fightLevel
                                          })
                                        : t('story.dojo.sync.row-level-kept', {
                                              own: row.ownLevel
                                          })
                                }}
                            </small>
                        </span>
                        <span class="row-detail">
                            {{ t('story.dojo.sync.row-moves-own', { moves: list(row.moves) }) }}
                        </span>
                    </li>
                    }
                </ul>

                @if (cap() !== null && !anyCapped()) {
                <p class="lede">{{ t('story.dojo.sync.none') }}</p>
                }
                <p class="lede">{{ t('story.dojo.sync.no-writes') }}</p>
            </div>
            </app-pmd-scroll-shell>

            <div class="actions" pmdDialogFooter>
                <button type="button" class="pmd-button" (click)="dialogRef.close(true)">
                    {{ t('story.dojo.sync.confirm') }}
                </button>
                <button type="button" class="pmd-button" (click)="dialogRef.close(false)">
                    {{ t('story.dojo.sync.cancel') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            /* This heading is i18n-bound and its es/ja strings carry glyphs
               the 80-codepoint game font does not (ó, katakana), so a
               fallback face sizes the line — overriding the global
               h2.title box (styles.scss, 0.625 = the game font's own) with
               one the fallback fits: 1.2 lands within ~2 device px of what
               line-height:normal was already producing here, and unlike
               normal it stays proportional through the pane zoom.
               Specificity (0,2,2) beats the global rule outright rather
               than betting on stylesheet order. ui-scale.config.spec.ts
               fails if a title picks up a non-font glyph without this. */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .bout {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            /* Fixed-height body: a six-move roster must not resize the frame */
            .brief {
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
                overflow-y: auto;
            }

            .lede {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            .rows {
                list-style: none;
                margin: 0 0 10px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .row {
                display: flex;
                flex-direction: column;
                gap: 2px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
                padding-bottom: 6px;
            }

            .row-title {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .level {
                margin-left: 6px;
                opacity: 0.75;
            }

            /* The capped line is the one to read — not by colour alone: it
               already says "Lv. 62 → fights at Lv. 55" in words. */
            .level.capped {
                color: var(--pmd-gold-bright);
                opacity: 1;
            }

            .row-detail {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
                margin-left: auto;
            }
        `,
    ],
})
export class LevelSyncDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<LevelSyncData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** The cap, or null on the open mat. (`@if` needs a non-zero value.) */
    protected cap(): number | null {
        return this.data.levelCap;
    }

    protected title(): string {
        return this.t(this.cap() === null ? 'story.dojo.sync.open-title' : 'story.dojo.sync.title');
    }

    /** Move names are the engine's own (English) ids — see the i18n gap note. */
    protected list(moves: readonly string[]): string {
        return moves.length > 0 ? moves.join(', ') : this.t('story.dojo.sync.no-moves');
    }

    protected anyCapped(): boolean {
        return this.data.rows.some(row => row.levelSynced);
    }
}
