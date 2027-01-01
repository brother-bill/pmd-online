import { ChangeDetectionStrategy, Component, type ElementRef, computed, effect, inject, input, untracked, viewChildren } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGamepadButton } from '@singularity/ngx-ui';
import { ColosseumHudStore, type ItemTargetView } from '../services/colosseum-hud.store';
import { takeWhenNoDialog } from '../../../core/services/dialog/take-when-no-dialog';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { COLOSSEUM_CONSUMABLES } from '../lib/colosseum-consumables';
import type { ConsumableId } from '../lib/colosseum-types';
import { ItemIconComponent } from '../../../shared/components/item-icon/item-icon.component';
import { keyName, padButtonName } from '../../../shared/lib/controls-labels/controls-labels';
import { colosseumT } from './colosseum-hud.model';

/**
 * Seeds and orbs, solo (doc 64 §4.3 S5): the bout is paused on this panel at
 * a turn boundary; nothing plays until it answers.
 *
 * - **Pouch**: every stack in the run's pouch as a card (the item's own
 *   icon, its name, how many, and what it does), and "Not now".
 * - **Target**: where the token goes. A seed goes on one fighter, a foe's
 *   on the other side and a Heal, Violent or Reviver Seed on the army. An
 *   orb's square centres on the fighter picked, and each card says how many
 *   bodies it would reach from there. The same numbers stand over them on
 *   the field (and an orb's square round the one under the cursor), so two
 *   of a kind are never confused. "Back" returns to the pouch.
 *
 * Every control is a lib button, so the cursor is the shared gold ring for
 * keyboard, pad and pointer alike; the line under the title names the
 * actual keys or pad buttons for the device in use, or what to tap.
 */
@Component({
    selector: 'app-colosseum-item-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, ItemIconComponent],
    host: { '[class.in-sheet]': 'sheet()' },
    template: `
        @if (store.item(); as prompt) {
            <section class="items" data-testid="colosseum-items" role="region" aria-labelledby="colosseum-items-title" [attr.data-phase]="prompt.phase">
                @if (prompt.phase === 'pouch') {
                    <div class="head">
                        <h2 id="colosseum-items-title" class="title">{{ t('story.colosseum.items.title') }}</h2>
                        <span class="lede">{{ when(prompt.turn) }} · {{ t('story.colosseum.items.used', { n: prompt.used, cap: prompt.cap }) }}</span>
                    </div>
                    <p class="keys" data-testid="colosseum-items-keys">{{ keysLine() }}</p>
                    <div class="grid stacks">
                        @for (s of prompt.stacks; track s.item; let i = $index) {
                            <button type="button"
                                #choice
                                libGameBtn variant="card"
                                class="stack"
                                [attr.data-testid]="'colosseum-items-stack-' + i"
                                (click)="pick(s.item)">
                                <span class="row">
                                    <app-item-icon class="icon" [itemId]="s.item" />
                                    <span class="name">{{ name(s.item) }}</span>
                                    <span class="count">{{ t('story.colosseum.items.count', { n: s.count }) }}</span>
                                </span>
                                <span class="sub">{{ text(s.item) }}</span>
                            </button>
                        }
                    </div>
                    <div class="foot">
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-items-cancel" (click)="pick(null)">
                            {{ t('story.colosseum.items.cancel') }}
                        </button>
                    </div>
                } @else {
                    <div class="head">
                        <h2 id="colosseum-items-title" class="title">
                            <app-item-icon class="icon" [itemId]="prompt.item" />
                            {{ t(square(prompt.item) ? 'story.colosseum.items.aimOrb' : 'story.colosseum.items.aimSeed', { item: name(prompt.item) }) }}
                        </h2>
                        <span class="lede">{{ text(prompt.item) }}</span>
                    </div>
                    <p class="keys" data-testid="colosseum-items-keys">{{ keysLine() }}</p>
                    @if (prompt.targets.length === 0) {
                        <p class="lede">{{ t('story.colosseum.items.noTargets') }}</p>
                    }
                    <div class="grid targets">
                        @for (tg of prompt.targets; track tg.id; let i = $index) {
                            <button type="button"
                                #choice
                                libGameBtn variant="card"
                                class="target"
                                [attr.data-testid]="'colosseum-items-target-' + i"
                                (focus)="preview(tg.id)"
                                (mouseenter)="preview(tg.id)"
                                (click)="target(tg.id)">
                                <span class="row">
                                    <span class="num">{{ tg.n ?? i + 1 }}</span>
                                    <span class="name">{{ tg.label }}</span>
                                    @if (tg.reach !== undefined) {
                                        <span class="sub reach">{{ t('story.colosseum.items.reach', { n: tg.reach }) }}</span>
                                    }
                                </span>
                                <span class="hpbar" [class.foe]="foe(prompt.item)" aria-hidden="true"><span class="fill" [style.width.%]="share(tg)"></span></span>
                                <span class="sub">{{ t('common_units.hp', { hp: tg.hp, max: tg.maxHp }) }}</span>
                            </button>
                        }
                    </div>
                    <div class="foot">
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-items-back" (click)="target('back')">
                            {{ t('story.colosseum.items.back') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-items-cancel" (click)="target(null)">
                            {{ t('story.colosseum.items.cancel') }}
                        </button>
                    </div>
                }
            </section>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            /* The hop panel's grid: head and keys over the choices, the
               always-there actions top right, last in the DOM so Tab and
               the arrow walk reach the choices first. */
            .items {
                flex: 1 1 auto;
                min-height: 0;
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-rows: auto auto minmax(0, 1fr);
                grid-template-areas:
                    'head foot'
                    'keys keys'
                    'body body';
                column-gap: 18px;
                row-gap: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .title {
                margin: 0;
                display: flex;
                align-items: center;
                gap: 8px;
                font-weight: normal;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--pmd-gold);
            }
            /* The heading and its lede wrap under each other when the panel
               is narrow (a phone) rather than cutting the lede to an
               ellipsis: it is a sentence the player needs (owner 2026-11-06). */
            .head {
                grid-area: head;
                align-self: center;
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 4px 18px;
                min-width: 0;
            }
            .lede,
            .keys {
                margin: 0;
            }
            .items .lib-game-btn[data-variant='card'] {
                padding: calc(var(--lib-game-ring-clearance) + 4px) 12px;
                gap: 6px;
                min-width: 0;
                text-align: left;
            }
            .items .lib-game-btn[data-variant='secondary'] {
                line-height: 1.15;
                padding: var(--lib-game-ring-clearance) 12px;
            }
            .keys {
                grid-area: keys;
                color: var(--pmd-info, #9fd3ff);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .grid {
                grid-area: body;
                min-height: 0;
                display: grid;
                gap: 8px;
                grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
                align-content: start;
                overflow-y: auto;
                padding: 2px;
            }
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;
                white-space: nowrap;
            }
            .icon {
                flex: none;
                width: 24px;
                height: 24px;
            }
            .num {
                flex: none;
                min-width: 1.4em;
                text-align: center;
                color: #10141f;
                background: #f4f4f4;
                border-radius: 3px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .name {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                min-width: 0;
            }
            .count,
            .reach {
                margin-left: auto;
                color: var(--pmd-gold);
            }
            .sub {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: #c9d4e8;
                white-space: normal;
                min-width: 0;
            }
            .hpbar {
                display: block;
                height: 6px;
                background: #222;
                border: 1px solid #000;
            }
            .hpbar .fill {
                display: block;
                height: 100%;
                background: var(--pmd-ok, #6fd08c);
            }
            .hpbar.foe .fill {
                background: #ff8a7e;
            }
            .foot {
                grid-area: foot;
                align-self: start;
                display: flex;
                gap: 12px;
                justify-content: flex-end;
            }
            /* Under a portrait phone's canvas: one column, the choices scroll
               and the always-there actions stay at the foot. */
            :host(.in-sheet) .items {
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: auto auto minmax(0, 1fr) auto;
                grid-template-areas:
                    'head'
                    'keys'
                    'body'
                    'foot';
            }
            :host(.in-sheet) .keys {
                white-space: normal;
            }
            :host(.in-sheet) .foot {
                flex-wrap: wrap;
                gap: 8px;
            }
            :host(.in-sheet) .foot .lib-game-btn {
                flex: 1 1 auto;
            }
        `,
    ],
})
export class ColosseumItemPanelComponent {
    /** Drawn in a sheet under a portrait phone's canvas (`colosseum-sheet.scss`), not in design space. */
    readonly sheet = input(false);

    protected readonly store = inject(ColosseumHudStore);
    private readonly trans = inject(TranslationService);
    private readonly device = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    protected readonly t = colosseumT(this.trans);

    private readonly choices = viewChildren<ElementRef<HTMLElement>>('choice');

    /** The keys line, for the device in use: the real keys, the real pad buttons, or what to tap. */
    protected readonly keysLine = computed(() => {
        const prompt = this.store.item();
        const pouch = prompt?.phase === 'pouch';
        const device = this.device.device();
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        if (device === 'touch') return this.t(pouch ? 'story.colosseum.items.tapPouch' : 'story.colosseum.items.tapTarget');
        const pad = device === 'gamepad';
        // Named as the pad in hand prints them (a DualSense's "Cross button").
        const family = pad ? this.device.padFamily() : 'xbox';
        const item = pad
            ? padButtonName(this.bindings.buttonsFor(INPUT_ACTIONS.COLOSSEUM_ITEM)[0] ?? LibGamepadButton.LB, t, family)
            : keyName(this.bindings.keysFor(INPUT_ACTIONS.COLOSSEUM_ITEM)[0] ?? 'u', t);
        const names = pad
            ? {
                  move: this.t('story.colosseum.hop.dpad'),
                  confirm: padButtonName(LibGamepadButton.A, t, family),
                  back: padButtonName(LibGamepadButton.B, t, family),
                  item,
              }
            : { move: this.t('story.colosseum.hop.arrows'), confirm: keyName('enter', t), back: keyName('escape', t), item };
        return this.t(pouch ? 'story.colosseum.items.keysPouch' : 'story.colosseum.items.keysTarget', names);
    });

    constructor() {
        // A new prompt: mark its targets on the field, the first one under the cursor.
        let lastKey = '';
        effect(() => {
            const prompt = this.store.item();
            const key = this.promptKey();
            if (key === lastKey) return;
            lastKey = key;
            untracked(() => {
                if (prompt?.phase === 'target') this.preview(prompt.targets[0]?.id ?? null);
                else this.store.act()?.itemPreview([], null);
            });
        });
        // ...and the cursor goes to its first choice.
        takeWhenNoDialog(
            () => {
                const key = this.promptKey();
                if (!key) return null;
                return this.choices().length > 0 ? [key] : undefined;
            },
            () => this.choices()[0]?.nativeElement.focus({ preventScroll: true }),
        );
    }

    private promptKey(): string {
        const prompt = this.store.item();
        return prompt ? `${prompt.phase}:${prompt.turn}:${prompt.phase === 'target' ? prompt.item : ''}` : '';
    }

    protected name(item: ConsumableId): string {
        return this.t(COLOSSEUM_CONSUMABLES[item].name);
    }

    protected text(item: ConsumableId): string {
        const def = COLOSSEUM_CONSUMABLES[item];
        return this.t(def.text, def.params);
    }

    protected square(item: ConsumableId): boolean {
        return COLOSSEUM_CONSUMABLES[item].area === 'square';
    }

    protected foe(item: ConsumableId): boolean {
        return COLOSSEUM_CONSUMABLES[item].aim === 'foe';
    }

    /** The bell, or the boundary before turn n. */
    protected when(turn: number): string {
        return turn === 0 ? this.t('story.colosseum.items.atBell') : this.t('story.colosseum.items.atTurn', { n: turn });
    }

    protected share(f: ItemTargetView): number {
        return f.maxHp > 0 ? Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100)) : 0;
    }

    /** Mark every target on the field, `id` apart (the scene adds an orb's square round it). */
    protected preview(id: string | null): void {
        const prompt = this.store.item();
        if (prompt?.phase !== 'target') return;
        this.store.act()?.itemPreview(
            prompt.targets.map((tg, i) => ({ id: tg.id, n: tg.n ?? i + 1 })),
            id,
        );
    }

    protected pick(item: ConsumableId | null): void {
        this.store.act()?.itemPick(item);
    }

    protected target(choice: string | 'back' | null): void {
        this.store.act()?.itemTarget(choice);
    }
}
