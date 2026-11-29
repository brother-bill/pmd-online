import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import '../../../../story/lib/campaigns';
import { StoryDevService } from '../../../services/story-dev/story-dev.service';
import type {
    StoryDevChangeReport,
    StoryDevProgress,
    StoryDevRefusal,
} from '../../../services/story-dev/story-dev.service';
import type { StoryPointRow } from '../../../lib/story-dev/story-dev-catalog';
import type { StoryStep } from '../../../../town/lib/story-stage/story-timeline';
import { STORY_DEV_LEGEND, StoryDevDialogComponent } from './story-dev-dialog.component';

/**
 * The story browser's honest states (owner 2026-11-01: "the Play buttons
 * get greyed out or there is a greyed out Make available button that I am
 * not understanding"): a legend per tab, one strip while an action runs
 * (with Cancel) instead of forty greyed buttons, every disabled control with
 * its reason beside it, the two quest verbs, the Flags tab's link to the
 * scene a beat or flag records, and the what-changed readout.
 */

const ROWS: StoryPointRow[] = [
    { id: 'beat:act1.first-graypatch', index: 0, kind: 'beat', group: 'act1', chapter: 'A1-5', title: 'The first graypatch', note: 'Mt. Thunder 3F', cutscene: true, beatId: 'act1.first-graypatch' },
    { id: 'beat:act1.vignette-bell', index: 1, kind: 'beat', group: 'act1', chapter: 'A1-6', title: 'The evening bell', note: 'Square entry', cutscene: true, sitting: 'Same sitting: then A1-6b The bell again.', beatId: 'act1.vignette-bell' },
    { id: 'beat:act1.lugia', index: 2, kind: 'beat', group: 'act1', chapter: 'A1-9', title: 'The Lugia finale', note: 'Surrounded Sea boss', cutscene: true, beatId: 'act1.lugia', dungeonId: 'surrounded-sea', bossOutro: true },
];

const STEPS = [
    { kind: 'beat', index: 0, adds: { beats: ['act1.first-graypatch'], clears: [], flags: [], grants: [] } },
    { kind: 'beat', index: 1, adds: { beats: ['act1.vignette-bell'], clears: ['mt-blaze'], flags: ['bossFirstMet.mt-blaze'], grants: [] } },
    { kind: 'beat', index: 2, adds: { beats: ['act1.lugia'], clears: ['surrounded-sea'], flags: [], grants: [] } },
] as unknown as StoryStep[];

function mount(opts: { tab?: 'story' | 'flags' | 'overview'; point?: number | null; blocker?: StoryDevRefusal | null } = {}) {
    const point = signal<number | null>(opts.point ?? null);
    const progress = signal<StoryDevProgress | null>(null);
    const elapsedMs = signal(0);
    const lastChange = signal<StoryDevChangeReport | null>(null);
    const blocker = signal<StoryDevRefusal | null>(opts.blocker ?? null);
    const dev = {
        active: signal(true),
        busy: signal(false),
        point,
        quest: signal<string | null>(null),
        progress,
        elapsedMs,
        lastChange,
        blocker: () => blocker(),
        available: () => true,
        overview: () => [],
        points: () => ROWS,
        dialogCatalog: () => [],
        timeline: () => ({ steps: STEPS, unreached: [] }),
        questTitle: (id: string) => (id === 'whismur-lost-sibling' ? 'A Cry from Tiny Woods' : id),
        cancel: vi.fn(),
        jumpTo: vi.fn(async () => null),
        jumpToEnd: vi.fn(async () => null),
        jumpToQuest: vi.fn(async () => null),
        playBossOutro: vi.fn(async () => null),
        readRecord: vi.fn(async () => ({
            flags: { 'bossFirstMet.mt-blaze': true, 'stray-flag': true },
            beats: ['act1.first-graypatch'],
            choices: {},
            clears: ['mt-blaze'],
            rankPoints: 0,
        })),
        setFlag: vi.fn(async () => null),
        setBeat: vi.fn(async () => null),
        addClear: vi.fn(async () => null),
        jirachiWeek: vi.fn(async () => ({ played: 1, next: 2, waiting: 'tomorrow', finished: false, asleepOnStone: true, daysAway: 0 })),
        forceJirachiDay: vi.fn(async () => null),
        unlockNextJirachiDay: vi.fn(async () => null),
        restoreRealSave: vi.fn(async () => true),
        playDialog: vi.fn(async () => undefined),
    };
    const dialogRef = { close: vi.fn() };
    TestBed.configureTestingModule({
        imports: [StoryDevDialogComponent],
        providers: [
            { provide: StoryDevService, useValue: dev },
            { provide: DialogRef, useValue: dialogRef },
            { provide: DIALOG_DATA, useValue: { tab: opts.tab ?? 'story' } },
            // The frame's header X is named through it.
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(StoryDevDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const q = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector);
    const text = (selector: string) => q(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const click = async (selector: string) => {
        q(selector)!.click();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const refresh = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { dev, dialogRef, blocker, root, q, text, click, refresh };
}

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
});

describe('StoryDevDialogComponent — the legend and the verbs', () => {
    it('each tab opens on one line saying what its verbs do', async () => {
        const { text, click } = mount({ tab: 'story' });
        expect(text('[data-testid="story-dev-legend-story"]')).toBe(STORY_DEV_LEGEND.story);
        expect(STORY_DEV_LEGEND.story).toContain('Start now = write the save, accept the quest and go into its dungeon');
        expect(STORY_DEV_LEGEND.story).toContain('Set progress here = write the save to just before it and stay');
        await click('[data-testid="story-dev-tab-flags"]');
        expect(text('[data-testid="story-dev-legend-flags"]')).toMatch(/^Flags change the record and play nothing\./);
        await click('[data-testid="story-dev-tab-overview"]');
        expect(text('[data-testid="story-dev-legend-overview"]')).toContain('Start now = accept the quest and go play it');
    });

    it('a quest row offers Start now (closes the panel, travels) and Set progress here (stays, says so)', async () => {
        const { dev, dialogRef, text, click } = mount({ tab: 'story' });
        expect(text('[data-quest-id="whismur-lost-sibling"]')).not.toContain('Make available');
        await click('[data-start-quest="whismur-lost-sibling"]');
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
        expect(dev.jumpToQuest).toHaveBeenCalledWith('whismur-lost-sibling', { mode: 'start' });

        await click('[data-set-quest="whismur-lost-sibling"]');
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
        expect(dev.jumpToQuest).toHaveBeenLastCalledWith('whismur-lost-sibling', { mode: 'set' });
        expect(text('[data-testid="story-dev-status"]')).toBe('Save set to just before the quest "A Cry from Tiny Woods".');
    });

    it('Play closes the panel and travels; Set only stays and says so', async () => {
        const { dev, dialogRef, text, click } = mount({ tab: 'story' });
        await click('[data-set-point="beat:act1.vignette-bell"]');
        expect(dev.jumpTo).toHaveBeenCalledWith(1, { travel: false });
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(text('[data-testid="story-dev-status"]')).toBe('Save set to just before point 2.');
        await click('[data-play-point="beat:act1.first-graypatch"]');
        expect(dev.jumpTo).toHaveBeenLastCalledWith(0, { travel: true });
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('a boss point offers Play the outro, which closes the panel and plays it; no other point offers it (R78)', async () => {
        const { dev, dialogRef, q, click } = mount({ tab: 'story' });
        expect(STORY_DEV_LEGEND.story).toContain('Play the outro (boss points)');
        expect(q('[data-play-outro="beat:act1.first-graypatch"]')).toBeNull();
        expect(q('[data-play-outro="beat:act1.vignette-bell"]')).toBeNull();
        expect(q('[data-play-outro="beat:act1.lugia"]')?.getAttribute('aria-label')).toBe('Play the outro of A1-9 The Lugia finale');
        await click('[data-play-outro="beat:act1.lugia"]');
        expect(dev.playBossOutro).toHaveBeenCalledWith(2);
        expect(dev.jumpTo).not.toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });
});

describe('StoryDevDialogComponent — honest states', () => {
    it("a point whose scene also plays other beats says so on its row (R62); a point without says nothing", () => {
        const { q, text } = mount({ tab: 'story' });
        expect(text('[data-sitting="beat:act1.vignette-bell"]')).toBe('Same sitting: then A1-6b The bell again.');
        expect(q('[data-sitting="beat:act1.first-graypatch"]')).toBeNull();
    });

    it('no row button is greyed; Back one point is, with why beside it', () => {
        const nowhere = mount({ tab: 'story', point: null });
        expect(nowhere.q<HTMLButtonElement>('[data-testid="story-dev-back"]')!.disabled).toBe(true);
        expect(nowhere.text('[data-testid="story-dev-back-why"]')).toBe('(nowhere on the line yet)');
        expect(nowhere.text('[data-testid="story-dev-next"]')).toBe('Play from the start');
        const rows = [...nowhere.root.querySelectorAll<HTMLButtonElement>('[data-play-point], [data-set-point], [data-start-quest], [data-set-quest]')];
        expect(rows.length).toBeGreaterThan(4);
        expect(rows.every(button => !button.disabled)).toBe(true);
        TestBed.resetTestingModule();
        const first = mount({ tab: 'story', point: 0 });
        expect(first.text('[data-testid="story-dev-back-why"]')).toBe('(at the first point)');
        TestBed.resetTestingModule();
        const second = mount({ tab: 'story', point: 1 });
        expect(second.q<HTMLButtonElement>('[data-testid="story-dev-back"]')!.disabled).toBe(false);
        expect(second.q('[data-testid="story-dev-back-why"]')).toBeNull();
    });

    it('while an action runs: one strip with its label, the seconds and Cancel; a Play then says what is still running', async () => {
        const { dev, dialogRef, blocker, text, click, refresh } = mount({ tab: 'story' });
        dev.progress.set({ label: 'Traveling to Mt. Thunder 3F', phase: 'travelling', startedAt: 0 });
        dev.elapsedMs.set(8_200);
        dev.busy.set(true);
        // The blocker is the service's; while it runs it says busy.
        blocker.set('busy');
        await refresh();
        expect(text('[data-testid="story-dev-progress"]')).toContain('Traveling to Mt. Thunder 3F… (8s)');
        expect(text('[data-testid="story-dev-cancel"]')).toBe('Cancel');
        await click('[data-play-point="beat:act1.vignette-bell"]');
        expect(dev.jumpTo).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(text('[data-testid="story-dev-status"]')).toBe('Still traveling to Mt. Thunder 3F. Cancel it on the strip above, or wait.');
        await click('[data-testid="story-dev-cancel"]');
        expect(dev.cancel).toHaveBeenCalledTimes(1);
    });

    it('when no jump can start, the head says why once and a Play repeats it instead of closing', async () => {
        const { dev, dialogRef, text, click } = mount({ tab: 'story', blocker: 'preview' });
        expect(text('[data-testid="story-dev-blocker"]')).toBe('Jumps are off: Leave the map preview first (Return on its banner).');
        await click('[data-play-point="beat:act1.vignette-bell"]');
        expect(dev.jumpTo).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(text('[data-testid="story-dev-status"]')).toBe('Leave the map preview first (Return on its banner).');
    });

    it('the what-changed readout sits in the status area', async () => {
        const { dev, text, refresh } = mount({ tab: 'story' });
        dev.lastChange.set({
            label: 'point 2: A1-6 The evening bell',
            lines: ['Dungeons unlocked: Mt. Blaze.', 'Clears recorded: Mt. Thunder.'],
            diff: {
                beats: { added: [], removed: [] },
                flags: { added: [], removed: [] },
                clears: { added: ['mt-thunder'], removed: [] },
                dungeons: { added: ['mt-blaze'], removed: [] },
                gates: { added: [], removed: [] },
                rank: null,
            },
        });
        await refresh();
        const readout = text('[data-testid="story-dev-change"]');
        expect(readout).toContain('What changed · point 2: A1-6 The evening bell');
        expect(readout).toContain('Dungeons unlocked: Mt. Blaze.');
        expect(readout).toContain('Clears recorded: Mt. Thunder.');
    });
});

describe('StoryDevDialogComponent — the Flags tab', () => {
    it('links a beat or flag to the point of the line that records it, and only then', async () => {
        const { dev, dialogRef, q, click } = mount({ tab: 'flags' });
        await click('[data-testid="story-dev-tab-flags"]');
        // The first point's beat (index 0) is linked too: a zero index is not "no point".
        expect(q('[data-play-beat="act1.first-graypatch"]')).not.toBeNull();
        expect(q('[data-play-beat="act1.vignette-bell"]')).not.toBeNull();
        expect(q('[data-play-beat="act1.awakening"]')).toBeNull();
        expect(q('[data-play-flag="bossFirstMet.mt-blaze"]')).not.toBeNull();
        expect(q('[data-play-flag="stray-flag"]')).toBeNull();
        await click('[data-play-flag="bossFirstMet.mt-blaze"]');
        expect(dev.jumpTo).toHaveBeenCalledWith(1, { travel: true });
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('a toggle writes the record and reports it, playing nothing', async () => {
        const { dev, dialogRef, q, text, click } = mount({ tab: 'flags' });
        await click('[data-testid="story-dev-tab-flags"]');
        const box = q<HTMLInputElement>('[data-beat="act1.vignette-bell"] input')!;
        box.checked = true;
        box.dispatchEvent(new Event('change'));
        await click('[data-testid="story-dev-tab-flags"]');
        expect(dev.setBeat).toHaveBeenCalledWith('act1.vignette-bell', true);
        expect(dev.jumpTo).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(text('[data-testid="story-dev-status"]')).toBe('act1.vignette-bell marked played.');
    });

    it("shows Jirachi's Week and sets, plays or unlocks a day", async () => {
        const { dev, dialogRef, q, text, click } = mount({ tab: 'flags' });
        await click('[data-testid="story-dev-tab-flags"]');
        expect(text('[data-testid="story-dev-jirachi-week"] .note')).toBe('Day 1 played; day 2 waits for the next game day.');

        const pick = q<HTMLSelectElement>('[data-testid="story-dev-week-day"]')!;
        pick.value = '5';
        pick.dispatchEvent(new Event('change'));
        await click('[data-testid="story-dev-week-set"]');
        expect(dev.forceJirachiDay).toHaveBeenCalledWith(5, { travel: false });
        expect(dialogRef.close).not.toHaveBeenCalled();

        await click('[data-testid="story-dev-week-unlock"]');
        expect(dev.unlockNextJirachiDay).toHaveBeenCalledTimes(1);

        await click('[data-testid="story-dev-week-play"]');
        expect(dev.forceJirachiDay).toHaveBeenCalledWith(5, { travel: true });
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });
});
