import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { HERO_NATURE_SETTLED_FLAG } from '../../../shared/lib/save-repair/hero-nature';

/**
 * The hero's nature through the real `SaveService` (player report
 * 2026-12-02, "Pikachu as Sassy"): each quiz starter keeps its own sitting's
 * nature, the hero's stays on the profile, and a save from before the fix is
 * settled once, with no nature where it cannot be known.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string; species: string }): PmdRosterEntry => ({
    dexNo: 25,
    level: 5,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
});

function setup(seed: { profile?: Partial<PmdProfile>; roster?: PmdRosterEntry[] } = {}) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
        ...seed.profile,
    } as PmdProfile;
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            (seed.roster ?? []) as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [profile as PmdProfile & Record<string, unknown>]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } }],
    });
    return TestBed.inject(SaveService);
}

afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
});

/** Roster ids are the species and the millisecond; two quizzes in one test would share one. */
function distinctMilliseconds(): void {
    let now = Date.UTC(2026, 11, 3);
    vi.spyOn(Date, 'now').mockImplementation(() => now++);
}

describe('a new save: the nature is recorded per Pokémon', () => {
    it('the first quiz stamps the hero with its nature and marks the save settled', async () => {
        const save = setup();
        const pikachu = await save.completeQuiz('Brave', 'Pikachu');
        const profile = await save.getProfile();
        expect(pikachu.quizNature).toBe('Brave');
        expect(profile.heroRosterId).toBe(pikachu.id);
        expect(profile.quizNature).toBe('Brave');
        expect(profile.storyFlags[HERO_NATURE_SETTLED_FLAG]).toBe(true);
    });

    it('a retake records its nature on its starter and leaves the hero\'s alone', async () => {
        distinctMilliseconds();
        const save = setup();
        await save.completeQuiz('Brave', 'Pikachu');
        const riolu = await save.completeQuiz('Sassy', 'Riolu');
        expect(riolu.quizNature).toBe('Sassy');
        expect((await save.getProfile()).quizNature).toBe('Brave');
        expect(await save.heroNature()).toBe('Brave');
        expect(await save.natureOf(riolu)).toBe('Sassy');
    });

    it('a retake\'s verdict, recorded before the choice, never reaches the hero', async () => {
        const save = setup();
        await save.completeQuiz('Brave', 'Pikachu');
        await save.recordQuizVerdict('Sassy');
        expect((await save.getProfile()).quizNature).toBe('Brave');
    });

    it('a first quiz\'s verdict before the choice is kept for a reload, and the free pick clears it', async () => {
        const save = setup();
        await save.recordQuizVerdict('Sassy');
        expect((await save.getProfile()).quizNature).toBe('Sassy');
        const pikachu = await save.completeQuiz('Sassy', 'Pikachu');
        expect(pikachu.quizNature).toBeUndefined();
        expect((await save.getProfile()).quizNature).toBeNull();
        expect(await save.heroNature()).toBeNull();
    });

    it('the starter keeps its nature through the register\'s id rewrite', async () => {
        const save = setup();
        const pikachu = await save.completeQuiz('Brave', 'Pikachu');
        const sealed = await save.adoptRegisteredId(pikachu.id, '00000000-0000-4000-8000-000000000001', '2026-12-03T00:00:00.000Z');
        expect(sealed?.quizNature).toBe('Brave');
        expect(await save.heroNature()).toBe('Brave');
    });
});

describe('a save from before the fix is settled once', () => {
    it('no retake: the hero keeps the profile\'s nature', async () => {
        const save = setup({
            profile: { heroRosterId: 'hero', quizNature: 'Brave', quizCompletedAt: '2026-11-01T00:00:00.000Z' },
            roster: [entry({ id: 'hero', species: 'Pikachu', origin: 'quiz', partySlot: 0 })],
        });
        expect(await save.heroNature()).toBe('Brave');
        const profile = await save.getProfile();
        expect(profile.quizNature).toBe('Brave');
        expect(profile.storyFlags[HERO_NATURE_SETTLED_FLAG]).toBe(true);
    });

    it('the report: a Pikachu hero and a Sassy retake lose the overwritten nature, and the Riolu has none known', async () => {
        const save = setup({
            profile: { heroRosterId: 'hero', quizNature: 'Sassy', quizCompletedAt: '2026-11-01T00:00:00.000Z' },
            roster: [
                entry({ id: 'hero', species: 'Pikachu', origin: 'quiz', partySlot: 0 }),
                entry({ id: 'riolu', species: 'Riolu', origin: 'quiz', recruitedAt: '2026-11-02T00:00:00.000Z' }),
            ],
        });
        expect(await save.heroNature()).toBeNull();
        expect((await save.getProfile()).quizNature).toBeNull();
        const riolu = (await save.getRoster()).find(r => r.id === 'riolu')!;
        expect(await save.natureOf(riolu)).toBeNull();
    });

    it('a retake on an old save settles first: the new starter is no evidence against the hero', async () => {
        const save = setup({
            profile: { heroRosterId: 'hero', quizNature: 'Brave', quizCompletedAt: '2026-11-01T00:00:00.000Z' },
            roster: [entry({ id: 'hero', species: 'Pikachu', origin: 'quiz', partySlot: 0 })],
        });
        const riolu = await save.completeQuiz('Sassy', 'Riolu');
        expect(await save.heroNature()).toBe('Brave');
        expect(await save.natureOf(riolu)).toBe('Sassy');
    });

    it('settles once: a settled save is never re-judged by the legacy rule', async () => {
        const save = setup({
            profile: {
                heroRosterId: 'hero',
                quizNature: 'Brave',
                storyFlags: { [HERO_NATURE_SETTLED_FLAG]: true },
            },
            roster: [
                entry({ id: 'hero', species: 'Pikachu', origin: 'quiz', partySlot: 0 }),
                entry({ id: 'riolu', species: 'Riolu', origin: 'quiz' }),
            ],
        });
        expect(await save.heroNature()).toBe('Brave');
        expect((await save.getProfile()).quizNature).toBe('Brave');
    });

    it('a save with no hero yet keeps its pending verdict', async () => {
        const save = setup({ profile: { quizNature: 'Sassy', quizCompletedAt: '2026-11-01T00:00:00.000Z' } });
        expect(await save.heroNature()).toBeNull();
        const profile = await save.getProfile();
        expect(profile.quizNature).toBe('Sassy');
        expect(profile.storyFlags[HERO_NATURE_SETTLED_FLAG]).toBeUndefined();
    });
});
