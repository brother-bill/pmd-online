import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { LIB_GAME_CHOICE, LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    GUILD_LIMITS,
    type GuildEmblem,
    type GuildEmblemColor,
    type GuildEmblemShape,
    type GuildEmblemSymbol,
} from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { GuildBandComponent } from './guild-band.component';
import {
    DEFAULT_GUILD_EMBLEM,
    EMBLEM_COLOR_KEYS,
    EMBLEM_PARTS,
    EMBLEM_SHAPE_KEYS,
    EMBLEM_SYMBOL_KEYS,
    GUILD_FIELD_REFUSAL_KEYS,
    checkGuildName,
    checkGuildTag,
    type GuildFieldCheck,
    type GuildEdit,
    type GuildFormRefusal,
    type GuildFormRequest,
} from '../../../services/guild-roll/guild-roll.model';
import { emblemLabel } from '../../guild-emblem/guild-emblem-text';
import { guildEmblemPairIsLow } from '../../../config/guild-emblem-art';

/**
 * What the form is for, and so which of its fields it shows: founding shows
 * them all, renaming the name alone, editing everything but the name.
 */
export type GuildFormMode = 'found' | 'rename' | 'edit';

/** The submit button's words, at rest and while the request is out. */
const SUBMIT_KEYS: Readonly<Record<GuildFormMode, { readonly rest: string; readonly busy: string }>> = {
    found: { rest: 'story.guild_roll.found.submit', busy: 'story.guild_roll.found.submitting' },
    rename: { rest: 'story.guild_roll.save', busy: 'story.guild_roll.saving' },
    edit: { rest: 'story.guild_roll.save', busy: 'story.guild_roll.saving' },
};

/** Which field the on-screen keyboard is typing into. */
type KeyboardField = 'name' | 'tag';

/** One emblem part's picker: a radio group of tiles, each with its own picture and words. */
interface PartPicker {
    readonly part: 'shape' | 'symbol' | 'primary' | 'secondary';
    readonly legendKey: string;
    readonly options: readonly { readonly id: string; readonly key: string; readonly emblem: GuildEmblem }[];
}

/**
 * A guild's name, tag, emblem built from parts, and whether new players are
 * welcome (doc 87 §6): founding one, or its leader renaming or editing it
 * (doc 102 §3), by `mode`. The dialog shows it only to a player who may
 * (`foundBlock`, `canEdit`); api-time checks it all again.
 *
 * - **Keyboard:** a native form. Each field is labelled, Enter submits, and
 *   a refusal is printed under its field and tied to it (`aria-describedby`,
 *   `aria-invalid`), never color alone. The submit button is never disabled: pressing it
 *   with a bad field says why and puts focus in that field. Each emblem part
 *   is a radio group (arrows move the choice, as native radios do).
 * - **Pad:** A on a field (or its Keyboard button) opens Team Talk's
 *   on-screen keyboard under it, held under an input claim so B closes the
 *   keys rather than the form, as the team name's dialog does.
 * - **Touch:** the fields are ordinary inputs; every part tile is a 44px row.
 *
 * Every tile shows its part on a picture AND names it in words: a color is
 * never told by its swatch alone.
 */
@Component({
    selector: 'app-guild-form',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LIB_GAME_CHOICE, ChatKeyboardComponent, GuildBandComponent, GuildEmblemComponent],
    template: `
        <form class="form" novalidate (submit)="onSubmit($event)">
            <app-guild-band class="preview" [emblem]="emblem()" [label]="previewLabel()">
                <p class="preview-name">{{ previewName() }}</p>
            </app-guild-band>
            <!-- A pair under 3:1 stays allowed; the form says so in words
                 (the art order's Behavior (decided)), never a refusal. -->
            <p class="note low-pair" aria-live="polite">
                @if (shows().rest && lowPair()) {
                {{ t('story.guild_roll.found.low-pair') }}
                }
            </p>

            @if (shows().name) {
            <label class="label" [for]="ids.name">{{ t('story.guild_roll.found.name') }}</label>
            <input
                #nameField
                class="field"
                type="text"
                autocomplete="off"
                spellcheck="false"
                [id]="ids.name"
                [attr.maxlength]="limits.nameMaxChars"
                [value]="name()"
                [readOnly]="keyboard() !== null || busy()"
                [attr.aria-invalid]="!!nameRefusal() || null"
                [attr.aria-describedby]="ids.nameHint + ' ' + ids.nameError"
                (input)="onInput('name', $event)"
                (click)="onFieldClick('name')" />
            <p class="note" [id]="ids.nameHint">{{ t('story.guild_roll.found.name-hint', { min: limits.nameMinChars, max: limits.nameMaxChars }) }}</p>
            <p class="error" [id]="ids.nameError" aria-live="polite">
                @if (nameRefusal(); as why) {<span aria-hidden="true">✖</span> {{ why }}}
            </p>
            }

            @if (shows().rest) {
            <label class="label" [for]="ids.tag">{{ t('story.guild_roll.found.tag') }}</label>
            <input
                #tagField
                class="field tag"
                type="text"
                autocomplete="off"
                spellcheck="false"
                [id]="ids.tag"
                [attr.maxlength]="limits.tagMaxChars"
                [value]="tag()"
                [readOnly]="keyboard() !== null || busy()"
                [attr.aria-invalid]="!!tagRefusal() || null"
                [attr.aria-describedby]="ids.tagHint + ' ' + ids.tagError"
                (input)="onInput('tag', $event)"
                (click)="onFieldClick('tag')" />
            <p class="note" [id]="ids.tagHint">{{ t('story.guild_roll.found.tag-hint', { min: limits.tagMinChars, max: limits.tagMaxChars }) }}</p>
            <p class="error" [id]="ids.tagError" aria-live="polite">
                @if (tagRefusal(); as why) {<span aria-hidden="true">✖</span> {{ why }}}
            </p>
            }

            <div class="keyboard-toggles">
                @if (shows().name) {
                <button type="button" libGameBtn variant="secondary" class="small"
                    [attr.aria-expanded]="keyboard() === 'name'" (click)="toggleKeyboard('name')">
                    {{ t(keyboard() === 'name' ? 'story.guild_roll.found.hide-keyboard' : 'story.guild_roll.found.keyboard-name') }}
                </button>
                }
                @if (shows().rest) {
                <button type="button" libGameBtn variant="secondary" class="small"
                    [attr.aria-expanded]="keyboard() === 'tag'" (click)="toggleKeyboard('tag')">
                    {{ t(keyboard() === 'tag' ? 'story.guild_roll.found.hide-keyboard' : 'story.guild_roll.found.keyboard-tag') }}
                </button>
                }
            </div>
            @if (keyboard(); as field) {
            <div #keys class="keys">
                <app-chat-keyboard
                    [text]="field === 'name' ? name() : tag()"
                    (textChange)="setField(field, $event)"
                    [maxChars]="field === 'name' ? limits.nameMaxChars : limits.tagMaxChars"
                    [padNav]="false"
                    [sendLabel]="t('story.guild_roll.found.keyboard-done')"
                    (send)="closeKeyboard()" />
            </div>
            }

            @if (shows().rest) {
            @for (picker of pickers(); track picker.part) {
            <fieldset class="part">
                <legend class="part-name">{{ t(picker.legendKey) }}</legend>
                <div class="tiles" role="radiogroup" [attr.aria-label]="t(picker.legendKey)">
                    @for (option of picker.options; track option.id) {
                    <label libGameChoice class="tile">
                        <input type="radio" libGameRadio
                            [name]="ids.group + picker.part"
                            [value]="option.id"
                            [checked]="isPicked(picker.part, option.id)"
                            (change)="pick(picker.part, option.id)" />
                        <app-guild-emblem class="tile-emblem" [emblem]="option.emblem" />
                        <span class="tile-name">{{ t(option.key) }}</span>
                    </label>
                    }
                </div>
            </fieldset>
            }

            <div class="doors">
            <label libGameChoice class="open-row">
                <input type="checkbox" libGameCheckbox [checked]="openToNew()" (change)="toggleOpen($event)" />
                <span>{{ t('story.guild_roll.found.open') }}</span>
            </label>
            <p class="note">{{ t('story.guild_roll.found.open-hint') }}</p>
            @if (offersJoinFreely()) {
            <label libGameChoice class="open-row join-freely">
                <input type="checkbox" libGameCheckbox [checked]="joinFreely()" [attr.aria-describedby]="ids.joinHint" (change)="toggleJoinFreely($event)" />
                <span>{{ t('story.guild_roll.edit.join-freely') }}</span>
            </label>
            <p class="note" [id]="ids.joinHint">{{ t('story.guild_roll.edit.join-freely-hint') }}</p>
            }
            </div>
            }

            <!-- api-time's refusal that is about neither field, right above the
                 button that was pressed: the dialog's notice is at its top,
                 out of sight of a long form's foot (in-game report, 2026-12-19). -->
            <p class="error form-refusal" role="alert">
                @if (formRefusal(); as why) {<span aria-hidden="true">✖</span> {{ why }}}
            </p>
            <!-- Inside the form rather than a footer slot: projection reaches
                 only the frame's direct children, and this has to be the
                 form's own submit button. -->
            <div class="actions">
                <button type="submit" libGameBtn class="submit" [attr.aria-busy]="busy() || null">
                    {{ t(busy() ? submitKeys().busy : submitKeys().rest) }}
                </button>
                <button type="button" libGameBtn variant="secondary" (click)="cancelled.emit()">
                    {{ t('story.guild_roll.back') }}
                </button>
            </div>
        </form>
    `,
    styles: [
        `
            .form {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .preview {
                margin-bottom: 6px;
            }

            .preview-name {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .label,
            .part-name {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .field {
                min-height: 32px;
                padding: 6px 8px;
                /* A color, not --pmd-menu-border (a border-IMAGE value): white
                   at 0.5 holds 4.6:1 on the frame's navy (WCAG 1.4.11). */
                border: 1px solid rgba(255, 255, 255, 0.5);
                background: rgba(0, 0, 0, 0.35);
                color: inherit;
                font: inherit;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .field.tag {
                max-width: 8em;
                text-transform: none;
            }

            .field[aria-invalid='true'] {
                border-color: #ff9b8f;
            }

            .low-pair:empty {
                display: none;
            }

            .note,
            .error {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .error {
                min-height: 1.35em;
                color: #ff9b8f;
            }

            .form-refusal:empty {
                min-height: 0;
            }

            .keyboard-toggles,
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .actions {
                justify-content: flex-end;
                margin-top: 6px;
            }

            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .keys {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* A panel as the card's sections are, its legend on the strip across the top. */
            .part,
            .doors {
                margin: 4px 0 0;
                padding: 0 8px 8px;
                border: 1px solid var(--pmd-panel-frame);
                border-radius: 8px;
                background: rgba(6, 10, 22, 0.35);
                min-width: 0;
                overflow: hidden;
            }

            .part-name {
                float: left;
                box-sizing: border-box;
                width: calc(100% + 16px);
                margin: 0 -8px 6px;
                padding: 6px 10px;
                border-bottom: 1px solid var(--pmd-panel-frame);
                background: var(--guild-strip, var(--pmd-panel-header-bg));
                color: var(--pmd-panel-header-text);
            }

            .tiles {
                display: grid;
                clear: both;
                grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
                gap: 4px;
            }

            .tile {
                gap: 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.25;
            }

            .tile-emblem {
                font-size: calc(26px * var(--ui-font-scale, 1));
            }

            .doors {
                padding: 4px 10px 10px;
            }

            /* Each hint under the words of its own box. */
            .doors .note {
                margin-bottom: 4px;
                padding-inline-start: calc(34px * var(--ui-font-scale, 1));
            }

            /* Taller than its box, so the focus ring goes round it. */
            .open-row {
                padding-block: 5px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
        `,
    ],
})
export class GuildFormComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);

    readonly mode = input<GuildFormMode>('found');
    /** The guild being renamed or edited, whose values the fields start from; null when founding. */
    readonly guild = input<(GuildEdit & { readonly name: string }) | null>(null);
    /** The request is out: the fields are read-only and the submit button says so. */
    readonly busy = input(false);
    /**
     * api-time's last refusal of what this form sent (null: none). One under
     * a field goes once that field is changed; one beside the button stays until
     * the next send.
     */
    readonly refusal = input<GuildFormRefusal | null>(null);
    /** The player pressed the submit button with every shown field allowed: the whole form, shown or not. */
    readonly submitted = output<GuildFormRequest>();
    readonly cancelled = output<void>();

    private static nextId = 0;
    private readonly instance = GuildFormComponent.nextId++;
    protected readonly ids = {
        name: `pmd-guild-found-name-${this.instance}`,
        nameHint: `pmd-guild-found-name-hint-${this.instance}`,
        nameError: `pmd-guild-found-name-error-${this.instance}`,
        tag: `pmd-guild-found-tag-${this.instance}`,
        tagHint: `pmd-guild-found-tag-hint-${this.instance}`,
        tagError: `pmd-guild-found-tag-error-${this.instance}`,
        joinHint: `pmd-guild-found-join-hint-${this.instance}`,
        group: `pmd-guild-found-${this.instance}-`,
    };
    protected readonly limits = GUILD_LIMITS;

    protected readonly shows = computed(() => ({ name: this.mode() !== 'edit', rest: this.mode() !== 'rename' }));
    protected readonly submitKeys = computed(() => SUBMIT_KEYS[this.mode()]);

    protected readonly name = linkedSignal(() => this.guild()?.name ?? '');
    protected readonly tag = linkedSignal(() => this.guild()?.tag ?? '');
    protected readonly emblem = linkedSignal<GuildEmblem>(() => this.guild()?.emblem ?? DEFAULT_GUILD_EMBLEM);
    protected readonly openToNew = linkedSignal(() => this.guild()?.openToNewPlayers ?? true);
    protected readonly joinFreely = linkedSignal(() => this.guild()?.joinWithoutAsking ?? false);
    /** Not asked when founding (doc 87 §6.5), nor when api-time does not send the setting. */
    protected readonly offersJoinFreely = computed(() => this.mode() === 'edit' && this.guild()?.joinWithoutAsking !== undefined);
    protected readonly keyboard = signal<KeyboardField | null>(null);
    /** A field the player has typed in or tried to send: from then on its refusal shows. */
    private readonly touched = signal<ReadonlySet<KeyboardField>>(new Set());

    private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
    private readonly tagField = viewChild<ElementRef<HTMLInputElement>>('tagField');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;
    /** The refusal the player has since answered by changing its field. */
    private readonly answered = signal<GuildFormRefusal | null>(null);
    private readonly serverRefusal = computed(() => {
        const refusal = this.refusal();
        return refusal !== null && refusal !== this.answered() ? refusal : null;
    });
    protected readonly formRefusal = computed(() => {
        const refusal = this.serverRefusal();
        return refusal !== null && refusal.field === null ? refusal.text : '';
    });

    /** What the guild already has is not checked again: it is not sent (`guildSettingsChange`). */
    private readonly nameCheck = computed<GuildFieldCheck>(() => this.kept(this.name(), this.guild()?.name) ?? checkGuildName(this.name()));
    private readonly tagCheck = computed<GuildFieldCheck>(() => this.kept(this.tag(), this.guild()?.tag) ?? checkGuildTag(this.tag()));
    protected readonly nameRefusal = computed(() => {
        const check = this.nameCheck();
        if (check.ok || !this.touched().has('name')) return this.serverFieldRefusal('name');
        return this.t(GUILD_FIELD_REFUSAL_KEYS[check.reason], { min: GUILD_LIMITS.nameMinChars, max: GUILD_LIMITS.nameMaxChars });
    });
    protected readonly tagRefusal = computed(() => {
        const check = this.tagCheck();
        if (check.ok || !this.touched().has('tag')) return this.serverFieldRefusal('tag');
        return this.t(GUILD_FIELD_REFUSAL_KEYS[check.reason], { min: GUILD_LIMITS.tagMinChars, max: GUILD_LIMITS.tagMaxChars });
    });

    private kept(draft: string, stored: string | undefined): GuildFieldCheck | null {
        return stored !== undefined && draft.trim() === stored ? { ok: true, value: stored } : null;
    }

    private serverFieldRefusal(field: KeyboardField): string {
        const refusal = this.serverRefusal();
        return refusal !== null && refusal.field === field ? refusal.text : '';
    }

    protected readonly previewName = computed(() => {
        const name = this.name().trim() || this.t('story.guild_roll.found.preview-name');
        const tag = this.tag().trim() || '?';
        return this.t('story.guild_roll.guild-label', { name, tag });
    });
    protected readonly previewLabel = computed(() => emblemLabel(this.trans, this.emblem()));
    /** The two colors are under 3:1: the symbol reads as an outline, and the form says so. */
    protected readonly lowPair = computed(() => guildEmblemPairIsLow(this.emblem()));

    /** The four pickers, each tile drawn as the emblem would be with that part. */
    protected readonly pickers = computed<PartPicker[]>(() => {
        const current = this.emblem();
        return [
            {
                part: 'shape',
                legendKey: 'story.guild_roll.found.part.shape',
                options: EMBLEM_PARTS.shapes.map(shape => ({ id: shape, key: EMBLEM_SHAPE_KEYS[shape], emblem: { ...current, shape } })),
            },
            {
                part: 'symbol',
                legendKey: 'story.guild_roll.found.part.symbol',
                options: EMBLEM_PARTS.symbols.map(symbol => ({ id: symbol, key: EMBLEM_SYMBOL_KEYS[symbol], emblem: { ...current, symbol } })),
            },
            {
                part: 'primary',
                legendKey: 'story.guild_roll.found.part.primary',
                options: EMBLEM_PARTS.colors.map(primary => ({ id: primary, key: EMBLEM_COLOR_KEYS[primary], emblem: { ...current, primary } })),
            },
            {
                part: 'secondary',
                legendKey: 'story.guild_roll.found.part.secondary',
                options: EMBLEM_PARTS.colors.map(secondary => ({ id: secondary, key: EMBLEM_COLOR_KEYS[secondary], emblem: { ...current, secondary } })),
            },
        ];
    });

    constructor() {
        // B closes the on-screen keyboard, not the form; the pad's walk stays on its keys.
        effect(() => {
            const keys = this.keys()?.nativeElement;
            if (keys && !this.releaseClaim) {
                this.releaseClaim = this.dialogs.claimInput({ element: keys, cancel: () => this.closeKeyboard() });
            } else if (!keys && this.releaseClaim) {
                this.releaseKeyboardClaim();
            }
        });
        inject(DestroyRef).onDestroy(() => this.releaseKeyboardClaim());
        // A refused name or tag puts focus in its field, as the form's own check does.
        effect(() => {
            const field = this.refusal()?.field ?? null;
            if (field === null) return;
            untracked(() => this.closeKeyboard(false));
            queueMicrotask(() => (field === 'name' ? this.nameField() : this.tagField())?.nativeElement.focus());
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected isPicked(part: PartPicker['part'], id: string): boolean {
        return this.emblem()[part] === id;
    }

    protected pick(part: PartPicker['part'], id: string): void {
        this.emblem.update(emblem => {
            switch (part) {
                case 'shape':
                    return { ...emblem, shape: id as GuildEmblemShape };
                case 'symbol':
                    return { ...emblem, symbol: id as GuildEmblemSymbol };
                case 'primary':
                    return { ...emblem, primary: id as GuildEmblemColor };
                case 'secondary':
                    return { ...emblem, secondary: id as GuildEmblemColor };
            }
        });
    }

    protected toggleOpen(event: Event): void {
        this.openToNew.set((event.target as HTMLInputElement).checked);
    }

    protected toggleJoinFreely(event: Event): void {
        this.joinFreely.set((event.target as HTMLInputElement).checked);
    }

    setField(field: KeyboardField, value: string): void {
        if (field === 'name') this.name.set(value);
        else this.tag.set(value);
        this.touched.update(set => new Set(set).add(field));
        const refusal = this.refusal();
        if (refusal?.field === field) this.answered.set(refusal);
    }

    protected onInput(field: KeyboardField, event: Event): void {
        this.setField(field, (event.target as HTMLInputElement).value);
    }

    /** A on a field (the pad's click) brings up the keys; a mouse or a finger types as usual. */
    protected onFieldClick(field: KeyboardField): void {
        if (this.inputDevice.device() === 'gamepad') this.keyboard.set(field);
    }

    protected toggleKeyboard(field: KeyboardField): void {
        if (this.keyboard() === field) this.closeKeyboard();
        else this.keyboard.set(field);
    }

    protected onSubmit(event?: Event): void {
        event?.preventDefault();
        this.submit();
    }

    /**
     * Send the form, or say why not and put focus in the first field that is
     * refused. A field this mode hides still holds the guild's own value, so
     * it is never the one refused.
     */
    submit(): void {
        if (this.busy()) return;
        this.touched.set(new Set<KeyboardField>(['name', 'tag']));
        const name = this.nameCheck();
        const tag = this.tagCheck();
        if (!name.ok || !tag.ok) {
            this.closeKeyboard(false);
            (name.ok ? this.tagField() : this.nameField())?.nativeElement.focus();
            return;
        }
        this.submitted.emit({
            name: name.value,
            tag: tag.value,
            emblem: this.emblem(),
            openToNewPlayers: this.openToNew(),
            ...(this.offersJoinFreely() ? { joinWithoutAsking: this.joinFreely() } : {}),
        });
    }

    closeKeyboard(refocus = true): void {
        const field = this.keyboard();
        if (field === null) return;
        this.keyboard.set(null);
        this.releaseKeyboardClaim();
        if (refocus) queueMicrotask(() => (field === 'name' ? this.nameField() : this.tagField())?.nativeElement.focus());
    }

    private releaseKeyboardClaim(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }
}
