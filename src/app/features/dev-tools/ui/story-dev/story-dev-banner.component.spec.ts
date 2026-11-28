import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../../shared/enums/scenes';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { StoryDevService } from '../../services/story-dev/story-dev.service';
import type {
    StoryDevChangeReport,
    StoryDevOutcome,
    StoryDevProgress,
} from '../../services/story-dev/story-dev.service';
import type { ArrivalExpectation } from '../../lib/story-dev/story-dev-arrival';
import type { StoryPointRow } from '../../lib/story-dev/story-dev-catalog';
import { STORY_DEV_BANNER_COLLAPSED_KEY, StoryDevBannerComponent } from './story-dev-banner.component';

/**
 * The dev-slot banner (owner 2026-11-01): fast switching along the line
 * from the world (Back / Replay / Next, each naming its point), one strip
 * while a travel runs (with Cancel), what did not come up with Retry, what
 * the landed point waits for, and the last write's what-changed readout. No
 * control is ever greyed: a way on that does not exist is not shown.
 */

const ROWS: StoryPointRow[] = [
    { id: 'beat:a', index: 0, kind: 'beat', group: 'act1', chapter: 'A1-5', title: 'The first graypatch', note: '', cutscene: true, beatId: 'a' },
    { id: 'beat:b', index: 1, kind: 'beat', group: 'act1', chapter: 'A1-6', title: 'The evening bell', note: '', cutscene: true, beatId: 'b' },
    { id: 'boss:western-cave', index: 2, kind: 'boss', group: 'dungeons', chapter: 'Boss', title: 'Mewtwo at Western Cave', note: '', cutscene: true, dungeonId: 'western-cave', bossOutro: true },
];

function mount(opts: { point?: number | null; quest?: string | null; sceneKey?: Scenes; dialogsOpen?: boolean } = {}) {
    const active = signal(true);
    const point = signal<number | null>(opts.point ?? null);
    const quest = signal<string | null>(opts.quest ?? null);
    const progress = signal<StoryDevProgress | null>(null);
    const elapsedMs = signal(0);
    const outcome = signal<StoryDevOutcome | null>(null);
    const arrival = signal<ArrivalExpectation | null>(null);
    const lastChange = signal<StoryDevChangeReport | null>(null);
    const dev = {
        active,
        point,
        quest,
        progress,
        elapsedMs,
        outcome,
        arrival,
        lastChange,
        points: () => ROWS,
        questTitle: (id: string) => (id === 'whismur-frosty-echo' ? 'Echoes in the Frost' : id),
        cancel: vi.fn(),
        retry: vi.fn(async () => null),
        jumpTo: vi.fn(async (_index: number, _opts: { travel: boolean }) => null),
        playBossOutro: vi.fn(async (_index: number) => null),
        restoreRealSave: vi.fn(async () => true),
        leaveDungeonIfIn: vi.fn(async () => undefined),
    };
    const dialogs = { hasOpenDialogs: () => opts.dialogsOpen ?? false, closeAll: vi.fn(), open: vi.fn() };
    TestBed.configureTestingModule({
        imports: [StoryDevBannerComponent],
        providers: [
            { provide: StoryDevService, useValue: dev },
            { provide: DialogService, useValue: dialogs },
            { provide: SceneService, useValue: { currentScene: () => ({ scene: { key: opts.sceneKey ?? Scenes.HubWorld } }) } },
        ],
    });
    const fixture = TestBed.createComponent(StoryDevBannerComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const byId = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const text = (id: string) => byId(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const click = (id: string) => {
        byId(id)!.click();
        fixture.detectChanges();
    };
    const refresh = () => fixture.detectChanges();
    return { dev, dialogs, root, byId, text, click, refresh };
}

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(STORY_DEV_BANNER_COLLAPSED_KEY);
    vi.restoreAllMocks();
});

describe('StoryDevBannerComponent — switching along the line', () => {
    it('at a middle point: Back and Next name their points, Replay names this one; the label says where the slot is', () => {
        const { text, byId } = mount({ point: 1 });
        expect(text('story-dev-banner')).toContain('point 2: A1-6 The evening bell');
        expect(text('story-dev-banner-back')).toBe('Back: A1-5');
        expect(byId('story-dev-banner-back')?.getAttribute('aria-label')).toBe('Back to point 1: A1-5 The first graypatch');
        expect(text('story-dev-banner-replay')).toBe('Replay');
        expect(byId('story-dev-banner-replay')?.getAttribute('aria-label')).toBe('Replay point 2: A1-6 The evening bell');
        // A boss row has no chapter number: its title is the short name.
        expect(text('story-dev-banner-next')).toBe('Next: Mewtwo at Western Cave');
    });

    it('Back, Replay and Next play that point through the service, closing whatever is open first', () => {
        const { dev, dialogs, click } = mount({ point: 1 });
        click('story-dev-banner-back');
        click('story-dev-banner-replay');
        click('story-dev-banner-next');
        expect(dev.jumpTo.mock.calls.map(([index]) => index)).toEqual([0, 1, 2]);
        expect(dev.jumpTo).toHaveBeenLastCalledWith(2, { travel: true });
        expect(dialogs.closeAll).toHaveBeenCalledTimes(3);
    });

    it('at a boss point, Play the outro plays its post-battle scene from the same save each press; other points have none (R78)', () => {
        const plain = mount({ point: 1 });
        expect(plain.byId('story-dev-banner-outro')).toBeNull();
        TestBed.resetTestingModule();
        const { dev, dialogs, byId, click } = mount({ point: 2 });
        expect(byId('story-dev-banner-outro')?.getAttribute('aria-label')).toBe('Play the outro of point 3: Boss Mewtwo at Western Cave');
        click('story-dev-banner-outro');
        click('story-dev-banner-outro');
        expect(dev.playBossOutro.mock.calls).toEqual([[2], [2]]);
        expect(dev.jumpTo).not.toHaveBeenCalled();
        expect(dialogs.closeAll).toHaveBeenCalledTimes(2);
    });

    it('at the first point there is no Back; at the last, no Next; at the end of the line only Back', () => {
        const first = mount({ point: 0 });
        expect(first.byId('story-dev-banner-back')).toBeNull();
        expect(first.byId('story-dev-banner-next')).not.toBeNull();
        TestBed.resetTestingModule();
        const last = mount({ point: 2 });
        expect(last.byId('story-dev-banner-next')).toBeNull();
        expect(last.byId('story-dev-banner-replay')).not.toBeNull();
        TestBed.resetTestingModule();
        const end = mount({ point: 3 });
        expect(end.text('story-dev-banner')).toContain('whole line played');
        expect(end.text('story-dev-banner-back')).toBe('Back: Mewtwo at Western Cave');
        expect(end.byId('story-dev-banner-replay')).toBeNull();
        expect(end.byId('story-dev-banner-next')).toBeNull();
    });

    it('at a quest, the label names the quest and the line controls are not offered', () => {
        const { text, byId } = mount({ quest: 'whismur-frosty-echo' });
        expect(text('story-dev-banner')).toContain('quest "Echoes in the Frost"');
        expect(byId('story-dev-banner-back')).toBeNull();
        expect(byId('story-dev-banner-replay')).toBeNull();
        expect(byId('story-dev-banner-next')).toBeNull();
        expect(byId('story-dev-banner-restore')).not.toBeNull();
    });

    it('Back to square is offered in a dungeon only', () => {
        const hub = mount({ point: 1 });
        expect(hub.byId('story-dev-banner-square')).toBeNull();
        TestBed.resetTestingModule();
        const dungeon = mount({ point: 1, sceneKey: Scenes.Dungeon });
        dungeon.click('story-dev-banner-square');
        expect(dungeon.dev.leaveDungeonIfIn).toHaveBeenCalledTimes(1);
    });

    it('steps aside while a dialog owns the screen', () => {
        const { byId } = mount({ point: 1, dialogsOpen: true });
        expect(byId('story-dev-banner')).toBeNull();
    });
});

describe('StoryDevBannerComponent — the strip', () => {
    it('while a travel runs: its label with the seconds, and Cancel; nothing else to press', () => {
        const { dev, text, byId, click, refresh } = mount({ point: 1 });
        dev.progress.set({ label: 'Traveling to Mt. Thunder 3F', phase: 'travelling', startedAt: 0 });
        dev.elapsedMs.set(8_400);
        refresh();
        expect(text('story-dev-banner-progress')).toBe('Traveling to Mt. Thunder 3F… (8s)');
        expect(byId('story-dev-banner-next')).toBeNull();
        expect(byId('story-dev-banner-restore')).toBeNull();
        expect(byId('story-dev-banner-panel')).toBeNull();
        click('story-dev-banner-cancel');
        expect(dev.cancel).toHaveBeenCalledTimes(1);
    });

    it('when a travel did not land: what did not come up, why, and Retry', () => {
        const { dev, text, click, refresh } = mount({ point: 1 });
        dev.outcome.set({ label: 'Traveling to Mt. Thunder 3F', refusal: 'travel' });
        refresh();
        expect(text('story-dev-banner-outcome')).toContain('Traveling to Mt. Thunder 3F did not land: The save is written, but the scene did not come up in time.');
        click('story-dev-banner-retry');
        expect(dev.retry).toHaveBeenCalledTimes(1);
        // The line controls stay: Retry is one way on, Next is another.
        expect(text('story-dev-banner-next')).toBe('Next: Mewtwo at Western Cave');
    });

    it('once landed: what the point waits for, in warning colour when nothing will fire', () => {
        const { dev, byId, text, refresh } = mount({ point: 1 });
        dev.arrival.set({ canFire: true, text: 'Waiting for: square entry.' });
        refresh();
        expect(text('story-dev-banner-arrival')).toBe('Waiting for: square entry.');
        expect(byId('story-dev-banner-arrival')?.classList.contains('warn')).toBe(false);
        dev.arrival.set({ canFire: false, text: 'Nothing will play here: b is already marked played.' });
        refresh();
        expect(byId('story-dev-banner-arrival')?.classList.contains('warn')).toBe(true);
        expect(byId('story-dev-banner-retry')).toBeNull();
    });

    it('keeps the last what-changed readout under the controls', () => {
        const { dev, text, refresh } = mount({ point: 1 });
        dev.lastChange.set({
            label: 'point 2: A1-6 The evening bell',
            lines: ['Dungeons unlocked: Mt. Blaze.', 'Beats set: act1.first-graypatch.'],
            diff: {
                beats: { added: ['act1.first-graypatch'], removed: [] },
                flags: { added: [], removed: [] },
                clears: { added: [], removed: [] },
                dungeons: { added: ['mt-blaze'], removed: [] },
                gates: { added: [], removed: [] },
                rank: null,
            },
        });
        refresh();
        expect(text('story-dev-banner-change')).toContain('What changed · point 2: A1-6 The evening bell');
        expect(text('story-dev-banner-change')).toContain('Dungeons unlocked: Mt. Blaze.');
    });

    it('every control is a lib button, so the keyboard and the pad reach it with the ring', () => {
        const { dev, root, refresh } = mount({ point: 1, sceneKey: Scenes.Dungeon });
        dev.outcome.set({ label: 'x', refusal: 'failed' });
        refresh();
        const buttons = [...root.querySelectorAll('button')];
        expect(buttons.length).toBeGreaterThanOrEqual(6);
        for (const button of buttons) {
            expect(button.hasAttribute('libgamebtn'), button.textContent ?? '').toBe(true);
            expect(button.disabled, button.textContent ?? '').toBe(false);
        }
    });
});

describe('StoryDevBannerComponent — collapse / expand (owner 2026-11-04)', () => {
    it('starts expanded: Hide names what it folds and points at the body it controls', () => {
        const { byId } = mount({ point: 1 });
        const toggle = byId('story-dev-banner-toggle')!;
        expect(toggle.hasAttribute('libgamebtn')).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(toggle.getAttribute('aria-label')).toBe('Hide dev panel');
        expect(toggle.getAttribute('aria-controls')).toBe('story-dev-banner-body');
        expect(byId('story-dev-banner-body')!.id).toBe('story-dev-banner-body');
        expect(byId('story-dev-banner-body')!.hidden).toBe(false);
        expect(byId('story-dev-banner-next')).not.toBeNull();
    });

    it('Hide folds it to one chip in the same corner; Show brings every control back', () => {
        const { byId, text, click } = mount({ point: 1 });
        click('story-dev-banner-toggle');
        const toggle = byId('story-dev-banner-toggle')!;
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(toggle.hasAttribute('aria-label')).toBe(false);
        expect(text('story-dev-banner-toggle')).toBe('Show dev panel');
        expect(byId('story-dev-banner-body')!.hidden).toBe(true);
        expect(byId('story-dev-banner')!.classList.contains('collapsed')).toBe(true);
        expect(byId('story-dev-banner')!.querySelector('.head .text')).toBeNull();

        click('story-dev-banner-toggle');
        expect(byId('story-dev-banner-toggle')!.getAttribute('aria-expanded')).toBe('true');
        expect(byId('story-dev-banner-body')!.hidden).toBe(false);
        expect(text('story-dev-banner')).toContain('Dev save slot');
    });

    it('the folded chip still says a travel is under way', () => {
        const { dev, text, click, refresh } = mount({ point: 1 });
        click('story-dev-banner-toggle');
        dev.progress.set({ label: 'Traveling to A1-6', phase: 'travelling', startedAt: 0 });
        refresh();
        expect(text('story-dev-banner-toggle')).toBe('Show dev panel · working');
    });

    it('remembers the choice per viewer across reloads', () => {
        const first = mount({ point: 1 });
        first.click('story-dev-banner-toggle');
        expect(localStorage.getItem(STORY_DEV_BANNER_COLLAPSED_KEY)).toBe('1');
        TestBed.resetTestingModule();

        const second = mount({ point: 1 });
        expect(second.byId('story-dev-banner-toggle')!.getAttribute('aria-expanded')).toBe('false');
        second.click('story-dev-banner-toggle');
        expect(localStorage.getItem(STORY_DEV_BANNER_COLLAPSED_KEY)).toBeNull();
    });

    it('storage that throws reads as expanded and the toggle still works for the page', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        const { byId, click } = mount({ point: 1 });
        expect(byId('story-dev-banner-toggle')!.getAttribute('aria-expanded')).toBe('true');
        click('story-dev-banner-toggle');
        expect(byId('story-dev-banner-toggle')!.getAttribute('aria-expanded')).toBe('false');
    });
});
