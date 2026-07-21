import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { rankProgress, xpForLevel } from '../../../lib/dungeon/progression';
import type { RankProgress } from '../../../lib/dungeon/progression';
import { getItemDef, describeItem } from '../../../config/item-registry';
// Direct file import: the turn-system barrel pulls Phaser into jsdom suites
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import {
    getPMDSpecies,
    getPMDSpriteInfo,
    getPMDMove,
    describeMove,
    calcPMDTypeEffectiveness,
    getPMDAbilityDesc,
    iqLabel,
    iqGroupFor,
    unlockedIqSkills,
    pmdGenerations,
} from '../../../lib/pokemon-data';
import type { TypeName } from '@pkmn/data';

interface MemberMoveDetail {
    name: string;
    pp: string;
    info: string;
}

/** Expanded per-member card (doc 08 §5 info panels). */
interface MemberDetails {
    types: string;
    ability: string;
    iq: string;
    iqSkills: string;
    xp: string;
    weak: string;
    resist: string;
    held: string;
    moves: MemberMoveDetail[];
    footer: string;
}

/**
 * Team management (doc 08 §5): choose the leader + up to 2 party members
 * from the roster. Party editing is only allowed here, in the hub.
 */
@Component({
    selector: 'app-team-management-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" aria-label="Team management">
            <h2 class="title" pmdDialogHeader>Team</h2>
            <div class="board-head" pmdDialogHeader>
                @if (rank(); as r) {
                <p class="rank-card" role="status">
                    {{ r.tier.badge }} {{ r.tier.name }} Rank
                    @if (r.nextTier) {
                    <span class="rank-progress">
                        · {{ r.rpIntoTier }} RP — {{ r.rpForNextTier }} RP for {{ r.nextTier.name }}
                    </span>
                    }
                </p>
                }
                <p class="hint">Leader + up to 2 members enter dungeons together.</p>
            </div>
            <ul class="roster-list">
                @for (member of roster(); track member.id) {
                <li class="member" [class.leader]="member.partySlot === 0">
                    <span class="portrait-cell" aria-hidden="true">
                        @if (portraitUrls().get(member.species); as url) {
                        <img class="portrait" [src]="url" alt="" />
                        } @else {
                        <span class="portrait placeholder">?</span>
                        }
                    </span>
                    <span class="slot" aria-hidden="true">
                        {{ slotLabel(member.partySlot) }}
                    </span>
                    <span class="name">
                        @if (member.shiny) {✨ } {{ member.species }} <small>Lv {{ member.level }}</small>
                        @if (member.heldItem; as held) {
                        <small class="held">holds {{ itemName(held) }}</small>
                        }
                    </span>
                    <span class="stats">{{ statLine(member) }}</span>
                    <span class="moves">{{ member.moves.join(' · ') || '—' }}</span>
                    @if (givingTo() === member.id) {
                    <span class="give-picker">
                        @for (entry of bagHeldItems(); track entry.itemId) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Give ' + entry.name + ' to ' + member.species"
                            (click)="give(member, entry.itemId)">
                            {{ entry.name }} ×{{ entry.qty }}
                        </button>
                        } @empty {
                        <span class="empty-hint">No held items in the bag.</span>
                        }
                        <button type="button" class="pmd-button action" (click)="givingTo.set(null)">
                            Cancel
                        </button>
                    </span>
                    }
                    <span class="actions">
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-expanded]="expandedId() === member.id"
                            [attr.aria-controls]="
                                expandedId() === member.id ? 'member-details-' + member.id : null
                            "
                            [attr.aria-label]="
                                (expandedId() === member.id ? 'Hide details for ' : 'Show details for ') +
                                member.species
                            "
                            (click)="toggleDetails(member)">
                            Info
                        </button>
                        @if (member.partySlot !== 0) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Make ' + member.species + ' the leader'"
                            (click)="makeLeader(member)">
                            Lead
                        </button>
                        } @if (member.partySlot === -1) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Add ' + member.species + ' to the party'"
                            (click)="toParty(member)">
                            Join
                        </button>
                        } @if (member.partySlot > 0) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Send ' + member.species + ' to storage'"
                            (click)="toStorage(member)">
                            Rest
                        </button>
                        } @if (member.heldItem) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Take ' + itemName(member.heldItem) + ' from ' + member.species"
                            (click)="take(member)">
                            Take
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Give a held item to ' + member.species"
                            (click)="givingTo.set(member.id)">
                            Give
                        </button>
                        }
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Feed a Gummi to ' + member.species + ' to raise IQ'"
                            (click)="feed(member)">
                            Feed
                        </button>
                    </span>
                    @if (detailsFor(member.id); as d) {
                    <div class="details" [id]="'member-details-' + member.id">
                        <p class="detail-line"><span class="detail-label">Type</span>{{ d.types }}</p>
                        <p class="detail-line"><span class="detail-label">Ability</span>{{ d.ability }}</p>
                        <p class="detail-line"><span class="detail-label">IQ</span>{{ d.iq }}</p>
                        <p class="detail-line"><span class="detail-label">IQ Skills</span>{{ d.iqSkills }}</p>
                        <p class="detail-line"><span class="detail-label">Exp</span>{{ d.xp }}</p>
                        <p class="detail-line"><span class="detail-label">Weak to</span>{{ d.weak }}</p>
                        <p class="detail-line"><span class="detail-label">Resists</span>{{ d.resist }}</p>
                        @if (d.held) {
                        <p class="detail-line"><span class="detail-label">Held</span>{{ d.held }}</p>
                        }
                        <ul class="detail-moves">
                            @for (mv of d.moves; track mv.name) {
                            <li>
                                <strong>{{ mv.name }}</strong>
                                <span class="pp">{{ mv.pp }}</span>
                                <br />
                                {{ mv.info }}
                            </li>
                            } @empty {
                            <li>No moves learned.</li>
                            }
                        </ul>
                        <p class="detail-line detail-footer">{{ d.footer }}</p>
                    </div>
                    }
                </li>
                } @empty {
                <li class="member">No Pokémon recruited yet.</li>
                }
            </ul>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="pmd-button action close" pmdDialogFooter (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 480px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .rank-card {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .rank-progress {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .hint {
                margin: 0 0 10px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .roster-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .member {
                display: grid;
                grid-template-columns: auto 3.5em 1fr auto;
                grid-template-areas: 'portrait slot name actions' 'portrait slot stats actions' 'portrait slot moves actions' 'details details details details' 'picker picker picker picker';
                gap: 0 8px;
                align-items: center;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .member.leader {
                border-color: var(--pmd-gold-bright);
            }

            .slot {
                grid-area: slot;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .portrait-cell {
                grid-area: portrait;
                align-self: center;
            }

            .portrait {
                display: flex;
                align-items: center;
                justify-content: center;
                width: calc(36px * var(--ui-font-scale, 1));
                height: calc(36px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                image-rendering: pixelated;
                background: rgba(0, 0, 0, 0.25);
            }

            .portrait.placeholder {
                opacity: 0.4;
            }

            .name {
                grid-area: name;
            }

            .stats {
                grid-area: stats;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #9fe8a8;
            }

            .moves {
                grid-area: moves;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .held {
                color: var(--pmd-gold-bright);
                margin-left: 6px;
            }

            .details {
                grid-area: details;
                border-top: 1px solid rgba(255, 255, 255, 0.15);
                margin-top: 6px;
                padding-top: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .detail-line {
                margin: 0 0 3px;
            }

            .detail-label {
                display: inline-block;
                min-width: 5.5em;
                margin-right: 4px;
                color: #80d8ff;
                text-transform: uppercase;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .detail-moves {
                list-style: none;
                margin: 4px 0;
                padding: 0;
            }

            .detail-moves li {
                margin-bottom: 4px;
                opacity: 0.85;
            }

            .pp {
                color: #9fe8a8;
                margin-left: 6px;
            }

            .detail-footer {
                margin-top: 4px;
                opacity: 0.6;
            }

            .give-picker {
                grid-area: picker;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                padding-top: 6px;
                align-items: center;
            }

            .empty-hint {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .actions {
                grid-area: actions;
                display: flex;
                gap: 4px;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffab91;
            }
        `,
    ],
})
export class TeamManagementDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly portraits = inject(PortraitLoaderService);

    /** species → portrait URL; a missing one degrades to a "?" placeholder */
    protected readonly portraitUrls = signal(new Map<string, string>());
    protected readonly roster = signal<PmdRosterEntry[]>([]);
    protected readonly notice = signal('');
    protected readonly rank = signal<RankProgress | null>(null);
    protected readonly givingTo = signal<string | null>(null);
    protected readonly bagHeldItems = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly expandedId = signal<string | null>(null);
    private readonly expandedDetails = signal<MemberDetails | null>(null);

    constructor() {
        void this.refresh();
        void this.save.getProfile().then(p => this.rank.set(rankProgress(p.rankPoints)));
    }

    /**
     * One static portrait per unique species (partner-select pattern):
     * best-effort, cached by the loader, missing art keeps the placeholder.
     */
    private async loadPortraits(roster: PmdRosterEntry[]): Promise<void> {
        const species = [...new Set(roster.map(m => m.species))].filter(
            s => !this.portraitUrls().has(s),
        );
        await Promise.all(
            species.map(async name => {
                try {
                    const id = getPMDSpriteInfo(name).spriteId;
                    const { variant } = await this.portraits.getTraitsForVariant(id);
                    if (!variant || variant.traits.length === 0) return;
                    const trait =
                        variant.traits.find(t => t.toLowerCase() === 'normal') ??
                        variant.traits[0];
                    await this.portraits.preloadTraits(id, variant, [trait]);
                    this.portraitUrls.update(m =>
                        new Map(m).set(name, this.portraits.buildImageUrl(id, variant, trait)),
                    );
                } catch {
                    /* placeholder stays */
                }
            }),
        );
    }

    /**
     * Battle stats for the roster card (doc 08 §5): derived from species +
     * level exactly like dungeon entry does, plus held-item bonuses — the
     * numbers this member actually fights with.
     */
    protected statLine(member: PmdRosterEntry): string {
        const s = createEntityStats(member.species, member.level);
        const held = getItemDef(member.heldItem ?? '')?.held;
        const atk = s.atk + (held?.atk ?? 0);
        const def = s.def + (held?.def ?? 0);
        const spAtk = s.spAtk + (held?.spAtk ?? 0);
        const spDef = s.spDef + (held?.spDef ?? 0);
        return `HP ${s.maxHp} · ATK ${atk} · DEF ${def} · SP.A ${spAtk} · SP.D ${spDef} · SPE ${s.speed}`;
    }

    protected toggleDetails(member: PmdRosterEntry): void {
        if (this.expandedId() === member.id) {
            this.expandedId.set(null);
            this.expandedDetails.set(null);
            return;
        }
        this.expandedId.set(member.id);
        this.expandedDetails.set(this.buildDetails(member));
    }

    protected detailsFor(memberId: string): MemberDetails | null {
        return this.expandedId() === memberId ? this.expandedDetails() : null;
    }

    /**
     * Everything about a member that doesn't fit the one-line card: typing,
     * ability, XP progress, PMD-chart matchups, per-move info + PP, and the
     * held item's passive effects. Built once per expand, not per CD cycle.
     */
    private buildDetails(member: PmdRosterEntry): MemberDetails {
        const gen = pmdGenerations.get(9);
        const species = getPMDSpecies(member.species);
        const types: TypeName[] = species?.types ?? ['Normal'];

        const abilityName = species?.abilities['0'];
        // Prefer the PMD-authentic ability text; fall back to the mainline
        // @pkmn shortDesc for abilities the classic PMD list didn't cover.
        const abilityDesc = abilityName
            ? getPMDAbilityDesc(abilityName) ?? gen.abilities.get(abilityName)?.shortDesc
            : undefined;

        const nextXp = member.level >= 100 ? null : xpForLevel(member.level + 1);
        const xp =
            nextXp === null
                ? `${member.xp} · max level`
                : `${member.xp} · ${Math.max(0, nextXp - member.xp)} to Lv ${member.level + 1}`;

        // PMD chart (1.4x/0.7x/0.5x), per-type factors multiplied for dual types
        const weak: string[] = [];
        const resist: string[] = [];
        for (const attackType of gen.types) {
            if (attackType.name === '???' || attackType.name === 'Stellar') continue;
            const eff = calcPMDTypeEffectiveness(attackType.name, types, gen);
            const entry = `${attackType.name} ×${Number(eff.toFixed(2))}`;
            if (eff > 1) weak.push(entry);
            else if (eff < 1) resist.push(entry);
        }

        const moves = member.moves.map((name, i) => {
            const move = getPMDMove(name);
            const pp = member.pp?.[i] ?? move.maxPp;
            return { name, pp: `${pp}/${move.maxPp} PP`, info: describeMove(name) };
        });

        const held = member.heldItem
            ? `${this.itemName(member.heldItem)} — ${describeItem(member.heldItem)}`
            : '';

        const footer = [
            `Dex #${member.dexNo}`,
            `recruited ${member.recruitedAt.slice(0, 10)}`,
            ...(member.isBossRecruit ? ['boss recruit'] : []),
        ].join(' · ');

        const iqGroup = iqGroupFor(member.dexNo, species?.eggGroups ?? []);
        const iqSkills = unlockedIqSkills(member.iq ?? 0, iqGroup);

        return {
            types: types.join(' · '),
            ability: abilityName
                ? abilityDesc
                    ? `${abilityName} — ${abilityDesc}`
                    : abilityName
                : '—',
            iq: `${iqLabel(member.iq ?? 0)} · Group ${iqGroup}`,
            iqSkills: iqSkills.length
                ? iqSkills.map(s => s.name).join(', ')
                : 'none yet — feed Gummis',
            xp,
            weak: weak.join(', ') || 'nothing',
            resist: resist.join(', ') || 'nothing',
            held,
            moves,
            footer,
        };
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'LEAD';
        if (slot > 0) return `P${slot}`;
        return 'REST';
    }

    protected async makeLeader(member: PmdRosterEntry): Promise<void> {
        await this.save.setLeader(member.id);
        this.notice.set(`${member.species} is now the leader.`);
        await this.refresh();
    }

    protected async toParty(member: PmdRosterEntry): Promise<void> {
        const ok = await this.save.moveToParty(member.id);
        this.notice.set(ok ? `${member.species} joined the party.` : 'The party is full (leader + 1).');
        await this.refresh();
    }

    protected async toStorage(member: PmdRosterEntry): Promise<void> {
        await this.save.moveToStorage(member.id);
        this.notice.set(`${member.species} is resting in storage.`);
        await this.refresh();
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    /** Give a held item from the bag (swapping any current one back in). */
    protected async give(member: PmdRosterEntry, itemId: string): Promise<void> {
        const taken = await this.save.removeFromBag(itemId, 1);
        if (!taken) {
            this.notice.set('That item is no longer in the bag.');
            this.givingTo.set(null);
            await this.refresh();
            return;
        }
        if (member.heldItem) {
            await this.save.addToBag(member.heldItem, 1);
        }
        await this.save.updateRosterEntry(member.id, { heldItem: itemId });
        this.notice.set(`${member.species} is now holding the ${this.itemName(itemId)}.`);
        this.givingTo.set(null);
        await this.refresh();
    }

    /** Feed the highest-IQ Gummi in the bag to this member (doc 16). */
    protected async feed(member: PmdRosterEntry): Promise<void> {
        const options = await this.save.feedableGummis(member.id);
        if (options.length === 0) {
            this.notice.set('No Gummis in the bag to feed.');
            return;
        }
        const best = options[0];
        const gain = await this.save.feedGummi(member.id, best.itemId);
        this.notice.set(
            gain > 0
                ? `${member.species} ate the ${best.name}! IQ rose by ${gain}.`
                : `Couldn't feed the ${best.name}.`,
        );
        await this.refresh();
    }

    protected async take(member: PmdRosterEntry): Promise<void> {
        if (!member.heldItem) return;
        await this.save.addToBag(member.heldItem, 1);
        await this.save.updateRosterEntry(member.id, { heldItem: null });
        this.notice.set(`Took the ${this.itemName(member.heldItem)} back.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const roster = await this.save.getRoster();
        this.roster.set(
            [...roster].sort((a, b) => {
                const rank = (slot: number) => (slot === 0 ? 0 : slot > 0 ? slot : 99);
                return rank(a.partySlot) - rank(b.partySlot);
            }),
        );
        // Keep an open details panel in sync with give/take/level changes
        const expanded = this.expandedId();
        if (expanded) {
            const member = roster.find(m => m.id === expanded);
            this.expandedDetails.set(member ? this.buildDetails(member) : null);
            if (!member) this.expandedId.set(null);
        }
        void this.loadPortraits(roster);
        const bag = await this.save.getBag();
        this.bagHeldItems.set(
            bag
                .filter(e => e.qty > 0 && getItemDef(e.itemId)?.category === 'held')
                .map(e => ({ itemId: e.itemId, name: this.itemName(e.itemId), qty: e.qty })),
        );
    }
}
