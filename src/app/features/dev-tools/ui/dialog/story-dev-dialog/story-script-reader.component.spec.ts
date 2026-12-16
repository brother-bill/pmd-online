import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { enNode } from '../../../../../../testing/en-pack';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { STORY_SCRIPT } from '../../../../town/lib/story-script/story-script-catalog';
import type { ScriptSection } from '../../../../town/lib/story-script/story-script-catalog';
import type { StoryStep } from '../../../../town/lib/story-stage/story-timeline';
import { StoryScriptReaderComponent } from './story-script-reader.component';
import { plainStoryText } from '../../../../story/ui/dialog/story-text-dialog/story-markup';

/**
 * The Script tab's reader (owner 2026-11-03: "showcase the entire story for
 * me from start to finish"): speakers named, cast params filled, choices
 * under their prompt, and a key the pack lacks shown raw instead of a blank
 * or a throw.
 */

/** ngx-translate's contract: a missing key comes back AS the key; an unfilled `{{x}}` stays. */
function instant(key: string, params: Record<string, string> = {}): unknown {
    const node = enNode(key);
    if (typeof node !== 'string') return node === undefined ? key : node;
    return node.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => params[name] ?? match);
}

const STEPS = [
    { kind: 'beat', index: 4, beat: { id: 'act1.alakazam-sighting' }, adds: { beats: ['act1.alakazam-sighting'], clears: [], flags: [], grants: [] } },
] as unknown as StoryStep[];

async function mount(sections?: readonly ScriptSection[], cast = true) {
    TestBed.configureTestingModule({
        imports: [StoryScriptReaderComponent],
        providers: [
            { provide: TranslationService, useValue: { instant } },
            {
                provide: StoryStateService,
                useValue: {
                    cast: async () =>
                        cast
                            ? { current: { hero: { name: 'Pikachu', species: 'Pikachu' }, partner: { name: 'Eevee', species: 'Eevee' } } }
                            : null,
                    speciesName: (species: string) => `${species}`,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(StoryScriptReaderComponent);
    fixture.componentRef.setInput('steps', STEPS);
    if (sections) fixture.componentRef.setInput('sections', sections);
    const jumps: number[] = [];
    fixture.componentInstance.jump.subscribe(index => jumps.push(index));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rows = (sceneId: string) =>
        [...root.querySelectorAll(`[data-script-scene="${sceneId}"] .script-row`)].map(li => li.textContent!.replace(/\s+/g, ' ').trim());
    return { fixture, root, rows, jumps };
}

afterEach(() => TestBed.resetTestingModule());

describe('StoryScriptReaderComponent', () => {
    it('reads Team Alakazam as a screenplay, the cast named from the save', async () => {
        const { rows } = await mount();
        const lines = rows('team-alakazam');
        // The rows are read with their whitespace folded; a haiku's line breaks fold with them.
        const folded = (key: string) => (instant(key) as string).replace(/\s+/g, ' ');
        expect(lines).toContain(`Alakazam: ${folded('story.act1.alakazam.meet.1')}`);
        expect(lines).toContain(`Charizard: ${instant('story.act1.alakazam.walk.2')}`);
        expect(lines).toContain(`Eevee: ${instant('story.act1.alakazam.after.1', { player: 'Pikachu', partner: 'Eevee' })}`);
        // The pointer to the guild desk (owner 2026-11-22), then it ends on the
        // stairs beside it, whose lamps come on (doc 87 §3.3, #6236).
        expect(lines.at(-3)).toBe(`Eevee: ${instant('story.act1.alakazam.after.2', { player: 'Pikachu', partner: 'Eevee', way: 'southeast' })}`);
        expect(lines.at(-1)).toBe(`Eevee: ${instant('story.act1.alakazam.after.3')}`);
        expect(lines[0]).toMatch(/^\(A flash at the dungeon gate/);
    });

    it("keeps a haiku's three lines apart, as the story box does (#5072 R33)", async () => {
        const { root } = await mount();
        const haiku = [...root.querySelectorAll('[data-script-scene="team-alakazam"] .script-row .line')].find(
            line => line.textContent === instant('story.act1.alakazam.meet.1'),
        );
        expect(haiku?.textContent?.split('\n')).toHaveLength(3);
        expect(getComputedStyle(haiku!).whiteSpace).toBe('pre-line');
    });

    it('prints a line as the player reads it, the box\'s markup tags taken out (#5072 R32)', async () => {
        const { rows } = await mount();
        const raw = instant('story.act1.guild.forms.1') as string;
        expect(raw).toContain('[key]');
        const lines = rows('guild-induction');
        expect(lines).toContain(`Sentret: ${plainStoryText(raw)}`);
        expect(lines.some(line => line.includes('[key]') || line.includes('[/key]'))).toBe(false);
    });

    it('marks the Lantern Festival\'s overhead lines as bubbles, and only those (A2-4b)', async () => {
        const { rows } = await mount();
        const lines = rows('act2-jirachi-day-4');
        const bubbled = lines.filter(line => line.endsWith(' bubble'));
        expect(bubbled).toHaveLength(10);
        expect(bubbled).toContain(`Chime: ${instant('story.act2.festival.crowd.chime.1')} bubble`);
        expect(lines).toContain(`Persian: ${instant('story.act2.festival.crowd.persian.1')}`);
    });

    it('says Hero and Partner when the save has no cast', async () => {
        const { rows } = await mount(undefined, false);
        expect(rows('team-alakazam').at(-1)).toMatch(/^Partner: /);
    });

    it('names the cast from the save, or as Hero and Partner when toggled off', async () => {
        const { rows, root, fixture } = await mount();
        expect(rows('home-arrival')[0]).toMatch(/^Eevee: /);
        root.querySelector<HTMLButtonElement>('[data-testid="story-script-names"]')!.click();
        fixture.detectChanges();
        expect(rows('home-arrival')[0]).toMatch(/^Partner: /);
    });

    it('indents a choice: the prompt, each option, its replies', async () => {
        const { root } = await mount();
        const bell = [...root.querySelectorAll('[data-script-scene="vignette-bell"] .script-row')] as HTMLElement[];
        const prompt = bell.find(li => li.classList.contains('prompt'))!;
        expect(prompt.textContent).toContain(instant('story.act1.bell.5') as string);
        const options = bell.filter(li => li.classList.contains('option'));
        expect(options.map(li => li.textContent!.trim())).toEqual([
            `▸ Option: “${instant('story.act1.bell.5-opt.ask')}”`,
            `▸ Option: “${instant('story.act1.bell.5-opt.wait')}”`,
            `▸ Option: “${instant('story.act1.bell.5-opt.sit-closer')}”`,
        ]);
        expect(options[0].style.marginInlineStart).toBe('1.5em');
    });

    it('shows a missing key raw and marked, never a blank or a throw', async () => {
        const { rows } = await mount([
            { id: 'x', title: 'Pending', scenes: [{ id: 'pending', title: 'Pending', where: 'Nowhere', entries: [{ speaker: 'Lugia', key: 'story.keeper.nobody.1' }] }] },
        ]);
        expect(rows('pending')).toEqual(['Lugia: story.keeper.nobody.1 missing key']);
    });

    it('Play on a scene emits the point that records its beat; a scene with no point has no Play', async () => {
        const { root, jumps } = await mount();
        expect(root.querySelector('[data-script-play="team-alakazam"]')).not.toBeNull();
        expect(root.querySelector('[data-script-play="tutorial-party-deferral"]')).toBeNull();
        root.querySelector<HTMLButtonElement>('[data-script-play="team-alakazam"]')!.click();
        expect(jumps).toEqual([4]);
    });

    it('lists every scene of the script', async () => {
        const { root } = await mount();
        const count = STORY_SCRIPT.reduce((n, section) => n + section.scenes.length, 0);
        expect(root.querySelectorAll('[data-script-scene]').length).toBe(count);
    });
});
