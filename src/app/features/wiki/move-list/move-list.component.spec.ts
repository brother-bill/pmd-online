import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { onTestFinished } from 'vitest';

import { enTranslation } from '../../../../testing/fakes/translation';
import { moveByName, moveFacts, moveLearners } from '../lib/move-facts';
import type { MoveLearners } from '../lib/move-filter';
import { teamMoves, type TeamMember, type TeamMoves } from '../lib/team-moves';
import { WikiMoveLearnersService } from './move-learners.service';
import { WikiTeamMovesService } from './team-moves.service';
import { LEARNERS_SHOWN, MOVE_LIST_FIRST, MOVE_LIST_MORE, WikiMoveListComponent } from './move-list.component';

/** Fourteen fire Pokémon, more than a list shows unfolded, and one that learns no fire move. */
const SPECIES = [
    'Charmander', 'Charmeleon', 'Charizard', 'Vulpix', 'Growlithe', 'Cyndaquil', 'Quilava', 'Typhlosion',
    'Torchic', 'Slugma', 'Houndour', 'Magby', 'Magmar', 'Chimchar', 'Magikarp',
];
let real: MoveLearners;
beforeAll(async () => { real = await moveLearners(SPECIES); });

type Fixture = ComponentFixture<WikiMoveListComponent>;
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const root = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
const status = (fixture: Fixture) => text(root(fixture).querySelector('[role="status"]'));
const rows = (fixture: Fixture) => [...root(fixture).querySelectorAll<HTMLButtonElement>('.name')];
const row = (fixture: Fixture, name: string) => rows(fixture).find(button => text(button).endsWith(name))!;
const more = (fixture: Fixture, name: string) => document.getElementById(`${row(fixture, name).id}-more`);

async function settle(fixture: Fixture): Promise<void> {
    fixture.detectChanges();
    await fixture.componentInstance.teamLoaded;
    await fixture.componentInstance.learnersLoaded;
    fixture.detectChanges();
    await fixture.whenStable();
}

async function render(load: () => Promise<MoveLearners> = async () => real, team: () => Promise<TeamMoves | null> = async () => null) {
    const service = { species: vi.fn(async () => SPECIES), load: vi.fn(load) };
    await TestBed.configureTestingModule({
        imports: [WikiMoveListComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: TranslateService, useValue: { onLangChange: new Subject() } },
            { provide: WikiMoveLearnersService, useValue: service },
            { provide: WikiTeamMovesService, useValue: { load: team } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(WikiMoveListComponent);
    document.body.append(root(fixture));
    onTestFinished(() => fixture.destroy());
    await settle(fixture);
    return { fixture, service };
}

async function filter(fixture: Fixture, name: string, value: string): Promise<void> {
    const field = root(fixture).querySelector<HTMLInputElement | HTMLSelectElement>(`[data-filter="${name}"]`)!;
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
    await settle(fixture);
}

async function press(fixture: Fixture, button: HTMLElement): Promise<void> {
    button.focus();
    button.click();
    await settle(fixture);
}

describe('WikiMoveListComponent', () => {
    it('starts with the first moves by name, their facts in the game’s words, and says how many there are', async () => {
        const { fixture, service } = await render();
        expect(rows(fixture)).toHaveLength(MOVE_LIST_FIRST);
        expect(status(fixture)).toBe(`${moveFacts().length} moves. Showing the first ${MOVE_LIST_FIRST}.`);
        await filter(fixture, 'name', 'flamethrower');
        const flamethrower = moveByName('Flamethrower')!;
        const cells = [...row(fixture, 'Flamethrower').closest('tr')!.querySelectorAll('td')].map(text);
        expect(cells).toEqual([
            'Type Fire', 'Category Special', `Power ${flamethrower.power}`, 'Accuracy 100%', `PP ${flamethrower.pp}`, 'Range Line 10 tiles',
        ]);
        await filter(fixture, 'name', 'sunny day');
        const sunnyDay = [...row(fixture, 'Sunny Day').closest('tr')!.querySelectorAll('td')].map(text);
        expect(sunnyDay[2]).toBe('Power None');
        expect(sunnyDay[3]).toBe('Accuracy Never misses');
        // Nobody has asked who learns what, so nothing has worked it out.
        expect(service.load).not.toHaveBeenCalled();
    });

    it('opens a move in place on what it does, its range and who learns it, and closes it again', async () => {
        const { fixture } = await render();
        await filter(fixture, 'name', 'flamethrower');
        const button = row(fixture, 'Flamethrower');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        await press(fixture, button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(button);
        const open = more(fixture, 'Flamethrower')!;
        expect(button.getAttribute('aria-controls')).toBe(open.id);
        expect(text(open)).toContain(moveByName('Flamethrower')!.description!);
        expect(text(open)).toContain('Range: A straight line up to 10 tiles, stopping at the first Pokémon');
        expect(text(open)).toContain('Targets: Foes');
        const learners = real.get('flamethrower')!;
        const byLevel = learners.filter(learner => learner.levels.length > 0);
        const level = byLevel.find(learner => learner.species === 'Charmander')!.levels[0];
        if (byLevel.length > LEARNERS_SHOWN) {
            await press(fixture, open.querySelector<HTMLElement>('[data-way="level"]')!);
        }
        expect(text(open)).toContain(`By level: ${byLevel.length} Pokémon`);
        expect([...open.querySelectorAll('li')].map(text).find(line => line.startsWith(`Level ${level}: `))).toContain('Charmander');
        // Everybody the TM works on is a long list: a button until it is asked for.
        const tm = learners.filter(learner => learner.tm);
        expect(tm.length).toBeGreaterThan(LEARNERS_SHOWN);
        const fold = open.querySelector<HTMLElement>('[data-way="tm"]')!;
        expect(text(fold)).toContain(`By TM: ${tm.length} Pokémon`);
        expect(text(open)).not.toContain(tm.map(learner => learner.species).join(', '));
        await press(fixture, fold);
        expect(fold.getAttribute('aria-expanded')).toBe('true');
        expect(text(open)).toContain(tm.map(learner => learner.species).join(', '));
        await press(fixture, button);
        expect(more(fixture, 'Flamethrower')).toBeNull();
        expect(button.hasAttribute('aria-controls')).toBe(false);
    });

    it('keeps one move open when another opens', async () => {
        const { fixture } = await render();
        await filter(fixture, 'name', 'fire');
        await press(fixture, row(fixture, 'Fire Blast'));
        await press(fixture, row(fixture, 'Fire Fang'));
        expect(more(fixture, 'Fire Blast')).not.toBeNull();
        expect(more(fixture, 'Fire Fang')).not.toBeNull();
    });

    it('marks a withheld move and says why, and that nobody learns it', async () => {
        const { fixture } = await render();
        const withheld = moveFacts().find(move => !move.implemented)!;
        await filter(fixture, 'name', withheld.name);
        const button = row(fixture, withheld.name);
        expect(text(button.closest('th'))).toContain('Withheld');
        await press(fixture, button);
        expect(text(more(fixture, withheld.name))).toContain(`Withheld: ${withheld.withheldReason}`);
        expect(text(more(fixture, withheld.name))).not.toContain('How to get it');
        // One the game performs and none of these Pokémon learns.
        const nobody = moveFacts().find(move => move.implemented && !real.has(move.id))!;
        await filter(fixture, 'name', nobody.name);
        await press(fixture, row(fixture, nobody.name));
        expect(text(more(fixture, nobody.name))).toContain('No Pokémon learns it here.');
    });

    it('filters by a Pokémon and how it learns, says the count, and clears', async () => {
        const { fixture, service } = await render();
        await filter(fixture, 'type', 'Fire');
        await filter(fixture, 'learned-by', 'Charmander');
        await filter(fixture, 'how', 'level');
        const expected = moveFacts().filter(move => move.type === 'Fire'
            && real.get(move.id)?.some(learner => learner.species === 'Charmander' && learner.levels.length > 0));
        expect(expected.length).toBeGreaterThan(0);
        expect(rows(fixture).map(button => button.id)).toEqual(expected.map(move => `moves-list-${move.id}`));
        expect(status(fixture)).toBe(`Moves that match: ${expected.length} of ${moveFacts().length}.`);
        expect(service.load).toHaveBeenCalledTimes(1);
        await filter(fixture, 'name', 'zzz');
        expect(status(fixture)).toBe('No moves match.');
        expect(root(fixture).querySelector('table')).toBeNull();
        await press(fixture, root(fixture).querySelector<HTMLElement>('[data-action="clear"]')!);
        expect(rows(fixture)).toHaveLength(MOVE_LIST_FIRST);
        // Its own button is gone, so focus is on the first filter, not lost.
        expect(root(fixture).querySelector('[data-action="clear"]')).toBeNull();
        expect(document.activeElement).toBe(root(fixture).querySelector('[data-filter="name"]'));
        expect(root(fixture).querySelector<HTMLSelectElement>('[data-filter="learned-by"]')!.value).toBe('');
    });

    it('shows more on request, with focus on the first new move, and starts over with new filters', async () => {
        const { fixture } = await render();
        await press(fixture, root(fixture).querySelector<HTMLElement>('[data-action="more"]')!);
        expect(rows(fixture)).toHaveLength(MOVE_LIST_FIRST + MOVE_LIST_MORE);
        expect(document.activeElement).toBe(rows(fixture)[MOVE_LIST_FIRST]);
        await filter(fixture, 'category', 'Status');
        expect(rows(fixture)).toHaveLength(MOVE_LIST_FIRST);
        await filter(fixture, 'name', 'flame');
        expect(root(fixture).querySelector('[data-action="more"]')).toBeNull();
    });

    it('opens the move a link asks for over any filters, and says where it is, each time', async () => {
        const { fixture } = await render();
        await filter(fixture, 'type', 'Water');
        const shown: string[] = [];
        fixture.componentInstance.linkShown.subscribe(id => shown.push(id));
        fixture.componentRef.setInput('link', { move: 'flamethrower' });
        await settle(fixture);
        expect(rows(fixture).map(text).some(name => name.endsWith('Flamethrower'))).toBe(true);
        expect(more(fixture, 'Flamethrower')).not.toBeNull();
        expect(shown).toEqual(['moves-list-flamethrower']);
        expect(more(fixture, 'Flamethrower')!.querySelector('.share')!.getAttribute('href')).toBe('/wiki#moves?move=flamethrower');
        fixture.componentRef.setInput('link', { move: 'flamethrower' });
        await settle(fixture);
        expect(shown).toHaveLength(2);
        // A link to nothing leaves the list as it is.
        fixture.componentRef.setInput('link', { move: 'nosuchmove' });
        await settle(fixture);
        expect(shown).toHaveLength(2);
        expect(more(fixture, 'Flamethrower')).not.toBeNull();
    });

    it('says when who learns what did not load, and tries again', async () => {
        const load = vi.fn<() => Promise<MoveLearners>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(real);
        const { fixture } = await render(load);
        await filter(fixture, 'learned-by', 'Magikarp');
        expect(status(fixture)).toBe('The list of who learns what could not load.');
        const retry = [...root(fixture).querySelectorAll('button')].find(button => text(button) === 'Try again')!;
        await press(fixture, retry);
        await filter(fixture, 'type', 'Normal');
        expect(rows(fixture).map(text).some(name => name.endsWith('Tackle'))).toBe(true);
    });

    describe('with a team on the save', () => {
        const MEMBERS: readonly TeamMember[] = [
            { id: 'a', species: 'Charmander', name: 'Sparky', level: 12, moves: ['Ember'] },
            { id: 'b', species: 'Magikarp', name: 'Magikarp', level: 5, moves: ['Splash'] },
        ];
        const learnedBy = (fixture: Fixture) => [...root(fixture).querySelectorAll<HTMLOptionElement>('[data-filter="learned-by"] option')];
        const names = (fixture: Fixture) => rows(fixture).map(button => text(button.querySelector('[lang]')));

        it('offers the team and each member before every Pokémon, and nothing without a team', async () => {
            const { fixture } = await render(undefined, () => teamMoves(MEMBERS, 3));
            expect(learnedBy(fixture).slice(0, 5).map(text)).toEqual([
                'Any Pokémon', 'My team', 'My team: Sparky (Charmander), level 12', 'My team: Magikarp, level 5', SPECIES[0],
            ]);
            TestBed.resetTestingModule();
            const alone = await render(undefined, () => Promise.reject(new Error('closed')));
            expect(learnedBy(alone.fixture).slice(0, 2).map(text)).toEqual(['Any Pokémon', SPECIES[0]]);
        });

        it('filters by the team or one member, without the moves they know, and reads no other learnset', async () => {
            const { fixture, service } = await render(undefined, () => teamMoves(MEMBERS, 3));
            await filter(fixture, 'name', 'ember');
            await filter(fixture, 'learned-by', 'team:');
            expect(status(fixture)).toBe('No moves match.');
            await filter(fixture, 'name', 'flamethrower');
            expect(names(fixture)).toEqual(['Flamethrower']);
            expect(status(fixture)).toBe(`Moves that match: 1 of ${moveFacts().length}. Moves already known are left out.`);
            await filter(fixture, 'learned-by', 'team:b');
            expect(status(fixture)).toBe('No moves match.');
            await filter(fixture, 'name', 'tackle');
            await filter(fixture, 'how', 'level');
            expect(names(fixture)).toEqual(['Tackle']);
            await filter(fixture, 'how', 'egg');
            expect(status(fixture)).toBe('No moves match.');
            expect(service.load).not.toHaveBeenCalled();
        });

        it('says in an open move who on the team can learn it and how, who knows it, and when nobody can', async () => {
            const { fixture } = await render(undefined, () => teamMoves(MEMBERS, 1));
            const open = async (name: string) => {
                await filter(fixture, 'name', name);
                await press(fixture, row(fixture, name));
                return text(more(fixture, name));
            };
            expect(await open('Flamethrower')).toMatch(/My team ?Sparky \(Charmander\): Level \d+, TM ?How to get it/);
            expect(await open('Ember')).toMatch(/My team ?Already knows it: Sparky \(Charmander\)\./);
            const egg = await open('Belly Drum');
            expect(egg).toContain('Egg move, from Electivire');
            expect(egg).toContain('Egg moves: Silver rank teams only');
            expect(await open('Hydro Cannon')).toMatch(/My team ?Nobody on your team can learn it\./);
        });

        it('does not say nobody learns a move that a form on the team learns', async () => {
            const kyurem: TeamMember = { id: 'k', species: 'Kyurem-Black', name: 'Kyurem-Black', level: 100, moves: [] };
            const { fixture } = await render(undefined, () => teamMoves([kyurem], 3));
            await filter(fixture, 'name', 'Freeze Shock');
            await press(fixture, row(fixture, 'Freeze Shock'));
            expect(text(more(fixture, 'Freeze Shock'))).toContain('Kyurem-Black: Electivire gives it back');
            expect(text(more(fixture, 'Freeze Shock'))).not.toContain('No Pokémon learns it here.');
        });
    });

    it('names every field and builds its buttons from the shared one', async () => {
        const { fixture } = await render();
        await press(fixture, rows(fixture)[0]);
        for (const button of root(fixture).querySelectorAll('button')) expect(button.hasAttribute('libgamebtn')).toBe(true);
        for (const field of root(fixture).querySelectorAll('select, input')) expect(text(field.closest('label')?.querySelector('span'))).not.toBe('');
        // The wiki's sections stop at h3: the caption names the table.
        expect(root(fixture).querySelector('h1, h2, h3, h4')).toBeNull();
        expect(text(root(fixture).querySelector('caption'))).toBe('Moves, by name');
    });
});
