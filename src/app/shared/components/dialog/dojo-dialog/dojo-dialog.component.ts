import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { getItemDef } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import {
    DOJO_BELTS,
    DOJO_BOUTS,
    DOJO_RULESETS,
    dojoBoutUnlocked,
    getDojoRuleset,
} from '../../../config/dojo.config';
import type { DojoBout } from '../../../config/dojo.config';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import type { PmdDojoRecord } from '../../../lib/economy/dojo-tickets';

type DojoTab = 'mazes' | 'spar' | 'belts';

/** What the dialog closes with: which bout, and under which terms. */
export interface DojoBoutChoice {
    boutId: string;
    /** Open mat — no level sync, own bag, nothing earned (doc 25 §5.1). */
    unrestricted: boolean;
}

/**
 * The Marowak Dojo (doc 19 §1, T5a).
 *
 * Three tabs: **Mazes** (the belt ladder of solo bouts against the town's
 * cast), **Spar** (player-versus-player, T5b — one authored line until it
 * lands, because an empty tab that says nothing reads as a bug), and
 * **Belts & Prizes** (the ladder as a page: what each belt opened and what
 * the next one costs).
 *
 * Closing with a `DojoBoutChoice` starts that bout on those terms; closing
 * with undefined walks away.
 *
 * WCAG 2.2 AA: real `tablist`/`tab` semantics, every row a focusable
 * button with its own accessible name, the ruleset spelled out as text on
 * every row (a locked row must never be locked by colour alone), and the
 * ticket state announced in a live region.
 */
@Component({
    selector: 'app-dojo-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.dojo.title')"
            scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.dojo.title') }}</h2>
            <div class="tabs" role="tablist" pmdDialogHeader>
                @for (entry of tabs; track entry) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === entry"
                    [class.active]="tab() === entry"
                    (click)="tab.set(entry)">
                    {{ tabLabel(entry) }}
                </button>
                }
            </div>

            <div class="tab-panel">
                @if (tab() === 'mazes') {
                <p class="lede">{{ t('story.dojo.mazes.lede') }}</p>
                <!-- Level sync is stated HERE as well as in the pre-bout
                     brief: a rule that only appears at the door is one the
                     player cannot plan a team around. -->
                <p class="lede">{{ t('story.dojo.mazes.sync-lede') }}</p>
                <!-- Open mat: the same fights with the cap switched off, for
                     a player who wants their build tested rather than
                     levelled down. aria-pressed (not colour) carries the
                     state, and the consequence is spelled out beside it. -->
                <p class="open-mat">
                    <button
                        type="button"
                        class="pmd-button tiny"
                        [attr.aria-pressed]="openMat()"
                        (click)="toggleOpenMat()">
                        {{ openMat() ? '✓ ' : '' }}{{ t('story.dojo.mazes.open-mat') }}
                    </button>
                    <span class="open-mat-note">
                        {{
                            openMat()
                                ? t('story.dojo.mazes.open-mat-on')
                                : t('story.dojo.mazes.open-mat-off')
                        }}
                    </span>
                </p>
                <p class="tickets" role="status" aria-live="polite">
                    {{ t('story.dojo.mazes.tickets', { tickets: tickets(), remaining: remaining() }) }}
                </p>
                <ul class="rows">
                    @for (bout of bouts; track bout.id) {
                    <li class="row">
                        <span class="row-title">
                            {{ boutName(bout) }}
                            @if (clears(bout) > 0) {
                            <small class="won">{{ t('story.dojo.mazes.won', { count: clears(bout) }) }}</small>
                            }
                        </span>
                        <span class="row-detail">{{ rulesetLine(bout) }}</span>
                        <span class="row-detail">{{ teamLine(bout) }}</span>
                        <span class="row-actions">
                            @if (unlocked(bout)) {
                            <button
                                type="button"
                                class="pmd-button"
                                [attr.aria-label]="
                                    t('story.dojo.mazes.fight-a11y', { name: boutName(bout) })
                                "
                                (click)="fight(bout)">
                                {{ t('story.dojo.mazes.fight') }}
                            </button>
                            } @else {
                            <span class="locked">
                                {{
                                    t('story.dojo.mazes.locked', {
                                        belt: beltName(bout.requiresBelt ?? '')
                                    })
                                }}
                            </span>
                            }
                        </span>
                    </li>
                    }
                </ul>
                } @else if (tab() === 'spar') {
                <p class="lede empty">{{ t('story.dojo.spar.empty') }}</p>
                } @else {
                <p class="lede">{{ t('story.dojo.belts.lede') }}</p>
                <ul class="rows">
                    @for (belt of belts; track belt) {
                    <li class="row">
                        <span class="row-title">
                            {{ beltName(belt) }}
                            <small class="won">
                                {{
                                    held(belt)
                                        ? t('story.dojo.belts.held')
                                        : t('story.dojo.belts.not-held')
                                }}
                            </small>
                        </span>
                        <span class="row-detail">{{ beltOpensLine(belt) }}</span>
                    </li>
                    }
                </ul>
                <p class="lede">{{ t('story.dojo.belts.prizes') }}</p>
                <ul class="rows">
                    @for (bout of boutsWithPrizes; track bout.id) {
                    <li class="row">
                        <span class="row-title">{{ boutName(bout) }}</span>
                        <span class="row-detail">
                            {{
                                t('story.dojo.belts.prize', {
                                    item: itemName(bout.firstClearItem!.itemId),
                                    qty: bout.firstClearItem!.qty
                                })
                            }}
                        </span>
                    </li>
                    }
                </ul>
                }
            </div>

            <button type="button" class="pmd-button" pmdDialogFooter (click)="dialogRef.close()">
                {{ t('story.dojo.leave') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 6px;
                margin-bottom: 8px;
            }

            .tab {
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 10px;
                cursor: pointer;
            }

            .tab.active {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
                /* Not colour alone: the selected tab is also the raised one */
                background: rgba(255, 213, 79, 0.18);
            }

            /* Fixed-height panel: switching tabs must not resize the frame */
            .tab-panel {
                height: calc(50dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
                overflow-y: auto;
            }

            .lede {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            .lede.empty {
                opacity: 0.7;
                font-style: italic;
            }

            .tickets {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .open-mat {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 0 0 8px;
            }

            .open-mat .tiny {
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 6px 8px;
                flex: none;
            }

            .open-mat-note {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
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

            .row-detail {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .row-actions {
                margin-top: 3px;
            }

            .won {
                margin-left: 6px;
                opacity: 0.75;
            }

            .locked {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.75;
            }

            [pmdDialogFooter] {
                align-self: flex-end;
                margin-left: auto;
            }
        `,
    ],
})
export class DojoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<DojoBoutChoice | undefined>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(TownRecordsService);

    protected readonly tabs: DojoTab[] = ['mazes', 'spar', 'belts'];
    protected readonly tab = signal<DojoTab>('mazes');
    protected readonly bouts = DOJO_BOUTS;
    protected readonly belts = DOJO_BELTS;
    protected readonly boutsWithPrizes = DOJO_BOUTS.filter(bout => bout.firstClearItem);

    protected readonly record = signal<PmdDojoRecord | null>(null);
    protected readonly remaining = signal<number>(BALANCE.dojoTicketCapPerDay);
    /**
     * Open mat (doc 25 §5.1): fight the same team with level sync switched
     * off — your levels, your moves, your bag — for nothing. Off by default,
     * because the ladder is what the tab is FOR; the toggle is the escape
     * hatch for "I want to see what my build actually does".
     */
    protected readonly openMat = signal(false);

    constructor() {
        void this.load();
    }

    private async load(): Promise<void> {
        const [record, remaining] = await Promise.all([
            this.records.dojo(),
            this.records.dojoTicketsRemainingToday(),
        ]);
        this.record.set(record);
        this.remaining.set(remaining);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected tickets(): number {
        return this.record()?.tickets ?? 0;
    }

    protected clears(bout: DojoBout): number {
        return this.record()?.clears[bout.id] ?? 0;
    }

    protected held(belt: string): boolean {
        return this.record()?.belts.includes(belt) ?? false;
    }

    protected unlocked(bout: DojoBout): boolean {
        return dojoBoutUnlocked(bout, this.record()?.belts ?? []);
    }

    protected beltName(belt: string): string {
        return belt ? this.t(`story.dojo.belt.${belt}`) : '';
    }

    protected tabLabel(tab: DojoTab): string {
        return this.t(`story.dojo.tab.${tab}`);
    }

    protected boutName(bout: DojoBout): string {
        return this.t(`story.dojo.bout.${bout.id}.name`);
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    /** The ruleset in words — every rule the arena will apply, spelled out. */
    protected rulesetLine(bout: DojoBout): string {
        const ruleset = getDojoRuleset(bout.ruleset);
        const hazards = [
            ruleset.pillars ? this.t('story.dojo.rule.pillars') : null,
            ruleset.water ? this.t('story.dojo.rule.water') : null,
            ruleset.traps ? this.t('story.dojo.rule.traps') : null,
        ].filter((entry): entry is string => entry !== null);
        return this.t('story.dojo.mazes.ruleset', {
            cap: ruleset.levelCap,
            hazards: hazards.length > 0 ? hazards.join(', ') : this.t('story.dojo.rule.bare'),
        });
    }

    /** Who is on the other side, and at what level. */
    protected teamLine(bout: DojoBout): string {
        return bout.team.map(member => `${member.species} Lv${member.level}`).join(' · ');
    }

    /** What earning this belt opens — the Gate, stated on the page. */
    protected beltOpensLine(belt: string): string {
        const opened = Object.values(DOJO_RULESETS)
            .filter(ruleset => ruleset.requiresBelt === belt)
            .map(ruleset => this.t(`story.dojo.ruleset.${ruleset.id}`));
        if (opened.length === 0) return this.t('story.dojo.belts.opens-nothing');
        return this.t('story.dojo.belts.opens', { rulesets: opened.join(', ') });
    }

    protected toggleOpenMat(): void {
        this.openMat.update(on => !on);
    }

    protected fight(bout: DojoBout): void {
        this.dialogRef.close({ boutId: bout.id, unrestricted: this.openMat() });
    }
}
