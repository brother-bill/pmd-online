import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MusicService } from '../../../../../core/services/music/music.service';
import { NORTH_BGM, STORY_SCORE_BGM } from '../../../../../shared/config/music-registry';
import { RESTAURANT_LOST_STING } from '../../../../restaurant/scenes/radio/radio-track';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { MUSIC_NOTES_KEY } from '../../../services/music-page/music-notes.service';
import { MUSIC_PASS } from '../../../lib/music-page/music-pass';
import { musicUsage } from '../../../lib/music-page/music-usage';
import { MusicPageDialogComponent } from './music-page-dialog.component';

/**
 * Dev tools → Music → Music page (owner R19): every track by the owner's
 * number with the owner's notes, where it plays, Play / Stop, editing that
 * persists, the R20 flags, and the scene's music given back on close.
 */

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

function fakeMusic(current: string | null) {
    const track = signal<string | null>(current);
    return {
        track: track.asReadonly(),
        current: () => track(),
        play: vi.fn(async (id: string) => {
            track.set(id);
            return 'playing' as const;
        }),
        stop: vi.fn(async () => {
            track.set(null);
        }),
    };
}

async function mount(opts: { gate?: boolean; playing?: string | null } = {}) {
    const music = fakeMusic(opts.playing ?? null);
    TestBed.configureTestingModule({
        imports: [MusicPageDialogComponent],
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => opts.gate ?? true } },
            { provide: MusicService, useValue: music },
            { provide: DialogService, useValue: { walkFocus: vi.fn() } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(MusicPageDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await settle();
    const rows = () => [...root.querySelectorAll<HTMLElement>('li[data-track-id]')];
    const row = (id: string) => root.querySelector<HTMLElement>(`li[data-track-id="${id}"]`);
    const open = async (id: string) => {
        row(id)!.querySelector<HTMLButtonElement>('button.pick')!.click();
        await settle();
        return row(id)!;
    };
    return {
        root,
        fixture,
        music,
        rows,
        row,
        open,
        byTestId: (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`),
        cleanup: () => {
            fixture.destroy();
            root.remove();
        },
    };
}

afterEach(() => vi.restoreAllMocks());

/** jsdom's Blob has no text(). */
function blobText(blob: Blob): Promise<string> {
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(blob);
    });
}

const FAVORITE = MUSIC_PASS.find(r => r.favorite)!;
const TAGGED = MUSIC_PASS.find(r => r.tags.length >= 2 && r.vibe)!;

describe('the Music page', () => {
    it('lists every track of the pass by the owner\'s number, then what the game plays from outside it', async () => {
        const page = await mount();
        try {
            const ids = page.rows().map(li => li.dataset['trackId']);
            expect(ids.slice(0, MUSIC_PASS.length)).toEqual(MUSIC_PASS.map(r => r.id));
            const extras = ids.slice(MUSIC_PASS.length);
            expect(extras).toContain('feature/personality-quiz/quiz-music.mp3');
            expect(extras).toContain(RESTAURANT_LOST_STING);
            expect(page.row(RESTAURANT_LOST_STING)!.querySelector('.meta')?.textContent).toContain('outside the listening pass');
            const first = page.row(MUSIC_PASS[0].id)!;
            expect(first.querySelector('.pick')?.textContent).toContain(`${MUSIC_PASS[0].n}.`);
            expect(first.querySelector('.meta')?.textContent).toContain(MUSIC_PASS[0].tags.join(', '));
            // Every control is ngx-ui's game button: the game focus ring, and the d-pad walk.
            for (const button of page.root.querySelectorAll('button')) expect(button.hasAttribute('libgamebtn'), button.textContent ?? '').toBe(true);
        } finally {
            page.cleanup();
        }
    });

    it('keeps search and filters in the pinned header and Export / Import in the footer', async () => {
        const page = await mount();
        try {
            expect(page.byTestId('music-search')?.closest('.frame-head')).not.toBeNull();
            expect(page.byTestId('music-filter-all')?.closest('.frame-head')).not.toBeNull();
            expect(page.byTestId('music-export')?.closest('.frame-foot')).not.toBeNull();
            expect(page.byTestId('music-import')?.closest('.frame-foot')).not.toBeNull();
            expect(page.byTestId('music-rows')?.closest('.frame-body')).not.toBeNull();
            expect(page.row(MUSIC_PASS[0].id)!.querySelector('.meta')?.textContent).toContain('Rescue Team DX');
        } finally {
            page.cleanup();
        }
    });

    it('shows a favorite\'s star, and filters favorites, flagged tracks and tracks with no notes', async () => {
        const page = await mount();
        try {
            expect(page.row(FAVORITE.id)!.querySelector('.star')).not.toBeNull();
            page.byTestId('music-filter-favorites')!.click();
            await settle();
            expect(page.rows()).toHaveLength(MUSIC_PASS.filter(r => r.favorite).length);
            expect(page.byTestId('music-filter-favorites')!.getAttribute('aria-pressed')).toBe('true');

            page.byTestId('music-filter-flagged')!.click();
            await settle();
            expect(page.rows().map(li => li.dataset['trackId'])).toContain(STORY_SCORE_BGM.powerOfDarkness);

            page.byTestId('music-filter-undescribed')!.click();
            await settle();
            expect(page.rows().length).toBe(MUSIC_PASS.filter(r => r.tags.length === 0 && !r.vibe).length);
        } finally {
            page.cleanup();
        }
    });

    it('searches by number, tag, vibe and place', async () => {
        const page = await mount();
        try {
            const search = page.byTestId('music-search') as HTMLInputElement;
            search.value = 'guild grounds';
            search.dispatchEvent(new Event('input'));
            await settle();
            const ids = page.rows().map(li => li.dataset['trackId']);
            expect(ids).toContain(NORTH_BGM);
            expect(ids.length).toBeLessThan(10);
            expect(musicUsage().get(NORTH_BGM)?.some(u => u.where === 'Guild Grounds')).toBe(true);

            search.value = `#${TAGGED.n}`;
            search.dispatchEvent(new Event('input'));
            await settle();
            expect(page.rows().map(li => li.dataset['trackId'])).toContain(TAGGED.id);
        } finally {
            page.cleanup();
        }
    });

    it('a row opens its editor: where it plays, and the owner\'s flag on a flagged story point', async () => {
        const page = await mount();
        try {
            const li = await page.open(STORY_SCORE_BGM.powerOfDarkness);
            expect(li.querySelector('button.pick')?.getAttribute('aria-expanded')).toBe('true');
            expect(li.querySelector('[data-testid="music-flag"]')?.textContent).toMatch(/hub world music/);
            expect(li.querySelector('[data-testid="music-where"]')?.textContent).toMatch(/A3-3b/);
        } finally {
            page.cleanup();
        }
    });

    it('Play and Stop go through MusicService, and closing gives the scene its music back', async () => {
        const page = await mount({ playing: 'rescue_team_dx/1-13-pokemon-square' });
        try {
            const li = await page.open(TAGGED.id);
            const play = li.querySelector<HTMLButtonElement>('[data-testid="music-play"]')!;
            play.click();
            await settle();
            expect(page.music.play).toHaveBeenCalledWith(TAGGED.id, { loop: true, crossfadeMs: 300 });
            expect(play.textContent?.trim()).toBe('Stop');
            expect(page.byTestId('music-status')?.textContent).toContain(`Playing ${TAGGED.n}.`);
            play.click();
            await settle();
            expect(page.music.stop).toHaveBeenCalled();

            play.click();
            await settle();
            page.fixture.destroy();
            expect(page.music.play).toHaveBeenLastCalledWith('rescue_team_dx/1-13-pokemon-square', { loop: true, crossfadeMs: 300 });
        } finally {
            page.root.remove();
        }
    });

    it('leaves the music alone on close when nothing was previewed', async () => {
        const page = await mount({ playing: 'rescue_team_dx/1-13-pokemon-square' });
        page.cleanup();
        expect(page.music.play).not.toHaveBeenCalled();
        expect(page.music.stop).not.toHaveBeenCalled();
    });

    it('edits favorite, tags and vibe, persists them, and reverts to the pass', async () => {
        const page = await mount();
        try {
            const li = await page.open(TAGGED.id);
            li.querySelector<HTMLButtonElement>('[data-testid="music-favorite"]')!.click();
            await settle();
            const dropped = TAGGED.tags[0];
            li.querySelector<HTMLButtonElement>(`button.tag[data-tag="${dropped}"]`)!.click();
            await settle();
            const newTag = li.querySelector<HTMLInputElement>('[data-testid="music-new-tag"]')!;
            newTag.value = 'Owner Pick';
            newTag.dispatchEvent(new Event('input'));
            newTag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            await settle();
            const vibe = li.querySelector<HTMLTextAreaElement>('[data-testid="music-vibe"]')!;
            vibe.value = 'rewritten by the owner';
            vibe.dispatchEvent(new Event('input'));
            await settle();

            const saved = JSON.parse(localStorage.getItem(MUSIC_NOTES_KEY)!)[TAGGED.id];
            expect(saved.favorite).toBe(!TAGGED.favorite);
            expect(saved.tags).toEqual([...TAGGED.tags.slice(1), 'owner pick']);
            expect(saved.vibe).toBe('rewritten by the owner');
            expect(li.querySelector('.meta')?.textContent).toContain('edited here');
            expect(li.querySelector(`button.tag[data-tag="owner pick"]`)?.getAttribute('aria-pressed')).toBe('true');

            li.querySelector<HTMLButtonElement>('[data-testid="music-revert"]')!.click();
            await settle();
            expect(JSON.parse(localStorage.getItem(MUSIC_NOTES_KEY)!)).toEqual({});
            expect(li.querySelector<HTMLTextAreaElement>('[data-testid="music-vibe"]')!.value).toBe(TAGGED.vibe);
        } finally {
            page.cleanup();
        }
    });

    it('exports every track in the owner\'s shape, and imports one back', async () => {
        const created: Blob[] = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
            created.push(blob as Blob);
            return 'blob:music';
        });
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        const page = await mount();
        try {
            page.byTestId('music-export')!.click();
            await settle();
            const rows = JSON.parse(await blobText(created[0])) as { n: number; id: string; vibe: string }[];
            expect(rows).toHaveLength(MUSIC_PASS.length);
            expect(page.byTestId('music-status')?.textContent).toContain(`Exported ${MUSIC_PASS.length} tracks`);

            rows[0].vibe = 'from the listening page';
            const input = page.root.querySelector<HTMLInputElement>('input[type="file"]')!;
            // A File as the browser hands it over (jsdom's has no text()).
            const file = { name: 'notes.json', text: async () => JSON.stringify(rows) };
            Object.defineProperty(input, 'files', { configurable: true, value: [file] });
            input.dispatchEvent(new Event('change'));
            await settle();
            expect(page.byTestId('music-status')?.textContent).toContain(`${MUSIC_PASS.length} tracks read, 1 changed`);
            expect(JSON.parse(localStorage.getItem(MUSIC_NOTES_KEY)!)[MUSIC_PASS[0].id].vibe).toBe('from the listening page');
        } finally {
            page.cleanup();
        }
    });

    it('a player who reaches it some other way sees a locked notice and no tracks', async () => {
        const page = await mount({ gate: false });
        try {
            expect(page.rows()).toHaveLength(0);
            expect(page.root.textContent).toContain('developer tool');
        } finally {
            page.cleanup();
        }
    });
});
