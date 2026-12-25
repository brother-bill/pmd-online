import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { RaidScheduleService } from '../../../../dungeon/services/raid-schedule.service';
import {
    GUILD_LAMP_DEEDS,
    type GuildLampDeed,
    type GuildLampRow,
    type PennantGuildCard,
} from '../../../lib/guild-corner/guild-lamps.contract';
import { pixelArtCanvas, type PixelArt } from '../../guild-emblem/guild-banner';
import { paintLampRow, paintPennant } from '../../guild-emblem/guild-lamp-art';
import { GuildSectionComponent } from './guild-section.component';

const DEED_KEYS: Readonly<Record<GuildLampDeed, string>> = {
    board: 'story.guild_roll.lamps.deed.board',
    rescue: 'story.guild_roll.lamps.deed.rescue',
    raid: 'story.guild_roll.lamps.deed.raid',
};
const HOW_KEYS: Readonly<Record<GuildLampDeed, string>> = {
    board: 'story.guild_roll.lamps.how.board',
    rescue: 'story.guild_roll.lamps.how.rescue',
    raid: 'story.guild_roll.lamps.how.raid',
};

/** One line under the lamps, and what it names. */
interface LampLine { readonly key: string; readonly params?: Record<string, string> }

function pictureUrl(art: PixelArt): string | null {
    return pixelArtCanvas(art)?.toDataURL() ?? null;
}

/**
 * The week's lamps and the pennants, on a Guild's card (doc 102 §4 idea 2).
 *
 * The lamps are for the Guild's own members (`lamps`): who lit each and with
 * what, and how to light one's own. An unlit lamp says only that it is not
 * lit: never whose it could have been. The pennants are on every Guild's
 * card, each with its raid boss's name.
 *
 * It says nothing of lamps when api-time sent none (`lamps` undefined).
 */
@Component({
    selector: 'app-guild-lamps',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [GuildSectionComponent],
    template: `
        @if (lamps(); as row) {
        <app-guild-section icon="lightbulb" [heading]="t('story.guild_roll.lamps.heading')">
        <p class="line">{{ t('story.guild_roll.lamps.count', { lit: row.lit.length, size: row.size }) }}</p>
        <ul class="lamps">
            @for (lamp of rowOf(row); track $index) {
            <li class="lamp">
                @if (lamp.deedKey ? art.lit : art.unlit; as url) {
                <img class="lamp-art" alt="" [src]="url" />
                }
                @if (lamp.deedKey) {
                <span class="lamp-name">{{ lamp.name }}</span>
                <span class="lamp-deed">{{ t(lamp.deedKey) }}</span>
                } @else {
                <span class="lamp-deed">{{ t('story.guild_roll.lamps.unlit') }}</span>
                }
            </li>
            }
        </ul>
        @for (line of lines(); track line.key) {
        <p class="line">{{ t(line.key, line.params) }}</p>
        }
        @if (row.mayLight) {
        <h5 class="how-title">{{ t('story.guild_roll.lamps.how.heading') }}</h5>
        <ul class="how">
            @for (deed of deeds; track deed) {
            <li class="line">{{ t(howKeys[deed]) }}</li>
            }
        </ul>
        <p class="line">{{ t('story.guild_roll.lamps.how.note') }}</p>
        }
        </app-guild-section>
        } @else if (lamps() === null) {
        <app-guild-section icon="lightbulb" [heading]="t('story.guild_roll.lamps.heading')">
        <p class="line">{{ t(guild().memberCount < 2 ? 'story.guild_roll.lamps.none-alone' : 'story.guild_roll.lamps.none-yet') }}</p>
        </app-guild-section>
        }
        @if (pennants().length > 0) {
        <app-guild-section icon="flag" [heading]="t('story.guild_roll.lamps.pennants')">
        <ul class="pennants">
            @for (pennant of pennants(); track pennant.weekKey) {
            <li class="pennant">
                @if (pennant.url; as url) {
                <img class="pennant-art" alt="" [src]="url" />
                }
                <span class="lamp-deed">{{ pennant.boss }}</span>
            </li>
            }
        </ul>
        </app-guild-section>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            :host:empty {
                display: none;
            }

            .how-title,
            .line {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .lamps,
            .pennants {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(84px * var(--ui-font-scale, 1))), 1fr));
                gap: 8px 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            /* Every lamp of the row in one line, on a phone too. */
            .lamps {
                grid-template-columns: repeat(auto-fit, minmax(calc(52px * var(--ui-font-scale, 1)), 1fr));
            }

            .how {
                margin: 0;
                padding-left: 1.4em;
            }

            .lamp,
            .pennant {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                min-width: 0;
                text-align: center;
            }

            .lamp-name,
            .lamp-deed {
                max-width: 100%;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
                overflow-wrap: anywhere;
            }

            .lamp-name {
                font-weight: bold;
            }

            /* Pixel art scaled nearest neighbor, never smoothed: 3 px to a pixel. */
            .lamp-art,
            .pennant-art {
                display: block;
                image-rendering: pixelated;
            }

            .lamp-art {
                width: calc(45px * var(--ui-font-scale, 1));
                height: calc(54px * var(--ui-font-scale, 1));
            }

            .pennant-art {
                width: calc(28px * var(--ui-font-scale, 1));
                height: calc(40px * var(--ui-font-scale, 1));
            }
        `,
    ],
})
export class GuildLampsComponent {
    readonly guild = input.required<PennantGuildCard>();
    /** This week's row, on the caller's own Guild's card; null when it has none, undefined when nothing is known of it. */
    readonly lamps = input<GuildLampRow | null>();

    private readonly trans = inject(TranslationService);
    private readonly auth = inject(PmdAuthService);
    private readonly raids = inject(RaidScheduleService);

    protected readonly deeds = GUILD_LAMP_DEEDS;
    protected readonly howKeys = HOW_KEYS;
    protected readonly art = { lit: pictureUrl(paintLampRow(1, 1)), unlit: pictureUrl(paintLampRow(1, 0)) };
    protected readonly pennants = computed(() =>
        (this.guild().pennants ?? []).map(pennant => ({ ...pennant, url: pictureUrl(paintPennant(pennant.dexNo)) })));

    /** What the row says: whether it is full, what became of the player's own lamp, and this week's pennant. */
    protected readonly lines = computed<readonly LampLine[]>(() => {
        const row = this.lamps();
        if (!row) return [];
        const full = row.lit.length >= row.size;
        const lines: LampLine[] = [];
        if (full) lines.push({ key: 'story.guild_roll.lamps.full' });
        else if (row.lit.some(lamp => this.isSelf(lamp.userId))) lines.push({ key: 'story.guild_roll.lamps.yours-lit' });
        else if (!row.mayLight) lines.push({ key: 'story.guild_roll.lamps.lit-elsewhere' });
        const pennant = this.pennantLine(row, full);
        return pennant ? [...lines, pennant] : lines;
    });

    constructor() {
        // Which boss the week's pennant is for.
        effect(() => {
            if (this.lamps()) untracked(() => void this.raids.resolve());
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Every lamp of the row, the lit ones first, in the order they were lit. */
    protected rowOf(row: GuildLampRow): { name: string; deedKey: string | null }[] {
        return Array.from({ length: row.size }, (_, i) => {
            const lamp = row.lit.at(i);
            return lamp ? { name: this.nameOf(lamp.userId), deedKey: DEED_KEYS[lamp.deed] } : { name: '', deedKey: null };
        });
    }

    private nameOf(userId: number | undefined): string {
        if (this.isSelf(userId)) return this.t('story.guild_roll.lamps.you');
        const member = this.guild().members.find(candidate => candidate.player.userId === userId);
        return member?.player.alias ?? this.t('story.guild_roll.lamps.past-member');
    }

    private isSelf(userId: number | undefined): boolean {
        return userId !== undefined && userId === this.auth.user()?.id;
    }

    /** The week's pennant: up this week, up from an earlier one, or what a full row brings. */
    private pennantLine(row: GuildLampRow, full: boolean): LampLine | null {
        const pennants = this.guild().pennants ?? [];
        const raised = pennants.find(pennant => pennant.weekKey === row.weekKey);
        if (raised) return { key: 'story.guild_roll.lamps.pennant-up', params: { boss: raised.boss } };
        const week = this.raids.current();
        if (week?.weekKey !== row.weekKey) return null;
        const { boss, dexNo } = week.raid;
        if (pennants.some(pennant => pennant.dexNo === dexNo)) return { key: 'story.guild_roll.lamps.pennant-had', params: { boss } };
        return full ? null : { key: 'story.guild_roll.lamps.pennant-next', params: { boss } };
    }
}
