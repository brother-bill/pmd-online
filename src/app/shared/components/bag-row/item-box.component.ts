import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { moveCategoryKey } from '../move-details/move-details.component';
import { moveRowPower } from '../move-row/move-row-label';
import { itemNameLang } from '../../lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { getItemDef } from '../../config/item-registry';
import { describeExclusiveEffectOnly } from '../../config/exclusive-items/exclusive-effect-text';
import { exclusiveItemWho } from '../../lib/items/exclusive-item-who';
import { ExclusiveWhoComponent } from '../exclusive-who/exclusive-who.component';
import { TypeChipComponent } from '../type-chip/type-chip.component';
import { bagTmFacts, itemCategoryWordKey } from './bag-row-label';

/**
 * The box's sprite, in design px (doc 85 §4: 48 design px). A fixed side,
 * as the dungeon bag row's 16 (owner question Q2, 2026-12-20): about one
 * and a half lines of the box's text at the default size.
 */
export const ITEM_BOX_ART_PX = 48;

/**
 * The box's height in lines of its own text (the panel's `.item-box` rule
 * in `pmd-menu-panel.scss`, which `item-box.component.spec.ts` holds to
 * this). Two lines more than the four-line info line it replaces: a TM in
 * town needs its name, a line of description, its move, who can learn it
 * and the town cue, and an exclusive item its name, who on the team it
 * helps, up to three lines of who can use it and what it does
 * (`exclusive-who.fit.spec.ts` holds every item to that). Every item gets
 * the same box: hover and the cursor swap what is in it, never its size.
 */
export const ITEM_BOX_LINES = 6;

/**
 * More Pokémon than this on an exclusive item's list, and the box gives the
 * sprite's column to the list: Eevee's eight need the width, and the row
 * under the cursor shows the same sprite.
 */
export const ITEM_BOX_WIDE_WHO = 3;

/**
 * The item under the cursor, in detail (doc 85 §4), display only: the
 * sprite at `ITEM_BOX_ART_PX`, then, in order, the name, the category as a
 * word (`ITEM_CATEGORY_WORD_KEYS`), who an exclusive item helps (doc 88
 * §6), every Pokémon that can use it (`app-exclusive-who`, owner
 * 2026-12-22), what the item does (`describeItem`'s
 * registry English, `lang="en"`; an exclusive item's effect alone, since
 * the lines above it already say the rest), and for a TM its move's type chip,
 * category and power and the host's line about who in the party can learn
 * it, then the host's town cue.
 *
 * ## The host pattern
 *
 * It takes the info line's place under the list (`class="menu-info
 * item-box"`, so the panel's inset, rule and colors are the info line's and
 * its fixed height is `.item-box`'s) and follows the list's cursor exactly
 * as the info line did. The host gives it an `id` and points the list's
 * cursor row at it with `aria-describedby`.
 *
 * Every line has a fixed share of the box: the name, the TM facts, the
 * learners and the town cue are one line each (an ellipsis past the end),
 * and the description takes whole lines of what is left (`descLines`), so
 * the box never clips a line in half or pushes the cue out of sight.
 *
 * The host passes what only it can know: the description, the learners
 * line (an async learnset read, `tmLearnersSentence`), and the town cue
 * (`isTownUsable` is the town feature's).
 */
@Component({
    selector: 'app-item-box',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, ExclusiveWhoComponent, TypeChipComponent],
    host: {
        '[attr.data-item]': 'itemId()',
        '[style.--item-box-art]': 'artSize',
        '[class.wide-who]': 'wideWho()',
    },
    template: `
        <span class="art" aria-hidden="true"><app-item-icon [itemId]="itemId()" /></span>
        <span class="body">
            <span class="line head"
                ><span class="name" [attr.lang]="nameLang()">{{ name() }}</span>
                @if (categoryKey(); as key) {
                <span class="category">{{ t(key) }}</span>
                }</span
            >
            @if (helps()) {
            <span class="line helps">{{ helps() }}</span>
            }
            @if (exclusive()) {
            <app-exclusive-who class="who" [itemId]="itemId()" />
            }
            <span class="desc" lang="en" [style.--item-box-desc-lines]="descLines()">{{ whatItDoes() }}</span>
            @if (tm(); as tm) {
            <span class="line tm"
                ><app-type-chip [type]="tm.type" />
                <span class="tm-category">{{ t(categoryWord(tm.category)) }}</span>
                <span class="tm-power"
                    >{{ t('story.moveDetails.label.power') }}
                    @if (tmPower() === null) {
                    {{ t('story.moveDetails.power.none') }}
                    } @else {
                    {{ tmPower() }}
                    }</span
                ></span
            >
            @if (learners()) {
            <span class="line learners">{{ learners() }}</span>
            }
            }
            @if (townHint()) {
            <span class="line town">{{ townHint() }}</span>
            }
        </span>
    `,
    styles: [
        `
            :host {
                display: flex;
                align-items: center;
                gap: 0.5em;
                overflow: hidden;
                min-width: 0;
            }

            /* The sprite down the box's left edge, beside every line */
            .art {
                display: inline-flex;
                flex: none;
                width: var(--item-box-art);
                height: var(--item-box-art);
            }

            .art app-item-icon {
                width: 100%;
                height: 100%;
            }

            .body {
                display: flex;
                flex-direction: column;
                align-self: stretch;
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
            }

            :host(.wide-who) .art {
                display: none;
            }

            .who {
                flex: none;
            }

            .line {
                display: block;
                flex: none;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .name {
                color: white;
            }

            .category {
                margin-left: 0.5em;
                color: var(--pmd-gold);
            }

            /* Whole lines of what the other lines leave (descLines), with
               an ellipsis on the last: never half a line. */
            .desc {
                display: -webkit-box;
                flex: none;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--item-box-desc-lines, 1);
                line-clamp: var(--item-box-desc-lines, 1);
                max-height: calc(var(--item-box-desc-lines, 1) * 1lh);
                overflow: hidden;
            }

            .tm {
                color: white;
            }

            .tm-category,
            .tm-power {
                margin-left: 0.4em;
            }

            .helps,
            .learners,
            .town {
                color: var(--pmd-ok);
            }
        `,
    ],
})
export class ItemBoxComponent {
    /** The item's registry id: its sprite, its category and a TM's move. */
    readonly itemId = input.required<string>();
    /** Its name in the player's language (`itemNameText`). */
    readonly name = input.required<string>();
    /** What it does (`describeItem`), registry English. */
    readonly description = input('');
    /**
     * An exclusive item's "Helps: …" line (doc 88 §6), translated, or '' for
     * any other item. Right under the name, so the description never pushes
     * it out of the box.
     */
    readonly helps = input('');
    /** A TM's "who can learn it" line, translated, or '' for none. */
    readonly learners = input('');
    /** The town cue, translated, or '' outside town and for an item town cannot use. */
    readonly townHint = input('');

    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);
    /** `en` on a name shown in English on a page that is not (WCAG 3.1.2). */
    protected readonly nameLang = computed(() => itemNameLang(this.itemId(), this.language()));
    protected readonly artSize = `${ITEM_BOX_ART_PX}px`;
    protected readonly categoryKey = computed(() => itemCategoryWordKey(this.itemId()));
    protected readonly tm = computed(() => bagTmFacts(this.itemId()));
    /** The power, or null for a Status move or one with no power of its own. */
    protected readonly tmPower = computed(() => {
        const tm = this.tm();
        return tm ? moveRowPower(tm.category, tm.power) : null;
    });
    protected readonly categoryWord = moveCategoryKey;

    /** An exclusive item's facts, or undefined: it lists who can use it. */
    protected readonly exclusive = computed(() => getItemDef(this.itemId())?.exclusive);
    protected readonly wideWho = computed(() => {
        const who = this.exclusive() ? exclusiveItemWho(this.itemId()) : null;
        return who !== null && who.kind !== 'type' && who.species.length > ITEM_BOX_WIDE_WHO;
    });
    protected readonly whatItDoes = computed(() => {
        const facts = this.exclusive();
        return facts ? describeExclusiveEffectOnly(facts) : this.description();
    });

    /**
     * The description's share: whatever lines the name, the TM facts, the
     * learners and the cue leave, and for an exclusive item what its list
     * leaves: one line under a long list, two under any other.
     */
    protected readonly descLines = computed(() => {
        if (this.exclusive()) return this.wideWho() ? 1 : 2;
        let used = 1;
        if (this.helps()) used += 1;
        if (this.tm()) used += this.learners() ? 2 : 1;
        if (this.townHint()) used += 1;
        return Math.max(1, ITEM_BOX_LINES - used);
    });

    /** The game's one translator, as every menu around the box reads it. */
    protected t(key: string): string {
        this.language();
        return String(this.trans.instant(key));
    }
}
