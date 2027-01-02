import { localizeMissionClient } from '../../../lib/rescue-code/rescue-code-client';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { missionVariantOf, type Mission, type MissionVariant } from '@singularity/pmd-contracts';
import { getCraftRecipe } from '../../../../../shared/config/craft-recipes.config';
import { craftOutputName } from '../../../../../shared/lib/craft-resolver/craft-output-name';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemMentionComponent } from '../../../../../shared/components/item-icon/item-mention.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { FusionLost, HandLost } from '../../../../../core/services/save/collapse-hands';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { itemSentence, type ItemSentence } from '../../../../../shared/lib/items/item-sentence';
import {
    STORAGE_COUNTER_KEYS,
    STORAGE_POOLS,
    storagePoolFor,
    type StorageUsage,
} from '../../../../../shared/lib/items/storage-pools';

/**
 * One-line credit for a mission completed during the run, as an i18n key and
 * its params: the dialog resolves it at render time, in the player's language.
 */
export interface MissionCredit {
    key: string;
    params: Record<string, string>;
}

/** Each mission type's credit line; anything else reads "Mission complete". */
const MISSION_CREDIT_KEYS: Partial<Record<Mission['type'], string>> = {
    rescue: 'story.results.mission.rescue',
    'defeat-outlaw': 'story.results.mission.defeat-outlaw',
    'find-item': 'story.results.mission.find-item',
    'deliver-item': 'story.results.mission.deliver-item',
    escort: 'story.results.mission.escort',
};

/** Each special job's credit line (#7152), in place of its base type's. */
const VARIANT_CREDIT_KEYS: Readonly<Record<MissionVariant, string>> = {
    'bodyguard': 'story.results.mission.bodyguard',
    'treasure-hunt': 'story.results.mission.treasure-hunt',
    'thief': 'story.results.mission.thief',
    'monster-house': 'story.results.mission.monster-house',
    'impostor': 'story.results.mission.impostor',
};

export function missionResultLabel(mission: Mission): MissionCredit {
    const variant = missionVariantOf(mission);
    return {
        key: variant ? VARIANT_CREDIT_KEYS[variant] : (MISSION_CREDIT_KEYS[mission.type] ?? 'story.results.mission.other'),
        params: { target: mission.target ?? '', client: mission.client },
    };
}

export interface ExpeditionResultsData {
    dungeonName: string;
    outcome: 'clear' | 'collapse' | 'sos';
    /**
     * A story clear's own heading and subheading (i18n keys), in place of
     * "Dungeon cleared!" (owner playtest 2026-11-29: the Act 4 farewell is
     * not a "Dungeon cleared!" moment). A clear only.
     */
    headingKey?: string;
    subheadingKey?: string;
    firstClear: boolean;
    /** Every Poké banked on this exit, the story reward included. */
    moneyEarned: number;
    /**
     * The boss's story reward inside `moneyEarned`, paid on the save's first
     * clear only (owner 2026-12-06): its own line, marked as the first
     * clear's. Absent on a later clear.
     */
    storyReward?: number;
    rpEarned: number;
    clearItem?: { itemId: string; qty: number };
    /** Repeatable boss-defeat drop (doc 03 §1) — paid on every clear. */
    bossDrop?: { itemId: string; qty: number };
    /** The boss's own forme item, the first one this player got (doc 109 §3), and whose it is. */
    formeItem?: { itemId: string; species: string };
    /**
     * The biome haul (doc 53 §2.1): crafting materials themed on the
     * dungeon, paid on every clear except the Pit's.
     */
    haul?: { itemId: string; qty: number }[];
    /** A recipe learned before the recap opened, never a bag item. */
    haulScroll?: string;
    moneyLost: number;
    /** Carried loot merged into the home bag on this exit. */
    lootBanked: { itemId: string; qty: number }[];
    /** Loot the bag had no room for — waiting in storage instead. */
    lootStored?: { itemId: string; qty: number }[];
    /**
     * Loot neither the bag nor storage would take (owner, 2026-09-12).
     * Nothing is destroyed: it is owed, and the square asks whether to make
     * room for it or leave it behind.
     */
    lootOwed?: { itemId: string; qty: number }[];
    /** Total item count lost to the collapse penalty. */
    lootLostQty: number;
    /**
     * The collapse cut took a carried Egg (doc 91 §2.4, owner's Q1 answer B):
     * counted in `lootLostQty` like any item, and named on a line of its own,
     * since the player walked it.
     */
    eggLost?: boolean;
    /**
     * Each held item the collapse took, and who held it (`collapse-hands.ts`).
     * Not in `lootLostQty`, which is the bag's.
     */
    heldLost?: readonly HandLost[];
    /** Fusions that ended because the collapse took the tool (doc 113 §4). */
    fusionsEnded?: readonly FusionLost[];
    /**
     * Thievery (doc 30 §1.3): Poké value walked off with from a dungeon
     * Kecleon shop, and the rank points the guild docked for it.
     */
    stolenValue?: number;
    rpLost?: number;
    /** Floors the run's shortcuts skipped (doc 105 §8). Absent or 0 = no line. */
    floorsSkipped?: number;
    /** Player-rescue completions get their own credit line. */
    rescuesCompleted: number;
    /** Labels of missions completed this run (rewards wait at the board). */
    missionsCompleted: MissionCredit[];
    /** How the dungeon was cleared: the party, stats and held items.
     *  boostedKeys marks stats enhanced by vitamins/held items (rendered
     *  highlighted). */
    party?: {
        species: string;
        /** Its roster id, for a member of this player's own. */
        rosterId?: string;
        /** What the team calls it: its nickname, else the species. Absent = the species. */
        name?: string;
        level: number;
        hp: number;
        maxHp: number;
        heldItem: string | null;
        stats: { atk: number; spAtk: number; def: number; spDef: number; speed: number };
        boostedKeys: string[];
    }[];
    /** The list of who can be registered opens next (`RegisterListService`): the button says so. */
    registerNext?: Signal<boolean>;
}

/**
 * End-of-run credits, shown in the DUNGEON scene before the hub transition
 * so it never races the hub-entry dialog queue (expedition board, story
 * cutscenes). Pure recap — every reward listed here was already granted.
 */
@Component({
    selector: 'app-expedition-results-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, ItemMentionComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.results.label')">
            <h2 class="title" pmdDialogHeader>{{ heading }}</h2>
            <p class="subtitle" pmdDialogHeader>{{ subheading }}</p>
            <ul class="lines">
                @if (otherMoney > 0) {
                <li>{{ t('story.results.money-earned', { amount: otherMoney }) }}</li>
                }
                @if ((data.storyReward ?? 0) > 0) {
                <li>{{ t('story.results.boss-reward', { amount: data.storyReward ?? 0 }) }}</li>
                }
                @if (data.rpEarned > 0) {
                <li>{{ t('story.results.rp-earned', { amount: data.rpEarned }) }}</li>
                }
                @if (data.clearItem; as item) {
                @let line = itemLine('story.results.first-clear', item.qty);
                <li>{{ line.before }}<app-item-mention [itemId]="item.itemId">{{ itemName(item.itemId) }}{{ line.after }}</app-item-mention></li>
                }
                @if (data.bossDrop; as drop) {
                @let line = itemLine('story.results.boss-drop', drop.qty);
                <li>{{ line.before }}<app-item-mention [itemId]="drop.itemId">{{ itemName(drop.itemId) }}{{ line.after }}</app-item-mention></li>
                }
                @if (data.formeItem; as treasure) {
                @let line = itemLine('story.results.forme-item', 1, { species: treasure.species });
                <li>{{ line.before }}<app-item-mention [itemId]="treasure.itemId">{{ itemName(treasure.itemId) }}{{ line.after }}</app-item-mention></li>
                }
                @if ((data.haul ?? []).length > 0) {
                <li>
                    {{ t('story.results.materials') }}
                    @for (entry of data.haul ?? []; track entry.itemId; let last = $last) {
                    <app-item-mention [itemId]="entry.itemId">{{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {,}</app-item-mention>&ngsp;
                    }
                </li>
                }
                @if (data.haulScroll; as recipeId) {
                @let line = learnedLine();
                <li>{{ line.before }}<app-item-mention [itemId]="recipeItem(recipeId)">{{ recipeName(recipeId) }}{{ line.after }}</app-item-mention></li>
                }
                @if (data.moneyLost > 0) {
                <li class="loss">{{ t('story.results.money-lost', { amount: data.moneyLost }) }}</li>
                }
                @if (data.lootLostQty > 0) {
                <li class="loss">{{ t('story.results.items-lost', { count: data.lootLostQty }) }}</li>
                }
                @if (data.eggLost) {
                <li class="loss">{{ t('story.results.egg-lost') }}</li>
                }
                @for (hand of data.heldLost ?? []; track $index) {
                @let line = itemLine(hand.name ? 'story.results.held-lost' : 'story.results.held-lost-unnamed', 1, { name: hand.name ?? '' });
                <li class="loss">{{ line.before }}<app-item-mention [itemId]="hand.itemId">{{ itemName(hand.itemId) }}{{ line.after }}</app-item-mention></li>
                }
                @for (pair of data.fusionsEnded ?? []; track $index) {
                <li class="loss">{{ t('story.results.fusion-ended', { item: itemName(pair.itemId), name: pair.name, partner: pair.partner }) }}</li>
                }
                @if ((data.stolenValue ?? 0) > 0) {
                <li class="loss">
                    @if ((data.rpLost ?? 0) > 0) {
                    {{ t('story.results.stolen-docked', { amount: data.stolenValue ?? 0, rp: data.rpLost ?? 0 }) }}
                    } @else {
                    {{ t('story.results.stolen', { amount: data.stolenValue ?? 0 }) }}
                    }
                </li>
                }
                @if (data.lootBanked.length > 0) {
                <li>
                    {{ t('story.results.brought-home') }}
                    @for (entry of data.lootBanked; track entry.itemId; let last = $last) {
                    <app-item-mention [itemId]="entry.itemId">{{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {,}</app-item-mention>&ngsp;
                    }
                </li>
                }
                @if ((data.lootStored ?? []).length > 0) {
                <li class="stored">
                    {{ t('story.results.lootStored') }}
                    @for (entry of data.lootStored ?? []; track entry.itemId; let last = $last) {
                    <app-item-mention [itemId]="entry.itemId">{{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {,}</app-item-mention>&ngsp;
                    }
                    <!-- The limit (doc 57) each stored item now counts
                         toward, read after it landed. -->
                    @for (limit of storedLimits(); track limit.pool) {
                    <span class="limit" [attr.data-pool]="limit.pool">
                        <span aria-hidden="true">{{ limit.label }}</span>
                        <span class="sr-only">{{ limit.aria }}</span>
                    </span>
                    }
                </li>
                }
                @if ((data.lootOwed ?? []).length > 0) {
                <li class="owed">
                    {{ t('story.results.lootOwed') }}
                    @for (entry of data.lootOwed ?? []; track entry.itemId; let last = $last) {
                    <app-item-mention [itemId]="entry.itemId">{{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {,}</app-item-mention>&ngsp;
                    }
                </li>
                }
                @if (data.outcome === 'sos') {
                <li>{{ t('story.results.sos-waiting') }}</li>
                }
                @for (line of data.missionsCompleted; track $index) {
                <li>{{ t('story.results.mission-done', { mission: missionLine(line) }) }}</li>
                }
                @if (data.rescuesCompleted > 0) {
                <li>{{ t('story.results.rescues', { count: data.rescuesCompleted }) }}</li>
                }
                @if ((data.floorsSkipped ?? 0) > 0) {
                <li>{{ t('story.results.floors-skipped', { count: data.floorsSkipped ?? 0 }) }}</li>
                }
            </ul>
            @if (data.party && data.party.length > 0) {
            <div class="party">
                <h3 class="party-title">{{ t('story.results.team') }}</h3>
                @for (member of data.party; track member.species) {
                <div class="member">
                    <span class="member-name">
                        {{ member.name ?? member.species }} <small>{{ t('common_units.level', { level: member.level }) }}</small>
                        <small class="member-hp">{{ t('common_units.hp', { hp: member.hp, max: member.maxHp }) }}</small>
                    </span>
                    <span class="member-stats">
                        <span [class.boosted]="member.boostedKeys.includes('atk')">{{ t('story.results.stat.atk') }} {{ member.stats.atk }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('spAtk')">{{ t('story.results.stat.spAtk') }} {{ member.stats.spAtk }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('def')">{{ t('story.results.stat.def') }} {{ member.stats.def }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('spDef')">{{ t('story.results.stat.spDef') }} {{ member.stats.spDef }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('speed')">{{ t('story.results.stat.speed') }} {{ member.stats.speed }}</span>
                    </span>
                    @if (member.heldItem) {
                    <span class="member-item">🎒 <app-item-mention [itemId]="member.heldItem">{{ itemName(member.heldItem) }}</app-item-mention></span>
                    }
                </div>
                }
                <small class="boost-hint"><span class="boosted">{{ t('story.results.boost-gold') }}</span> {{ t('story.results.boost-hint') }}</small>
            </div>
            }
            <button type="button" class="action" pmdDialogFooter (click)="dialogRef.close()">
                {{ t(data.registerNext?.() ? 'story.results.register-next' : 'story.results.return') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0;
            }

            .subtitle {
                margin: 2px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .lines {
                list-style: none;
                margin: 0 0 12px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 5px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .loss {
                color: #ff8a80;
            }

            .limit {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .party {
                margin-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                padding-top: 8px;
            }

            .party-title {
                margin: 0 0 6px;
                font-size: 13px;
                opacity: 0.85;
            }

            .member {
                display: flex;
                flex-direction: column;
                gap: 2px;
                padding: 5px 0;
            }

            .member-name {
                font-size: 13px;
            }

            .member-hp {
                opacity: 0.7;
                margin-left: 6px;
            }

            .member-stats {
                display: flex;
                gap: 10px;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.9;
                flex-wrap: wrap;
            }

            .boosted {
                color: var(--pmd-gold-bright);
                text-shadow: 0 0 5px rgba(255, 213, 79, 0.4);
            }

            .member-item {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.85;
            }

            .boost-hint {
                display: block;
                margin-top: 4px;
                opacity: 0.6;
                font-size: max(var(--ui-text-floor, 0px), 10px);
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid var(--pmd-gold-bright);
                border-radius: 4px;
                color: var(--pmd-gold-bright);
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px 12px;
                cursor: pointer;
                align-self: flex-end;
                display: block;
                margin-left: auto;
            }
        `,
    ],
})
export class ExpeditionResultsDialogComponent {
    protected readonly t = injectText();
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<ExpeditionResultsData>(DIALOG_DATA);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    /** The Poké banked besides the boss's story reward, which has its own line. */
    protected readonly otherMoney = Math.max(0, this.data.moneyEarned - (this.data.storyReward ?? 0));

    /** Every limit as it stands now the haul has landed; null until read. */
    private readonly usage = signal<StorageUsage | null>(null);

    /**
     * The limits the stored loot went to, in counter order — each of them
     * when the overspill mixed a berry, a chair and a plank. Nothing until the usage is read,
     * and nothing when the bag took everything.
     */
    protected readonly storedLimits = computed(() => {
        const usage = this.usage();
        if (!usage) return [];
        const pools = new Set((this.data.lootStored ?? []).map(entry => storagePoolFor(entry.itemId)));
        return STORAGE_POOLS.filter(pool => pools.has(pool)).map(pool => {
            const params = { used: usage[pool].used, max: usage[pool].cap };
            return {
                pool,
                label: this.t(STORAGE_COUNTER_KEYS[pool].label, params),
                aria: this.t(STORAGE_COUNTER_KEYS[pool].aria, params),
            };
        });
    });

    constructor() {
        // The scene banks the haul before it opens this dialog, so the
        // numbers read here already count what was sent to storage.
        if ((this.data.lootStored ?? []).length > 0) {
            this.save
                .getStorageUsage()
                .then(usage => this.usage.set(usage))
                .catch(this.crashReports.reportRejection('ExpeditionResultsDialogComponent.storageUsage'));
        }
    }

    /** A mission credit in the player's language, its client included (rescue codes store English). */
    protected missionLine(line: MissionCredit): string {
        const client = line.params['client'];
        const params = client ? { ...line.params, client: localizeMissionClient(client, (k, p) => this.t(k, p)) } : line.params;
        return this.t(line.key, params);
    }

    protected get heading(): string {
        switch (this.data.outcome) {
            case 'clear':
                if (this.data.headingKey) return this.t(this.data.headingKey);
                return this.t(this.data.firstClear ? 'story.results.heading.cleared-first' : 'story.results.heading.cleared');
            case 'sos':
                return this.t('story.results.heading.sos');
            default:
                return this.t('story.results.heading.defeated');
        }
    }

    protected get subheading(): string {
        switch (this.data.outcome) {
            case 'clear':
                if (this.data.subheadingKey) return this.t(this.data.subheadingKey, { dungeon: this.data.dungeonName });
                return this.t('story.results.subheading.cleared', { dungeon: this.data.dungeonName });
            case 'sos':
                return this.t('story.results.subheading.sos', { dungeon: this.data.dungeonName });
            default:
                return this.t('story.results.subheading.defeated', { dungeon: this.data.dungeonName });
        }
    }

    /** The line a learned recipe is announced on, cut around what it makes. */
    protected learnedLine(): ItemSentence {
        return itemSentence('story.crafting.haul.learned', {}, (k, params) => this.t(k, params), 'name');
    }

    /** What a recipe makes, for its picture; an accessory has none in a bag, so it draws none. */
    protected recipeItem(recipeId: string): string {
        return getCraftRecipe(recipeId)?.output.id ?? recipeId;
    }

    protected recipeName(recipeId: string): string {
        return craftOutputName(recipeId, (key, params) => this.t(key, params));
    }

    /** A one-item line, cut around the item so its icon sits beside its name. */
    protected itemLine(key: string, qty: number, more: Record<string, string> = {}): ItemSentence {
        return itemSentence(key, { qty, ...more }, (k, params) => this.t(k, params));
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }
}
