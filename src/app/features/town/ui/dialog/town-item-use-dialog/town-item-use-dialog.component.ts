import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameMenuComponent, type LibGameMenuOption, type LibGameMenuSelectEvent } from '@singularity/ngx-ui';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { manyQuestion } from '../../../../../core/services/dialog/many-question';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { WikiMoveButtonComponent } from '../../../../../shared/components/wiki-move-button/wiki-move-button.component';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import type { TmLearnability } from '../../../../../shared/lib/items/item-target';
import { translateLine } from '../../../../../shared/lib/log-line/log-line';
import { statLabel } from '../../../../../shared/lib/log-line/stat-label';
import { TownItemUseService, type TownUseOutcome } from '../../../services/item-use/town-item-use.service';
import { fusionRows, townUseKind, townUseRows, type TownItemSource, type TownUseRow } from '../../../services/item-use/town-item-use';
import type { FusionTeam } from '../../../../dungeon/services/fusion/fusion-use';
import { GENDER_REFUSAL_LINES, genderWord, type GenderBlocks } from '../../../services/item-use/gender-use';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { PmdQtyComponent } from '../../../../../shared/components/qty/pmd-qty.component';
import { describeGummiFeed } from '../../../../dungeon/services/gummi-feed/gummi-feed.service';
import { megaHoldHintForEntry, megaHoldTownLine } from '../../../../dungeon/lib/mega-floor-hint';

/** What the dialog uses, and where the copy comes from. */
export interface TownItemUseData {
    itemId: string;
    source: TownItemSource;
    /** A fusion tool's second list: the roster id of the Pokémon whose partner is picked. */
    fuseWith?: string;
}

/**
 * "Use the Gummi on…" in town: a Gummi, a TM, a vitamin or the Mirror Ribbon
 * from the bag or storage, used on any Pokémon on the roster, or a held item
 * given to one to hold (`TownItemUseService`, which also says why only those
 * six kinds and whose rules they follow).
 *
 * One `lib-game-menu`, the roster in `townUseOrder` (the party first, then
 * everyone else by name, so typeahead reaches a name in a big register).
 * Each row says the one fact that decides the pick: the IQ this Gummi gives
 * that Pokémon, whether it can learn the TM, how far the vitamin's
 * stat has been raised so far, its gender, or what it holds now. A row
 * that cannot apply (a TM already known or not in the learnset, a species
 * with one gender, a held item stuck fast or the same item) is REFUSED rather than disabled, so a
 * press still says why, the rule the bag's picker follows (doc 29 §3.2).
 *
 * Keyboard, pad and touch are the menu's: arrows, Home/End and typeahead,
 * the d-pad and A, Enter and Space through the row's own click, a tap.
 * Left/Right leave the list for the stepper or the wiki button. B,
 * Escape and the frame's X leave. A TM on a Pokémon with four moves opens
 * the dungeon's keep-4 prompt (`MOVE_REPLACE_DIALOG`) over this one.
 *
 * ## Gummis by the handful (owner, 2026-12-06)
 *
 * A Gummi pile gets a "How many" stepper and an All button over the list
 * (`PmdQtyComponent`), and a row press feeds that many: one write, one
 * summary line (IQ gained, any IQ skill learned), never a line per Gummi
 * (`GummiFeedService`). Each row's fact then says where that many takes
 * its IQ. A feed stops at the IQ cap rather than spend copies for nothing.
 * A vitamin pile goes by the handful the same way, with no cap to stop at.
 *
 * ## A fusion tool picks two (doc 113 §3)
 *
 * A press on a fused Pokémon separates it. On any other it opens this dialog
 * once more over itself, listing whom that one can fuse with (`fuseWith`), so
 * B, Escape and the X go back one step by closing it, as everywhere. One
 * yes/no question names both. The tool is never used up.
 *
 * The dialog stays open after a use, re-reading the roster and the pile.
 * When the pile is empty the rows go disabled and the notice says so.
 */
@Component({
    selector: 'app-town-item-use-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, PmdDialogFrameComponent, LibGameMenuComponent, PmdQtyComponent, WikiMoveButtonComponent],
    host: { '(keydown)': 'onListKey($event)' },
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader><app-item-icon standIn class="item-art" [itemId]="itemId" />{{ title() }}</h2>
            <p class="hint">{{ hint() }}</p>
            <p class="left">{{ leftLine() }}</p>
            @if (byTheHandful && (left() ?? 0) > 1) {
            <app-pmd-qty class="qty" [max]="left() ?? 1" [(value)]="qty" />
            }

            <!-- The list owns Up/Down, on the keys and the pad; Left/Right
                 hand focus to the dialog's walk, which reaches what stands
                 beside it (Electivire's counter does the same). -->
            <div class="list" data-pmd-arrow-owner [attr.data-pmd-hold-subject]="options()[cursor()]?.value">
                <lib-game-menu
                    [options]="options()"
                    [activeIndex]="cursor()"
                    (activeIndexChange)="onCursor($event)"
                    [ariaLabel]="title()"
                    [gamepadEnabled]="false"
                    [crossAxisNav]="false"
                    (selected)="onSelected($event)"
                    (back)="onMenuBack()" />
            </div>

            <!-- In the footer, which a long list never scrolls away: what
                 the last press did, else the fact of the row the cursor is
                 on (the menu draws a label only; a screen reader hears the
                 fact in the row's own name). Then a TM's move in the wiki
                 (doc 101 §8, ticket 13). -->
            <div pmdDialogFooter class="foot">
                @if (shownNotice(); as words) {
                <p class="notice" role="status">{{ words }}</p>
                } @else {
                <p class="fact" aria-hidden="true">{{ cursorFact() }}</p>
                }
                @if (teaches) {
                <app-wiki-move-button [move]="teaches" />
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
            }

            /* Its margins keep the heading's line as tall as its text. */
            .item-art {
                display: inline-flex;
                width: 1.2em;
                height: 1.2em;
                margin-block: -0.5em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }

            .hint,
            .left {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.8;
            }

            .left {
                margin-bottom: 10px;
            }

            .qty {
                display: block;
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }

            .foot {
                display: flex;
                align-items: center;
                gap: 10px;
                width: 100%;
            }

            .notice,
            .fact {
                flex: 1 1 auto;
                margin: 0;
                /* Two lines, so a longer answer never moves the list. */
                min-height: 2.8em;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .notice {
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class TownItemUseDialogComponent {
    protected readonly t = injectText();
    protected readonly dialogRef = inject<DialogRef<TownUseOutcome>>(DialogRef);
    private readonly data = inject<TownItemUseData>(DIALOG_DATA);
    private readonly save = inject(SaveService);
    private readonly use = inject(TownItemUseService);
    private readonly dialogs = inject(DialogService);

    private readonly def = getItemDef(this.data.itemId);
    protected readonly itemId = this.data.itemId;
    protected readonly kind = townUseKind(this.def);
    /** Gummis and vitamins: a press feeds the stepper's count. */
    protected readonly byTheHandful = this.kind === 'gummi' || this.kind === 'vitamin';

    private readonly roster = signal<PmdRosterEntry[]>([]);
    private readonly learnable = signal<TmLearnability>({});
    /** The move a TM teaches, or null for anything else. */
    protected readonly teaches = this.def?.effect.kind === 'teach-move' ? this.def.effect.move : null;
    /** Copies left where this was opened from; null until the first read. */
    protected readonly left = signal<number | null>(null);
    protected readonly notice = signal('');
    /** The notice, or that the Guild Register is being asked. */
    protected readonly shownNotice = computed(() =>
        this.kind === 'gender' && this.use.asking() ? this.t('story.register.list.sending') : this.notice(),
    );
    private readonly genderBlocks = signal<GenderBlocks>({});
    private readonly fusionTeam = signal<FusionTeam | null>(null);
    /** The Pokémon a partner is picked for, in a fusion tool's second list. */
    private readonly fusionBase = computed(() => this.roster().find(member => member.id === this.data.fuseWith));
    protected readonly cursor = signal(0);
    /** Gummis or vitamins a press feeds (the stepper's); always 1 for a TM or a give. */
    protected readonly qty = signal(1);
    /** A use is several awaits long; a second press inside it is dropped. */
    private busy = false;

    /** The first roster, pile and learnset read; a spec awaits it. */
    readonly loaded: Promise<void>;

    constructor() {
        this.loaded = this.reload();
    }

    protected readonly title = computed(() => {
        const base = this.fusionBase();
        if (base) return this.t('story.fusion.partner_title', { name: pokemonName(base) });
        return this.t(this.kind === 'give' ? 'story.town_use.give_title' : 'story.bag.target.title', { item: this.nameOf(this.itemId) });
    });

    protected readonly hint = computed(() => {
        const effect = this.def?.effect;
        if (effect?.kind === 'teach-move') return this.t('story.town_use.hint.tm', { move: effect.move });
        if (effect?.kind === 'permanent-stat') {
            return this.t('story.restaurant.juice_bar.hint.stat', { stat: this.t(statLabel(effect.stat).key) });
        }
        if (this.kind === 'give') return this.t('story.town_use.hint.give');
        if (this.kind === 'gender') return this.t('story.town_use.gender.hint');
        if (this.kind === 'fuse') return this.t(this.data.fuseWith ? 'story.fusion.partner_hint' : 'story.fusion.hint');
        return this.t('story.town_use.hint.gummi');
    });

    protected readonly leftLine = computed(() => {
        if (this.kind === 'fuse') return this.t('story.fusion.keeps');
        const count = this.left() ?? 0;
        return this.data.source === 'bag'
            ? this.t('story.town_use.left.bag', { count })
            : this.t('story.town_use.left.storage', { count });
    });

    private readonly rows = computed<TownUseRow[]>(() => {
        const def = this.def;
        if (!def || !this.kind) return [];
        if (this.kind === 'fuse') {
            const team = this.fusionTeam();
            return team ? fusionRows(def.id, team, this.fusionBase()) : [];
        }
        return townUseRows(def, this.roster(), entry => this.use.gainFor(entry, def.id), this.learnable(), this.feedQty(), id => this.nameOf(id), this.genderBlocks());
    });

    protected readonly options = computed<LibGameMenuOption<string>[]>(() => {
        const rows = this.rows();
        if (rows.length === 0) {
            return [{ label: this.t('story.town_use.no-roster'), value: '', disabled: true }];
        }
        const empty = this.left() === 0;
        const translate = (key: string, params?: Record<string, string | number>) => this.t(key, params);
        return rows.map(row => {
            const marks = [
                row.isLeader ? this.t('story.bag.target.you') : '',
                row.inParty && !row.isLeader ? this.t('story.town_use.in-party') : '',
            ].filter(Boolean);
            const label = [`${row.name}  ${this.t('story.bag.target.level', { level: row.level })}`, ...marks].join(' ');
            // An evolution item's row also says what it does for this Pokémon's evolution.
            const fact = [row.fact, ...row.evolution].map(line => translateLine(line, translate)).join('; ');
            return {
                label,
                description: fact,
                ariaLabel: `${label}, ${fact}`,
                value: row.id,
                disabled: empty,
                refused: row.refused,
            };
        });
    });

    /** The fact of the row the cursor is on. */
    protected readonly cursorFact = computed(() => this.options()[this.cursor()]?.description ?? '');

    /** Another row: the last press's answer gives way to that row's fact. */
    protected onCursor(index: number): void {
        if (index === this.cursor()) return;
        this.cursor.set(index);
        this.notice.set('');
    }

    /** The stepper's count, held to the pile: a feed never asks for more than is left. */
    private readonly feedQty = computed(() =>
        this.byTheHandful ? Math.max(1, Math.min(this.qty(), this.left() ?? 1)) : 1,
    );

    private async reload(): Promise<void> {
        const [roster, left] = await Promise.all([
            this.save.getRoster(),
            this.use.available(this.data.itemId, this.data.source),
        ]);
        // Before the rows are drawn: a row that offers what it then refuses is worse than a late one.
        if (this.def && this.kind === 'gender') this.genderBlocks.set(await this.use.genderBlocks(this.def, roster));
        if (this.def && this.kind === 'fuse') this.fusionTeam.set(await this.use.fusionTeam(this.def, roster));
        this.roster.set(roster);
        this.left.set(left);
        if (this.def?.effect.kind === 'teach-move') {
            this.learnable.set(await this.use.learnability(this.def, roster));
        }
    }

    /** The menu's Escape, unless that Escape was the wiki's, closing over this dialog. */
    protected onMenuBack(): void {
        if (!this.dialogs.escapeWasForAnother(this.dialogRef)) this.dialogRef.close();
    }

    /** Left/Right leave the list for the dialog's walk; Up/Down stay the list's. */
    protected onListKey(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!(event.target instanceof Element) || !event.target.closest('.list')) return;
        event.preventDefault();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    protected onSelected(event: LibGameMenuSelectEvent<string>): void {
        const id = event.option.value ?? '';
        if (event.option.disabled || !id) return;
        const row = this.rows().find(candidate => candidate.id === id);
        if (!row) return;
        if (event.option.refused) {
            // The row's own fact is the reason ("already knows Thunder").
            this.notice.set(this.t('story.bag.target.refused', {
                name: row.name,
                reason: translateLine(row.fact, (key, params) => this.t(key, params)),
            }));
            return;
        }
        // One press is one use: a held Enter or A does not feed on.
        this.dialogs.ignoreHeldConfirm();
        if (this.kind === 'fuse' && !this.data.fuseWith && !this.fusionTeam()?.links.partnerOf.has(id)) this.pickPartner(id);
        else void this.askAndUse(row.name, id);
    }

    /** The second list, over this one; what came of it is said here, where the player is left. */
    private pickPartner(id: string): void {
        this.notice.set('');
        const data: TownItemUseData = { ...this.data, fuseWith: id };
        openTownItemUse(this.dialogs, data).closed.subscribe(outcome => {
            if (!outcome || outcome.kind === 'declined') return;
            void this.reload().then(() => this.notice.set(this.say(outcome)));
        });
    }

    /** Several at once are asked about first; one is not. */
    private async askAndUse(name: string, id: string): Promise<void> {
        const count = this.feedQty();
        if (this.busy) return;
        if (count > 1) {
            const sure = await this.dialogs.confirm(manyQuestion((key, params) => this.t(key, params), { way: 'give', count, item: this.nameOf(this.itemId), name }));
            if (!sure) return;
        }
        await this.useOn(id);
    }

    /** Use one copy on this member, say what happened, and read everything again. */
    async useOn(memberId: string): Promise<TownUseOutcome | undefined> {
        if (this.busy) return undefined;
        this.busy = true;
        try {
            const { itemId, source, fuseWith } = this.data;
            const outcome = fuseWith
                ? await this.use.fuse(itemId, source, fuseWith, memberId)
                : await this.use.use(itemId, source, memberId, undefined, this.feedQty());
            if (outcome.kind === 'fused') {
                this.dialogRef.close(outcome);
                return outcome;
            }
            await this.reload();
            // A smaller pile holds the stepper to what is left.
            if (this.qty() > (this.left() ?? 1)) this.qty.set(Math.max(1, this.left() ?? 1));
            if (outcome.kind === 'declined') {
                this.notice.set('');
                return outcome;
            }
            const said = this.withMegaNote(this.say(outcome), outcome, memberId);
            this.notice.set(
                outcome.kind !== 'refused' && outcome.kind !== 'gender-refused' && this.kind !== 'fuse' && this.left() === 0
                    ? `${said} ${this.t('story.town_use.none-left', { item: this.nameOf(this.itemId) })}`
                    : said,
            );
            return outcome;
        } finally {
            this.busy = false;
        }
    }

    private say(outcome: Exclude<TownUseOutcome, { kind: 'declined' }>): string {
        const item = this.nameOf(this.itemId);
        const t = (key: string, params?: Record<string, string | number>) => this.t(key, params);
        switch (outcome.kind) {
            case 'fed':
                return describeGummiFeed(outcome, item, t);
            case 'boosted':
                // The dungeon log's own line, with the total for a handful.
                return [
                    this.t('dungeon.log.item.vitamin', {
                        name: outcome.name,
                        item,
                        stat: this.t(statLabel(outcome.stat).key),
                        amount: outcome.amount,
                    }),
                    ...(outcome.eaten < outcome.asked
                        ? [
                              this.t('story.restaurant.juice_bar.done.statStopped', {
                                  count: outcome.eaten,
                                  stat: this.t(statLabel(outcome.stat).key),
                              }),
                          ]
                        : []),
                ].join(' ');
            case 'given':
                return outcome.swapped
                    ? this.t('story.town_use.done.swapped', { name: outcome.name, item, old: this.nameOf(outcome.swapped) })
                    : this.t('story.town_use.done.given', { name: outcome.name, item });
            case 'gender-changed':
                return this.t('story.town_use.gender.done', { name: outcome.name, gender: translateLine(genderWord(outcome.gender), t), item });
            case 'gender-refused':
                return [
                    this.t('story.bag.target.refused', { name: outcome.name, reason: translateLine(GENDER_REFUSAL_LINES[outcome.why], t) }),
                    this.t('story.town_use.gender.unused', { item }),
                ].join(' ');
            case 'fused':
                return this.t('story.fusion.done.fused', { name: outcome.name, partner: outcome.partner, form: outcome.form });
            case 'separated':
                return this.t('story.fusion.done.separated', { name: outcome.name, partner: outcome.partner });
            case 'fusion-refused':
                return this.t('story.bag.target.refused', { name: outcome.name, reason: translateLine(outcome.why, t) });
            case 'learned':
                return outcome.forgot
                    ? this.t('story.town_use.done.replaced', { name: outcome.name, move: outcome.move, forgot: outcome.forgot })
                    : this.t('story.town_use.done.learned', { name: outcome.name, move: outcome.move });
        }
        const move = this.def?.effect.kind === 'teach-move' ? this.def.effect.move : '';
        switch (outcome.reason) {
            case 'knows':
                return this.t('story.town_use.refused.knows', { move });
            case 'cannot':
                return this.t('story.town_use.refused.cannot', { move });
            case 'kept':
                return this.t('story.town_use.refused.kept', { item });
            case 'stale':
                return this.t('story.town_use.refused.stale', { item });
            case 'stat-max':
                return this.t('story.restaurant.juice_bar.refused.statMax', {
                    name: outcome.name ?? '',
                    item,
                    stat: this.def?.effect.kind === 'permanent-stat' ? this.t(statLabel(this.def.effect.stat).key) : '',
                });
            case 'no-member':
                return this.t('story.town_use.refused.no-member');
            case 'missing':
                return this.t('story.town_use.refused.missing', { item });
            case 'unusable':
                return this.t('story.town_use.refused.unusable', { item });
            case 'stuck':
                return this.t('story.bag.sticky.heldBlocked', {
                    item: this.nameOf(outcome.held ?? ''),
                    pokemon: outcome.name ?? '',
                });
            case 'no-room':
                return this.t('story.register.notice.swap-no-room', { item: this.nameOf(outcome.held ?? '') });
            case 'fused':
                return this.t('story.fusion.blocked', { name: outcome.name ?? '', other: outcome.into ?? '' });
            case 'awaiting-rescue':
                return this.t('story.register.notice.held-awaiting-rescue', { name: outcome.name ?? '' });
            case 'same':
                return this.t('story.town_use.refused.same', { name: outcome.name ?? '', item });
        }
    }

    /**
     * A Mega Stone given: what holding it means, after the "now holding"
     * line (Discord, 2026-12-04/06: holding the stone does nothing, the
     * dungeon menu's Mega Evolve row does). Read off the roster as reloaded.
     */
    private withMegaNote(said: string, outcome: TownUseOutcome, memberId: string): string {
        if (outcome.kind !== 'given') return said;
        const entry = this.roster().find(member => member.id === memberId);
        const hint = megaHoldHintForEntry(entry, this.data.itemId);
        if (!hint) return said;
        const note = translateLine(megaHoldTownLine(hint, outcome.name), (key, params) => this.t(key, params));
        return `${said} ${note}`;
    }

    private nameOf(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }
}

/**
 * Open the town's item use for one pile (the hub menu's Bag, the storage
 * counter's bag and storage panes). Closes with the pair a second list fused,
 * else with nothing: whoever opened it reads the bag and storage again
 * afterwards.
 */
export function openTownItemUse(dialogs: DialogService, data: TownItemUseData): DialogRef<TownUseOutcome, TownItemUseDialogComponent> {
    return dialogs.open<TownItemUseDialogComponent, TownItemUseData, TownUseOutcome>(TownItemUseDialogComponent, { data });
}
