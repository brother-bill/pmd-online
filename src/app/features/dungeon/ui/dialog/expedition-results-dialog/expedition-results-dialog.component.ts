import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import type { Mission } from '@singularity/pmd-contracts';
import { getCraftRecipe } from '../../../../../shared/config/craft-recipes.config';
import { wardrobeKey } from '../../../../../shared/config/accessories.config';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import {
    STORAGE_POOLS,
    storagePoolFor,
    type StoragePool,
    type StorageUsage,
} from '../../../../../shared/lib/items/storage-pools';

/** Each limit's counter keys: the short form shown, and the sentence read out. */
const LIMIT_KEYS: Readonly<Record<StoragePool, { label: string; aria: string }>> = {
    kangaskhan: { label: 'capacity.kangaskhan', aria: 'capacity.aria.kangaskhan' },
    home: { label: 'capacity.home', aria: 'capacity.aria.home' },
};

/** One-line credit for a mission completed during the run. */
export function missionResultLabel(mission: Mission): string {
    switch (mission.type) {
        case 'rescue':
            return `Rescued ${mission.target} for ${mission.client}`;
        case 'defeat-outlaw':
            return `Defeated the outlaw ${mission.target}`;
        case 'find-item':
            return `Found ${mission.client}'s ${mission.target}`;
        case 'deliver-item':
            return `Delivered a ${mission.target} to ${mission.client}`;
        case 'escort':
            return `Escorted ${mission.client} safely`;
        default:
            return 'Mission complete';
    }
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
    moneyEarned: number;
    rpEarned: number;
    clearItem?: { itemId: string; qty: number };
    /** Repeatable boss-defeat drop (doc 03 §1) — paid on every clear. */
    bossDrop?: { itemId: string; qty: number };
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
     * Thievery (doc 30 §1.3): Poké value walked off with from a dungeon
     * Kecleon shop, and the rank points the guild docked for it.
     */
    stolenValue?: number;
    rpLost?: number;
    /** Player-rescue completions get their own credit line. */
    rescuesCompleted: number;
    /** Labels of missions completed this run (rewards wait at the board). */
    missionsCompleted: string[];
    /** How the dungeon was cleared: the party, stats and held items.
     *  boostedKeys marks stats enhanced by vitamins/held items (rendered
     *  highlighted). */
    party?: {
        species: string;
        level: number;
        hp: number;
        maxHp: number;
        heldItem: string | null;
        stats: { atk: number; spAtk: number; def: number; spDef: number; speed: number };
        boostedKeys: string[];
    }[];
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
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Expedition results">
            <h2 class="title" pmdDialogHeader>{{ heading }}</h2>
            <p class="subtitle" pmdDialogHeader>{{ subheading }}</p>
            <ul class="lines">
                @if (data.moneyEarned > 0) {
                <li>💰 Earned {{ data.moneyEarned }} Poké</li>
                }
                @if (data.rpEarned > 0) {
                <li>⭐ Earned {{ data.rpEarned }} Rescue Points</li>
                }
                @if (data.clearItem; as item) {
                <li>🎁 First-clear reward: {{ itemName(item.itemId) }} ×{{ item.qty }}</li>
                }
                @if (data.bossDrop; as drop) {
                <li>👑 Boss drop: {{ itemName(drop.itemId) }} ×{{ drop.qty }}</li>
                }
                @if ((data.haul ?? []).length > 0) {
                <li>
                    🪵 Materials:
                    @for (entry of data.haul ?? []; track entry.itemId; let last = $last) {
                    {{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {, }
                    }
                </li>
                }
                @if (data.haulScroll; as recipeId) {
                <li>{{ t('story.crafting.haul.learned', { name: recipeName(recipeId) }) }}</li>
                }
                @if (data.moneyLost > 0) {
                <li class="loss">💸 Lost {{ data.moneyLost }} carried Poké</li>
                }
                @if (data.lootLostQty > 0) {
                <li class="loss">📦 Lost {{ data.lootLostQty }} carried item(s)</li>
                }
                @if ((data.stolenValue ?? 0) > 0) {
                <li class="loss">
                    🦎 Walked out with {{ data.stolenValue }} Poké of Kecleon's wares@if
                    ((data.rpLost ?? 0) > 0) { — the guild docked {{ data.rpLost }} Rescue
                    Points }
                </li>
                }
                @if (data.lootBanked.length > 0) {
                <li>
                    🎒 Brought home:
                    @for (entry of data.lootBanked; track entry.itemId; let last = $last) {
                    {{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {, }
                    }
                </li>
                }
                @if ((data.lootStored ?? []).length > 0) {
                <li class="stored">
                    {{ t('story.results.lootStored') }}
                    @for (entry of data.lootStored ?? []; track entry.itemId; let last = $last) {
                    {{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {, }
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
                    {{ itemName(entry.itemId) }} ×{{ entry.qty }}@if (!last) {, }
                    }
                </li>
                }
                @if (data.outcome === 'sos') {
                <li>🆘 Your team awaits rescue — items stay with them until then.</li>
                }
                @for (line of data.missionsCompleted; track line) {
                <li>📜 {{ line }} — reward waiting at the bulletin board</li>
                }
                @if (data.rescuesCompleted > 0) {
                <li>💖 Rescued {{ data.rescuesCompleted }} fallen team(s)!</li>
                }
            </ul>
            @if (data.party && data.party.length > 0) {
            <div class="party">
                <h3 class="party-title">The team</h3>
                @for (member of data.party; track member.species) {
                <div class="member">
                    <span class="member-name">
                        {{ member.species }} <small>Lv {{ member.level }}</small>
                        <small class="member-hp">{{ member.hp }}/{{ member.maxHp }} HP</small>
                    </span>
                    <span class="member-stats">
                        <span [class.boosted]="member.boostedKeys.includes('atk')">ATK {{ member.stats.atk }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('spAtk')">SP.A {{ member.stats.spAtk }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('def')">DEF {{ member.stats.def }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('spDef')">SP.D {{ member.stats.spDef }}</span>
                        <span [class.boosted]="member.boostedKeys.includes('speed')">SPE {{ member.stats.speed }}</span>
                    </span>
                    @if (member.heldItem) {
                    <span class="member-item">🎒 {{ itemName(member.heldItem) }}</span>
                    }
                </div>
                }
                <small class="boost-hint"><span class="boosted">Gold</span> = boosted by items/vitamins</small>
            </div>
            }
            <button type="button" class="action" pmdDialogFooter (click)="dialogRef.close()">
                Return to town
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
                font-size: calc(16px * var(--ui-font-scale, 1));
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

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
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
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<ExpeditionResultsData>(DIALOG_DATA);
    private readonly trans = inject(TranslateService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    /** Both limits as they stand now the haul has landed; null until read. */
    private readonly usage = signal<StorageUsage | null>(null);

    /**
     * The limits the stored loot went to, in counter order — both when the
     * overspill mixed a berry and a chair. Nothing until the usage is read,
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
                label: this.t(LIMIT_KEYS[pool].label, params),
                aria: this.t(LIMIT_KEYS[pool].aria, params),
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

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    protected get heading(): string {
        switch (this.data.outcome) {
            case 'clear':
                if (this.data.headingKey) return this.t(this.data.headingKey);
                return this.data.firstClear ? 'Dungeon cleared! ✨' : 'Dungeon cleared!';
            case 'sos':
                return 'SOS sent!';
            default:
                return 'Your team was defeated…';
        }
    }

    protected get subheading(): string {
        switch (this.data.outcome) {
            case 'clear':
                if (this.data.subheadingKey) return this.t(this.data.subheadingKey, { dungeon: this.data.dungeonName });
                return `${this.data.dungeonName} — expedition results`;
            case 'sos':
                return `${this.data.dungeonName} — waiting for another team's rescue`;
            default:
                return `${this.data.dungeonName} — the team was carried back to town`;
        }
    }

    protected recipeName(recipeId: string): string {
        const recipe = getCraftRecipe(recipeId);
        if (!recipe) return recipeId;
        return recipe.output.kind === 'accessory'
            ? this.t(wardrobeKey(recipe.output.id))
            : this.itemName(recipe.output.id);
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }
}
