import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { Listbox, Option } from '@angular/aria/listbox';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CAFE_LIMITS, type CafeSettings } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { getDish } from '../../../../../shared/config/cafe/recipes.config';
import { ZOSMA_CAFE_THEMES, zosmaCafeTheme } from '../../../config/zosma-cafe.config';
import { cafeSettingsProblem } from '../../../lib/kitchen/zosma-cafe';
import { RestaurantSignFieldComponent } from '../../sign/restaurant-sign-field.component';
import { bridgeListboxPad } from './listbox-pad-bridge';

/** A crew change the head chef asked for: take a visitor who asked, or take a cook off. */
export interface ChefPanelCrewEvent {
    action: 'accept' | 'remove';
    peer: string;
}

/**
 * The head chef's side of the counter (doc 75 §2.3, §2.4).
 *
 * - **Name**: the café's own Sign field (`RestaurantSignFieldComponent`), the
 *   one name a player has (`cafeName`): hanging it saves it and puts it up.
 *   Empty is the theme's default name.
 * - **Menu**: an Angular Aria listbox, multiple choice, explicit selection
 *   (Space or Enter, a click, or the pad's A toggles a dish), with
 *   `BALANCE.restaurantLobby`'s 3 to 5 dishes from those this save has
 *   unlocked. At the limit the rest go soft-disabled (still focusable, so
 *   a screen reader reads why), and the count is said in words.
 * - **Theme**: a single-choice listbox of the themes this save owns.
 * - Menu and theme go up together with "Put up this menu", which also keeps
 *   them as the player's preset; **Open / Closed** goes up at once.
 * - **Crew**: who asked to cook (Accept) and the cooks (Remove).
 *
 * Every row is a native control or a listbox option, so Tab, the pad's walk
 * and a tap reach each one; the listboxes leave at either end by pad
 * (`bridgeListboxPad`).
 */
@Component({
    selector: 'app-zosma-cafe-chef-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Listbox, Option, RestaurantSignFieldComponent],
    template: `
        <h3 class="heading">{{ t('story.zosma.cafe.chef.heading') }}</h3>

        <div class="row">
            <span class="state">{{ t(settings().open === 1 ? 'story.zosma.cafe.chef.isOpen' : 'story.zosma.cafe.chef.isClosed') }}</span>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="small"
                [attr.aria-pressed]="settings().open === 1"
                [attr.aria-disabled]="!canOpen() || null"
                [attr.aria-describedby]="canOpen() ? null : menuNoteId"
                (click)="toggleOpen()">
                {{ t('story.zosma.cafe.chef.openToggle') }}
            </button>
        </div>

        <app-restaurant-sign-field
            [name]="presetName()"
            [hint]="t('story.zosma.cafe.chef.nameHint')"
            [announce]="true"
            (commit)="rename.emit($event)" />

        <h4 class="sub" [id]="menuHeadingId">{{ t('story.zosma.cafe.chef.menu') }}</h4>
        <p class="note" [id]="menuNoteId" aria-live="polite">{{ menuNote() }}</p>
        <ul
            #menuList
            class="list"
            ngListbox
            data-pmd-arrow-owner
            [multi]="true"
            [softDisabled]="true"
            focusMode="roving"
            selectionMode="explicit"
            [attr.aria-labelledby]="menuHeadingId"
            [attr.aria-describedby]="menuNoteId"
            [(values)]="menuDraft">
            @for (dish of dishes(); track dish.id) {
                <li
                    class="option"
                    ngOption
                    #opt="ngOption"
                    [value]="dish.id"
                    [label]="dish.name"
                    [disabled]="atMax() && !menuDraft().includes(dish.id)"
                    [attr.data-value]="dish.id">
                    <span class="mark" aria-hidden="true">{{ opt.selected() ? '✓' : '○' }}</span>
                    {{ dish.name }}
                </li>
            }
        </ul>

        <h4 class="sub" [id]="themeHeadingId">{{ t('story.zosma.cafe.chef.theme') }}</h4>
        <ul
            #themeList
            class="list"
            ngListbox
            data-pmd-arrow-owner
            focusMode="roving"
            selectionMode="follow"
            [attr.aria-labelledby]="themeHeadingId"
            [(values)]="themeDraft">
            @for (theme of themes(); track theme.id) {
                <li class="option" ngOption #topt="ngOption" [value]="theme.id" [label]="theme.name" [attr.data-value]="theme.id">
                    <span class="mark" aria-hidden="true">{{ topt.selected() ? '▶' : '·' }}</span>
                    <span>
                        {{ theme.name }}
                        <span class="look">{{ theme.look }}</span>
                    </span>
                </li>
            }
        </ul>

        <button
            type="button"
            libGameBtn
            class="save"
            [attr.aria-disabled]="!canSave() || null"
            [attr.aria-describedby]="menuNoteId"
            (click)="save()">
            {{ t('story.zosma.cafe.chef.save') }}
        </button>

        <h4 class="sub">{{ t('story.zosma.cafe.chef.crew', { n: crew().length, max: crewMax }) }}</h4>
        @if (cooks().length === 0 && requests().length === 0) {
            <p class="note">{{ t('story.zosma.cafe.chef.noCrew') }}</p>
        }
        <ul class="people">
            @for (peer of cooks(); track peer) {
                <li class="person">
                    <span>{{ t('story.zosma.cafe.chef.cook', { name: aliasOf()(peer) }) }}</span>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="small"
                        [attr.aria-label]="t('story.zosma.cafe.chef.removeAria', { name: aliasOf()(peer) })"
                        (click)="crewChange.emit({ action: 'remove', peer })">
                        {{ t('story.zosma.cafe.chef.remove') }}
                    </button>
                </li>
            }
            @for (peer of requests(); track peer) {
                <li class="person">
                    <span>{{ t('story.zosma.cafe.chef.asks', { name: aliasOf()(peer) }) }}</span>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="small"
                        [attr.aria-label]="t('story.zosma.cafe.chef.acceptAria', { name: aliasOf()(peer) })"
                        [attr.aria-disabled]="crewFull() || null"
                        (click)="acceptCook(peer)">
                        {{ t('story.zosma.cafe.chef.accept') }}
                    </button>
                </li>
            }
        </ul>
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .heading {
                margin: 8px 0 4px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.4;
                color: var(--pmd-gold);
            }
            .sub {
                margin: 8px 0 2px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.4;
                color: var(--pmd-gold);
            }
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 6px;
            }
            .state,
            .note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .list,
            .people {
                list-style: none;
                margin: 0 0 6px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            .option {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 32px;
                padding: 2px 8px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
                cursor: pointer;
            }
            .option[aria-disabled='true'] {
                opacity: 0.55;
            }
            .mark {
                width: 1em;
                color: var(--pmd-gold);
            }
            .look {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), 0.6875rem);
                line-height: 1.4;
                opacity: 0.85;
            }
            .person {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), 0.6875rem);
                padding: 6px 10px;
                min-height: 32px;
            }
            button[aria-disabled='true'] {
                opacity: 0.5;
                cursor: default;
            }
        `,
    ],
})
export class ZosmaCafeChefPanelComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);

    /** The café's settings as the relay has them now. */
    readonly settings = input.required<CafeSettings>();
    /** The dishes this save has unlocked (`unlockedDishes`): what the menu may hold. */
    readonly unlocked = input.required<readonly string[]>();
    /** The theme ids this save owns (`ownedZosmaThemes`). */
    readonly ownedThemes = input.required<readonly string[]>();
    /** This player's saved café name (`cafeName`), `null` for the theme's default. */
    readonly presetName = input<string | null>(null);
    /** The crew's peer ids, the head chef included. */
    readonly crew = input.required<readonly string[]>();
    /** Who asked to cook (`requests`, the head chef's copy only). */
    readonly requests = input<readonly string[]>([]);
    readonly self = input.required<string>();
    readonly aliasOf = input.required<(peer: string) => string>();

    /** Put these settings up (`setSettings`), and keep their menu and theme as the preset. */
    readonly apply = output<CafeSettings>();
    /** Hang a new name: `''` for the theme's default. */
    readonly rename = output<string>();
    readonly crewChange = output<ChefPanelCrewEvent>();

    private static nextId = 0;
    private readonly uid = ZosmaCafeChefPanelComponent.nextId++;
    protected readonly menuHeadingId = `zosma-cafe-menu-${this.uid}`;
    protected readonly menuNoteId = `zosma-cafe-menu-note-${this.uid}`;
    protected readonly themeHeadingId = `zosma-cafe-theme-${this.uid}`;
    protected readonly crewMax = CAFE_LIMITS.crewMax;
    private readonly menuMin = BALANCE.restaurantLobby.menuMin;
    private readonly menuMax = BALANCE.restaurantLobby.menuMax;

    /** The café's menu and theme as one value, so a frame that changes neither changes nothing. */
    private readonly settingsKey = computed(() => {
        const { menu, theme } = this.settings();
        return `${menu.join(',')}|${theme}|${this.unlocked().join(',')}`;
    });
    protected readonly menuDraft = signal<string[]>([]);
    protected readonly themeDraft = signal<string[]>([]);

    protected readonly dishes = computed(() =>
        this.unlocked().flatMap(id => {
            const dish = getDish(id);
            return dish ? [{ id, name: this.t(dish.nameKey) }] : [];
        }),
    );
    protected readonly themes = computed(() =>
        ZOSMA_CAFE_THEMES.filter(theme => this.ownedThemes().includes(theme.id)).map(theme => ({
            id: theme.id,
            name: this.t(theme.nameKey),
            look: this.t(theme.lookKey),
        })),
    );
    protected readonly atMax = computed(() => this.menuDraft().length >= this.menuMax);
    protected readonly cooks = computed(() => this.crew().filter(peer => peer !== this.self()));
    protected readonly crewFull = computed(() => this.crew().length >= CAFE_LIMITS.crewMax);

    /** The settings the drafts would put up. */
    private readonly drafted = computed<CafeSettings>(() => ({
        ...this.settings(),
        menu: [...this.menuDraft()],
        theme: this.themeDraft()[0] ?? this.settings().theme,
    }));
    protected readonly canSave = computed(() => {
        const drafted = this.drafted();
        const now = this.settings();
        const changed = drafted.theme !== now.theme || drafted.menu.join() !== now.menu.join();
        return changed && cafeSettingsProblem(drafted) === null;
    });
    /** Opening needs a menu a service can cook; closing never waits. */
    protected readonly canOpen = computed(
        () => this.settings().open === 1 || cafeSettingsProblem({ ...this.settings(), open: 1 }) === null,
    );
    protected readonly menuNote = computed(() => {
        const n = this.menuDraft().length;
        const range = { n, min: this.menuMin, max: this.menuMax };
        if (n < this.menuMin) return this.t('story.zosma.cafe.chef.menuTooFew', range);
        if (n >= this.menuMax) return this.t('story.zosma.cafe.chef.menuFull', range);
        return this.t('story.zosma.cafe.chef.menuCount', range);
    });

    private readonly menuList = viewChild<ElementRef<HTMLElement>>('menuList');
    private readonly themeList = viewChild<ElementRef<HTMLElement>>('themeList');

    constructor() {
        // The drafts follow the café's menu and theme when THEY change (on
        // walking up, and after "Put up this menu" comes back). Keyed on
        // their values: every relay frame is a whole new state object, and
        // an order arriving must not wipe a menu the chef is picking.
        effect(() => {
            this.settingsKey();
            untracked(() => {
                const settings = this.settings();
                const unlocked = this.unlocked();
                this.menuDraft.set(settings.menu.filter(dish => unlocked.includes(dish)));
                this.themeDraft.set([this.ownedThemes().includes(settings.theme) ? settings.theme : zosmaCafeTheme(undefined).id]);
            });
        });
        let unbridge: (() => void)[] = [];
        effect(() => {
            for (const undo of unbridge) undo();
            const walk = (direction: 1 | -1): void => this.dialogs.walkFocus(direction);
            const menu = this.menuList()?.nativeElement;
            const theme = this.themeList()?.nativeElement;
            unbridge = [
                ...(menu ? [bridgeListboxPad(menu, walk, dish => this.toggleDish(dish))] : []),
                ...(theme ? [bridgeListboxPad(theme, walk)] : []),
            ];
        });
        inject(DestroyRef).onDestroy(() => {
            for (const undo of unbridge) undo();
        });
    }

    /** The pad's A on a dish (`bridgeListboxPad`): add or take off, within the menu's size. */
    private toggleDish(dish: string): void {
        this.menuDraft.update(menu => {
            if (menu.includes(dish)) return menu.filter(id => id !== dish);
            return menu.length < this.menuMax ? [...menu, dish] : menu;
        });
    }

    protected save(): void {
        if (this.canSave()) this.apply.emit(this.drafted());
    }

    protected toggleOpen(): void {
        if (!this.canOpen()) return;
        this.apply.emit({ ...this.settings(), open: this.settings().open === 1 ? 0 : 1 });
    }

    protected acceptCook(peer: string): void {
        if (!this.crewFull()) this.crewChange.emit({ action: 'accept', peer });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
