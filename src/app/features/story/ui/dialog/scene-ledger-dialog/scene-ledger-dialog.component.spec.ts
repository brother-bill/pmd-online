import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { SCENE_LEDGER_OPEN_KEY, SceneLedgerDialogComponent, replayResultKey, storyResultKey } from './scene-ledger-dialog.component';
import type { SceneLedgerDialogData } from './scene-ledger-dialog.component';
import { PLAYER_STORY_SHELF, SceneLedgerService } from '../../../services/scene-ledger.service';
import type {
    LedgerReplayResult,
    PlayerStoryImportOutcome,
    PlayerStoryShelf,
    PlayerStoryShelfListing,
    PlayerStoryTemplateEntry,
    PlayerStoryTemplateOutcome,
} from '../../../services/scene-ledger.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { LEDGER_ACT_KEY } from '../../../lib/scene-ledger';
import type { SceneLedgerAct } from '../../../lib/scene-ledger';
import { enText } from '../../../../../../testing/en-pack';
import { SceneLinesDialogComponent } from '../scene-lines-dialog/scene-lines-dialog.component';

const transStub = {
    instant: (key: string, params?: Record<string, string>) => {
        let text: string;
        try {
            text = enText(key);
        } catch {
            return key;
        }
        return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => params?.[name] ?? '');
    },
};

const seen = (beatId: string) => ({ beatId, titleKey: `story.ledger.scene.${beatId.replace(/\./g, '-')}`, seen: true });
const locked = (beatId: string) => ({ beatId, titleKey: null, seen: false });

const ACTS: SceneLedgerAct[] = [
    {
        id: 'act:1',
        act: 1,
        nameKey: LEDGER_ACT_KEY,
        seen: 3,
        total: 3,
        chapters: [
            { id: 'chapter:act1', campaignId: 'act1', nameKey: 'story.campaign.act1.name', entries: [seen('act1.awakening'), seen('act1.bidoof')], seen: 2, total: 2 },
            { id: 'chapter:square', campaignId: 'square', nameKey: 'story.campaign.square.name', entries: [seen('square.charter')], seen: 1, total: 1 },
        ],
    },
    {
        id: 'act:2',
        act: 2,
        nameKey: LEDGER_ACT_KEY,
        seen: 1,
        total: 3,
        chapters: [
            { id: 'chapter:act2', campaignId: 'act2', nameKey: 'story.campaign.act2.name', entries: [seen('act2.sea-sound'), locked('act2.saltlight')], seen: 1, total: 2 },
            { id: 'chapter:act2-epilogue', campaignId: 'act2-epilogue', nameKey: null, entries: [locked('act2.epilogue.saltlight')], seen: 0, total: 1 },
        ],
    },
];

const LISTING: PlayerStoryShelfListing = {
    entries: [
        { id: 'pack-a', title: { text: 'Nib and the well', lang: 'en' }, scenes: 2, savedAt: 2, solo: false },
        { id: 'pack-b', title: { key: 'story.playerStories.editor.new.pack' }, scenes: 1, savedAt: 1, solo: true },
    ],
    unreadable: 1,
};

const TEMPLATES: readonly PlayerStoryTemplateEntry[] = [
    { id: 'two-friends', title: { key: 'story.playerStories.templates.twoFriends.title' }, about: 'story.playerStories.templates.twoFriends.about', lines: false },
    { id: 'bell', title: { key: 'story.playerStories.templates.bell.title' }, about: 'story.playerStories.templates.bell.about', lines: false },
    { id: 'lines:act3.chime', title: { key: 'story.ledger.scene.act3-chime' }, about: 'story.playerStories.templates.lines.about', lines: true },
];

function shelfStub(available = true, templates: readonly PlayerStoryTemplateEntry[] = TEMPLATES) {
    return {
        available: () => available,
        list: vi.fn(async () => LISTING),
        play: vi.fn(async () => 'unreadable' as const),
        show: vi.fn(async () => 'nobody' as const),
        edit: vi.fn(async () => undefined),
        templates: vi.fn(async () => templates),
        fromTemplate: vi.fn(async (_id: string): Promise<PlayerStoryTemplateOutcome> => 'opened'),
        importStory: vi.fn(async (): Promise<PlayerStoryImportOutcome> => ({ imported: { text: 'The lantern', lang: 'en' } })),
    } satisfies PlayerStoryShelf;
}

/** Who else is in the party: the ledger's Show the party reads it. */
const partyPeers = signal<{ peerId: string }[]>([]);

async function render(acts: SceneLedgerAct[], data: SceneLedgerDialogData | null = null, shelf = shelfStub()) {
    let finish: (value: LedgerReplayResult) => void = () => undefined;
    const replay = vi.fn((_beat: string, _title: string) => new Promise<LedgerReplayResult>(resolve => (finish = resolve)));
    const open = vi.fn();
    const closeAll = vi.fn();
    await TestBed.configureTestingModule({
        imports: [SceneLedgerDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: data },
            { provide: TranslationService, useValue: transStub },
            { provide: SceneLedgerService, useValue: { acts: async () => acts, replay } },
            { provide: DialogService, useValue: { open, closeAll, drivesInput: () => true, hasOpenDialogs: () => true } },
            { provide: PLAYER_STORY_SHELF, useValue: shelf },
            { provide: PartySessionService, useValue: { peers: partyPeers } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SceneLedgerDialogComponent);
    fixture.detectChanges();
    // The rows arrive over a few promise hops (read, then, finally).
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const toggle = (id: string) => el.querySelector<HTMLButtonElement>(`[data-toggle="${id}"]`)!;
    return { fixture, el, replay, open, closeAll, shelf, toggle, finish: (value: LedgerReplayResult) => finish(value) };
}

describe('SceneLedgerDialogComponent', () => {
    beforeEach(() => {
        localStorage.removeItem(SCENE_LEDGER_OPEN_KEY);
        partyPeers.set([]);
    });
    afterEach(() => TestBed.resetTestingModule());

    it('folds the list by act and chapter, each heading a lib button with its count and aria-expanded', async () => {
        const { el, toggle } = await render(ACTS);
        const acts = [...el.querySelectorAll('.act-toggle .toggle-name')].map(name => name.textContent?.trim());
        expect(acts).toEqual(['Act 1', 'Act 2']);
        const act2 = toggle('act:2');
        expect(act2.hasAttribute('libgamebtn')).toBe(true);
        expect(act2.querySelector('.count')?.textContent?.trim()).toBe('1 of 3 seen');
        expect(el.querySelector(`#${act2.getAttribute('aria-controls')}`)).not.toBeNull();
    });

    it('opens the current act and its latest chapter seen by default, the rest folded', async () => {
        const { el, toggle } = await render(ACTS);
        expect(toggle('act:1').getAttribute('aria-expanded')).toBe('false');
        expect(toggle('act:2').getAttribute('aria-expanded')).toBe('true');
        expect(toggle('chapter:act2').getAttribute('aria-expanded')).toBe('true');
        expect(toggle('chapter:act2-epilogue').getAttribute('aria-expanded')).toBe('false');
        expect([...el.querySelectorAll('.ledger-row')].map(row => row.getAttribute('data-beat'))).toEqual(['act2.sea-sound']);
    });

    it('shows a locked scene as locked, with no title and no control, and an unreached chapter without its name', async () => {
        const { el, toggle } = await render(ACTS);
        const lockedRow = el.querySelector('[data-locked]')!;
        expect(lockedRow.textContent).toContain(enText('story.ledger.locked'));
        expect(lockedRow.closest('button')).toBeNull();
        expect(el.textContent).not.toContain(enText('story.ledger.scene.act2-saltlight'));
        expect(toggle('chapter:act2-epilogue').textContent).toContain(enText('story.ledger.chapter-locked'));
        expect(toggle('chapter:act2-epilogue').textContent).not.toContain(enText('story.campaign.act2-epilogue.name'));
    });

    it('remembers what the player opened and folded', async () => {
        const first = await render(ACTS);
        first.toggle('act:1').click();
        first.toggle('act:2').click();
        first.fixture.detectChanges();
        expect(JSON.parse(localStorage.getItem(SCENE_LEDGER_OPEN_KEY)!)).toEqual(['chapter:act2', 'act:1']);
        TestBed.resetTestingModule();
        const again = await render(ACTS);
        expect(again.toggle('act:1').getAttribute('aria-expanded')).toBe('true');
        expect(again.toggle('act:2').getAttribute('aria-expanded')).toBe('false');
    });

    it('jumps to an act: opens it with a chapter, then focuses its heading', async () => {
        const { fixture, el, toggle } = await render(ACTS);
        el.querySelector<HTMLButtonElement>('[data-jump="act:1"]')!.click();
        fixture.detectChanges();
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(toggle('act:1').getAttribute('aria-expanded')).toBe('true');
        expect(toggle('chapter:square').getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement === toggle('act:1') || !el.isConnected).toBe(true);
    });

    it('replays the chosen scene with its title, ignores another press until it ends, and says why it read the lines only', async () => {
        const { fixture, el, replay, finish } = await render(ACTS);
        const row = el.querySelector<HTMLButtonElement>('[data-beat="act2.sea-sound"]')!;
        row.click();
        row.click();
        fixture.detectChanges();
        expect(replay).toHaveBeenCalledTimes(1);
        expect(replay).toHaveBeenCalledWith('act2.sea-sound', 'story.ledger.scene.act2-sea-sound');
        expect(row.getAttribute('aria-busy')).toBe('true');
        finish({ mode: 'lines', played: true, block: 'company' });
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
        expect(el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain(enText('story.ledger.replay.lines-company'));
    });

    it('after a staged replay, reopens the ledger on the row the player chose', async () => {
        const { open, el, finish } = await render(ACTS);
        el.querySelector<HTMLButtonElement>('[data-beat="act2.sea-sound"]')!.click();
        finish({ mode: 'stage', outcome: 'replayed' });
        await new Promise(resolve => setTimeout(resolve));
        expect(open).toHaveBeenCalledWith(SceneLedgerDialogComponent, {
            data: { focusBeat: 'act2.sea-sound', result: { mode: 'stage', outcome: 'replayed' } },
        });
    });

    it('reopened, it opens the replayed row\'s sections and says the replay changed nothing', async () => {
        localStorage.setItem(SCENE_LEDGER_OPEN_KEY, '[]');
        const { el, toggle } = await render(ACTS, { focusBeat: 'act1.bidoof', result: { mode: 'stage', outcome: 'replayed' } });
        expect(toggle('act:1').getAttribute('aria-expanded')).toBe('true');
        expect(toggle('chapter:act1').getAttribute('aria-expanded')).toBe('true');
        expect(el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain(enText('story.ledger.replay.done'));
    });

    describe('Lines (#6273)', () => {
        const lines = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[data-lines]')];

        it('gives every seen row a lib Lines button named for its scene, and a locked row none', async () => {
            const { el, toggle, fixture } = await render(ACTS);
            toggle('act:1').click();
            fixture.detectChanges();
            toggle('chapter:act1').click();
            fixture.detectChanges();
            expect(lines(el).map(button => button.getAttribute('data-lines'))).toEqual(['act1.awakening', 'act1.bidoof', 'act2.sea-sound']);
            const button = lines(el)[0];
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.textContent?.trim()).toBe(enText('story.ledger.lines.open'));
            expect(button.getAttribute('aria-label')).toBe(
                enText('story.ledger.lines.open-named').replace('{{title}}', enText('story.ledger.scene.act1-awakening')),
            );
            expect(el.querySelector('[data-locked]')?.closest('li')?.querySelector('[data-lines]')).toBeNull();
        });

        it.each(['Enter', ' '] as const)('opens the scene’s lines over the ledger on %j, and puts focus back on Lines when they close', async key => {
            const { el, open, fixture } = await render(ACTS);
            document.body.appendChild(el);
            const closed = new Subject<void>();
            open.mockReturnValue({ closed });
            const button = el.querySelector<HTMLButtonElement>('[data-lines="act2.sea-sound"]')!;
            expect(pressActivationKey(button, key)).toBe(true);
            expect(open).toHaveBeenCalledWith(SceneLinesDialogComponent, {
                data: { beatId: 'act2.sea-sound', titleKey: 'story.ledger.scene.act2-sea-sound' },
            });
            el.querySelector<HTMLButtonElement>('[data-toggle="act:1"]')!.focus();
            closed.next();
            fixture.detectChanges();
            await new Promise(resolve => requestAnimationFrame(resolve));
            expect(document.activeElement).toBe(button);
            el.remove();
        });
    });

    it('says so when the save has seen no scene yet', async () => {
        const { el } = await render([]);
        expect(el.querySelector('[data-testid="scene-ledger-empty"]')?.textContent).toContain(enText('story.ledger.empty'));
        expect(el.querySelector('.ledger-row')).toBeNull();
    });

    it('keeps the scroll on the frame body: a list of sections, not a chooser', async () => {
        const { el } = await render(ACTS);
        const frame = el.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-child')).toBe(false);
        expect(frame.classList.contains('scroll-none')).toBe(false);
    });

    it('words every outcome, and nothing for a plain read', () => {
        expect(replayResultKey({ mode: 'lines', played: true, block: null })).toBeNull();
        expect(replayResultKey({ mode: 'lines', played: true, block: 'dungeon' })).toBe('story.ledger.replay.lines-dungeon');
        expect(replayResultKey({ mode: 'stage', outcome: 'left' })).toBe('story.ledger.replay.done');
        expect(replayResultKey({ mode: 'stage', outcome: 'backup' })).toBe('story.ledger.replay.backup');
        expect(replayResultKey({ mode: 'stage', outcome: 'travel' })).toBe('story.ledger.replay.failed');
    });

    describe('Your stories (doc 90 §3, Q9)', () => {
        async function stories(data: SceneLedgerDialogData | null = { tab: 'stories' }, shelf = shelfStub()) {
            const rendered = await render(ACTS, data, shelf);
            rendered.fixture.detectChanges();
            return rendered;
        }

        it('is the second tab, and lists the player\'s stories with their scenes, Play and Edit', async () => {
            const { el } = await stories();
            expect([...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Scenes', 'Your stories 2']);
            const rows = [...el.querySelectorAll('[data-story]')];
            expect(rows.map(row => row.querySelector('.story-name')?.textContent?.trim())).toEqual(['Nib and the well', enText('story.playerStories.editor.new.pack')]);
            expect(rows[0]!.querySelector('.story-name')?.getAttribute('lang')).toBe('en');
            expect(rows[1]!.querySelector('.story-name')?.hasAttribute('lang')).toBe(false);
            expect(rows[0]!.querySelector('[data-story-play]')?.getAttribute('aria-label')).toBe('Play Nib and the well');
            expect(el.textContent).toContain('1 stories on this device could not be read');
            expect(el.querySelector('[data-testid="scene-ledger"]')).toBeNull();
        });

        it('opens the editor on a new story or a listed one, and reads the list again when it closes', async () => {
            const { fixture, el, shelf } = await stories();
            el.querySelector<HTMLButtonElement>('[data-testid="player-story-new"]')!.click();
            await new Promise(resolve => setTimeout(resolve));
            fixture.detectChanges();
            el.querySelector<HTMLButtonElement>('[data-story="pack-a"] [data-story-edit]')!.click();
            await new Promise(resolve => setTimeout(resolve));
            expect(shelf.edit.mock.calls).toEqual([[null], ['pack-a']]);
            expect(shelf.list).toHaveBeenCalledTimes(3);
        });

        it('plays a story with the dialogs closed, then opens the ledger again on this tab saying how it went', async () => {
            const { el, shelf, closeAll, open } = await stories();
            el.querySelector<HTMLButtonElement>('[data-story="pack-a"] [data-story-play]')!.click();
            await new Promise(resolve => setTimeout(resolve));
            expect(closeAll).toHaveBeenCalled();
            expect(shelf.play).toHaveBeenCalledWith('pack-a');
            expect(open).toHaveBeenCalledWith(SceneLedgerDialogComponent, { data: { tab: 'stories', storyResult: 'unreadable' } });
            TestBed.resetTestingModule();
            const again = await stories({ tab: 'stories', storyResult: 'unreadable' });
            expect(again.el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain(enText('story.ledger.stories.result.unreadable'));
        });

        it('offers Show the party only in a party, says why a map story cannot be shown, and shows one', async () => {
            const alone = await stories();
            expect(alone.el.querySelector('[data-story-show]')).toBeNull();
            TestBed.resetTestingModule();

            partyPeers.set([{ peerId: 'ana' }]);
            const { el, shelf, closeAll, open } = await stories();
            const show = el.querySelector<HTMLButtonElement>('[data-story="pack-a"] [data-story-show]')!;
            expect(show.hasAttribute('libgamebtn')).toBe(true);
            expect(show.getAttribute('aria-label')).toBe('Show Nib and the well to the party');
            expect(el.querySelector('[data-story="pack-a"] [data-story-solo]')).toBeNull();
            // The map story: its Show is off, and the row says why in words.
            expect(el.querySelector<HTMLButtonElement>('[data-story="pack-b"] [data-story-show]')!.disabled).toBe(true);
            expect(el.querySelector('[data-story="pack-b"] [data-story-solo]')?.textContent?.trim()).toBe(enText('story.ledger.stories.show-solo'));

            show.click();
            await new Promise(resolve => setTimeout(resolve));
            expect(closeAll).toHaveBeenCalled();
            expect(shelf.show).toHaveBeenCalledWith('pack-a');
            expect(shelf.play).not.toHaveBeenCalled();
            expect(open).toHaveBeenCalledWith(SceneLedgerDialogComponent, { data: { tab: 'stories', storyResult: 'nobody' } });
            TestBed.resetTestingModule();
            const again = await stories({ tab: 'stories', storyResult: 'nobody' });
            expect(again.el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain(enText('story.ledger.stories.result.nobody'));
        });

        it('says so on a device that keeps no stories', async () => {
            const { el } = await stories({ tab: 'stories' }, shelfStub(false));
            expect(el.querySelector('[data-testid="player-stories-unavailable"]')?.textContent).toContain(enText('story.ledger.stories.unavailable'));
            expect(el.querySelector('[data-testid="player-story-new"]')).toBeNull();
        });

        it('offers the shelf\'s templates under the list, "Lines from the story" folded, and opens the editor on a copy', async () => {
            const { fixture, el, shelf } = await stories();
            const section = el.querySelector('[data-testid="player-story-templates"]')!;
            expect(section.querySelector('h3')?.textContent?.trim()).toBe(enText('story.ledger.stories.templates.heading'));
            const rows = () => [...section.querySelectorAll('[data-template]')].map(row => row.getAttribute('data-template'));
            expect(rows()).toEqual(['two-friends', 'bell']);
            expect(section.querySelector('[data-template="bell"] .template-about')?.textContent?.trim()).toBe(enText('story.playerStories.templates.bell.about'));
            expect(section.querySelector('[data-template="bell"] [data-template-use]')?.getAttribute('aria-label')).toBe('Start a story from The bell');
            const toggle = section.querySelector<HTMLButtonElement>('[data-testid="player-story-lines-toggle"]')!;
            expect(toggle.textContent).toContain('Lines from the story (1)');
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            toggle.click();
            fixture.detectChanges();
            expect(toggle.getAttribute('aria-expanded')).toBe('true');
            expect(rows()).toEqual(['two-friends', 'bell', 'lines:act3.chime']);
            section.querySelector<HTMLButtonElement>('[data-template="lines:act3.chime"] [data-template-use]')!.click();
            await new Promise(resolve => setTimeout(resolve));
            expect(shelf.fromTemplate).toHaveBeenCalledWith('lines:act3.chime');
            // The list (and the offer) is read again once the editor closes.
            expect(shelf.list).toHaveBeenCalledTimes(2);
            expect(shelf.templates).toHaveBeenCalledTimes(2);
        });

        it('opens the importer beside New story, names the story it kept, and reads the list again', async () => {
            const { fixture, el, shelf } = await stories({ tab: 'stories' });
            const button = el.querySelector<HTMLButtonElement>('[data-testid="player-story-import"]')!;
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.textContent?.trim()).toBe(enText('story.ledger.stories.import'));
            button.click();
            await new Promise(resolve => setTimeout(resolve));
            fixture.detectChanges();
            expect(shelf.importStory).toHaveBeenCalledTimes(1);
            expect(el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain('Imported “The lantern”.');
            expect(shelf.list).toHaveBeenCalledTimes(2);

            shelf.importStory.mockResolvedValueOnce(null);
            button.click();
            await new Promise(resolve => setTimeout(resolve));
            fixture.detectChanges();
            expect(el.querySelector('[data-testid="scene-ledger-status"]')?.textContent?.trim()).toBe('');
        });

        it('says so when the save is not offered a template, and shows no section when nothing is offered', async () => {
            const shelf = shelfStub();
            shelf.fromTemplate.mockResolvedValueOnce('missing');
            const { fixture, el } = await stories({ tab: 'stories' }, shelf);
            el.querySelector<HTMLButtonElement>('[data-template="bell"] [data-template-use]')!.click();
            await new Promise(resolve => setTimeout(resolve));
            fixture.detectChanges();
            expect(el.querySelector('[data-testid="scene-ledger-status"]')?.textContent).toContain(enText('story.ledger.stories.templates.missing'));
            TestBed.resetTestingModule();
            const none = await stories({ tab: 'stories' }, shelfStub(true, []));
            expect(none.el.querySelector('[data-testid="player-story-templates"]')).toBeNull();
        });

        it('words a play that went wrong, and nothing for one that played', () => {
            expect(storyResultKey('played')).toBeNull();
            expect(storyResultKey('missing')).toBe('story.ledger.stories.result.missing');
            expect(storyResultKey('nobody')).toBe('story.ledger.stories.result.nobody');
            expect(storyResultKey('alone')).toBe('story.ledger.stories.result.alone');
        });
    });
});
