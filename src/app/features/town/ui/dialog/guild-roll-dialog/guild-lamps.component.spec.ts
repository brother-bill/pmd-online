import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { RaidScheduleService, type ResolvedRaidWeek } from '../../../../dungeon/services/raid-schedule.service';
import type { GuildLampRow, GuildPennant, PennantGuildCard } from '../../../lib/guild-corner/guild-lamps.contract';
import { GuildLampsComponent } from './guild-lamps.component';
import { enText } from '../../../../../../testing/en-pack';

/** The week's lamps and the pennants on a Guild's card, in the real English (doc 102 §4 idea 2). */

const text = (key: string, params: Record<string, unknown> = {}) =>
    enText(`story.guild_roll.lamps.${key}`).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params[name]));

const ME = 11;
const WEEK = '2026-W53';
const member = (userId: number, alias: string) =>
    ({ player: { userId, teamName: `Team ${alias}`, alias, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 3 }, role: 'member' as const, joinedAt: '2026-12-01T00:00:00.000Z' });
const guild = (pennants?: GuildPennant[], memberCount = 3): PennantGuildCard => ({
    id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
    memberCount, openToNewPlayers: true, foundedAt: '2026-12-01T00:00:00.000Z',
    members: [member(ME, 'Ada'), member(12, 'Bo'), member(13, 'Cy')],
    stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
    ...(pennants ? { pennants } : {}),
});
const row = (lamps: Partial<GuildLampRow> = {}): GuildLampRow => ({ weekKey: WEEK, size: 3, lit: [], mayLight: true, ...lamps });
const BO = { deed: 'rescue', userId: 12 } as const;
const MINE = { deed: 'board', userId: ME } as const;
const GONE = { deed: 'raid' } as const;
const rayquaza = (weekKey: string): GuildPennant => ({ boss: 'Rayquaza', dexNo: 384, weekKey });

async function render(card: PennantGuildCard, lamps: GuildLampRow | null | undefined, week = WEEK) {
    const current = signal<ResolvedRaidWeek | null>(null);
    const resolve = vi.fn(async () => {
        const resolved: ResolvedRaidWeek = { weekKey: week, raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: 'sky-tower' }, source: 'server' };
        current.set(resolved);
        return resolved;
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [GuildLampsComponent],
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string, params?: Record<string, unknown>) => enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name])) } },
            { provide: PmdAuthService, useValue: { user: signal({ id: ME }) } },
            { provide: RaidScheduleService, useValue: { current, resolve } },
        ],
    });
    const fixture = TestBed.createComponent(GuildLampsComponent);
    fixture.componentRef.setInput('guild', card);
    fixture.componentRef.setInput('lamps', lamps);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const words = () => el.textContent!.replace(/\s+/g, ' ');
    const lampWords = () => [...el.querySelectorAll('.lamp')].map(lamp => [...lamp.querySelectorAll('span')].map(span => span.textContent!.trim()).join(', '));
    return { el, words, lampWords, resolve };
}

describe('GuildLampsComponent', () => {
    // jsdom draws no canvas: the pixels are `guild-lamp-art.spec.ts`'s.
    beforeEach(() => void vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
    afterEach(() => vi.restoreAllMocks());

    it('says who lit each lamp and with what, and of the rest only that they are not lit', async () => {
        const { words, lampWords } = await render(guild(), row({ size: 5, lit: [BO, MINE, GONE], mayLight: false }));
        expect(words()).toContain(text('count', { lit: 3, size: 5 }));
        expect(lampWords()).toEqual([
            `Bo, ${text('deed.rescue')}`, `${text('you')}, ${text('deed.board')}`, `${text('past-member')}, ${text('deed.raid')}`, text('unlit'), text('unlit'),
        ]);
        expect(words()).toContain(text('yours-lit'));
        // Nobody is named for not having lit one.
        expect(words()).not.toContain('Cy');
    });

    it('tells a player who may still light one how, and nobody else', async () => {
        const may = await render(guild(), row({ lit: [BO] }));
        for (const key of ['how.heading', 'how.board', 'how.rescue', 'how.raid', 'how.note']) expect(may.words()).toContain(text(key));
        expect(may.words()).toContain(text('pennant-next', { boss: 'Rayquaza' }));

        const elsewhere = await render(guild(), row({ lit: [BO], mayLight: false }));
        expect(elsewhere.words()).toContain(text('lit-elsewhere'));
        expect(elsewhere.words()).not.toContain(text('how.heading'));
    });

    it('says a full row is full, and names the pennant it raised or the one that already hangs', async () => {
        const full = row({ size: 2, lit: [BO, MINE], mayLight: false });
        const raised = await render(guild([rayquaza(WEEK)]), full);
        expect(raised.words()).toContain(text('full'));
        expect(raised.words()).toContain(text('pennant-up', { boss: 'Rayquaza' }));
        const had = await render(guild([rayquaza('2026-W41')]), full);
        expect(had.words()).toContain(text('pennant-had', { boss: 'Rayquaza' }));
        // The card was read before the row filled: it promises nothing it cannot see.
        const early = await render(guild([]), full);
        expect(early.words()).not.toContain('Rayquaza');
    });

    it('names no boss for a week that is not the row\'s', async () => {
        const { words } = await render(guild(), row(), '2027-W01');
        expect(words()).not.toContain('Rayquaza');
    });

    it('invites a Guild of one to grow, and tells a new Guild when its lamps go up', async () => {
        expect((await render(guild([], 1), null)).words()).toContain(text('none-alone'));
        const early = await render(guild([], 3), null);
        expect(early.words()).toContain(text('none-yet'));
        expect(early.resolve).not.toHaveBeenCalled();
    });

    it('shows any Guild\'s pennants by their boss, and nothing at all with neither lamps nor pennants', async () => {
        const other = await render(guild([rayquaza('2026-W41'), { boss: 'Mewtwo', dexNo: 150, weekKey: '2026-W42' }]), undefined);
        expect([...other.el.querySelectorAll('.pennant')].map(pennant => pennant.textContent!.trim())).toEqual(['Rayquaza', 'Mewtwo']);
        expect(other.words()).not.toContain(text('heading'));
        expect((await render(guild(), undefined)).words().trim()).toBe('');
        expect((await render(guild([]), undefined)).words().trim()).toBe('');
    });
});
