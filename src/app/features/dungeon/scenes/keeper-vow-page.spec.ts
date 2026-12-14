import { describe, expect, it, vi } from 'vitest';
import type { StoryLine, StoryTextResult, StoryVow } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import type { BossEncounterContext, BossPartyChoice } from './boss-cutscene';
import { BossFloor, type BossFloorHost } from './boss-floor';
import { isKeeperDirection, playKeeperIntro, playKeeperOutro, type KeeperBeat, type KeeperChoice, type KeeperSceneSpec } from './keeper-scene';
import { AZELF_FIRST, FIRST_VOW_CHOICE_ID, LATIAS_FIRST, LATIAS_HOME_CHOICE_ID } from './keeper-scenes.act2';
import { ARCEUS_FIRST, SECOND_VOW_CHOICE_ID } from './keeper-scenes.act3';
import { PECHARUNT_FIRST, THIRD_VOW_CHOICE_ID } from './keeper-scenes.act4';

/**
 * The Vow page in the keeper scenes (doc 68 §3.4, doc 71 A4-5c, #6487):
 * Vows 1 to 3 and Pecharunt's "Keep it." reach the story box as vows
 * (`StoryChoice.vow`), with the Partner watching, and nothing else does.
 *
 * Behavior (decided): the page writes the answer this save records, and
 * the page changes nothing about which answer that is. Solo, the pick.
 * Vow 3 is `local`, so it is always this player's own. Vows 1 and 2 stay
 * party votes (doc 68 §3.8; a guest's save keeps its own vote,
 * `party-story.ts`): the vow rides on the party ballot's box.
 *
 * The party path runs through the real `BossFloor.bossPartyChoice`, solo
 * (the session inactive, the vote this client's own ballot), so the line
 * this spec reads is the one the box gets.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal', shiny: true };

/** What the story box was handed: every choice line, in order. */
interface Asked {
    id: string;
    vow: StoryVow | undefined;
    party: boolean;
    options: string[];
}

function harness(pick: (asked: Asked) => string) {
    const asked: Asked[] = [];
    const script = new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });
    const record = (line: StoryLine): Asked | null => {
        if (!line.choice) return null;
        const entry: Asked = {
            id: line.choice.id,
            vow: line.choice.vow,
            party: !!line.choice.party,
            options: line.choice.options.map(option => option.key),
        };
        asked.push(entry);
        return entry;
    };
    // The box behind the party ballot: answers the ballot with the pick.
    const storySay = {
        say: vi.fn(async (lines: StoryLine[]) => {
            for (const line of lines) {
                const entry = record(line);
                if (entry && line.choice?.party) {
                    line.choice.party.choose(pick(entry));
                    await line.choice.party.result;
                }
            }
            return {};
        }),
        hold: vi.fn(async () => undefined),
    };
    const player = {
        sprite: {},
        turnLocked: false,
        cinematicWalkTo: vi.fn(async () => undefined),
        face: vi.fn(),
    };
    const host = {
        stage: { scene: { isActive: () => true } },
        player,
        run: { dungeon: () => ({ id: 'test' }), runInstanceId: () => 'run-1', runSeed: () => 7, partyVotesEnabled: () => true },
        session: { isActive: () => false, selfId: 'self', supportsPartyVotes: () => true },
        buildDungeonStoryScript: async () => script,
        // Solo: the verdict is this client's own ballot.
        partyVote: {
            run: ({ choose }: { choose: Promise<string | null> }) => choose.then(option => ({ option })),
            progress: () => ({ deadlineAt: null, voted: 0, expected: 1 }),
        },
        storySay,
    } as unknown as BossFloorHost;
    const floor = new BossFloor(host);
    const bossPartyChoice = (choice: BossPartyChoice) =>
        (BossFloor.prototype as unknown as { bossPartyChoice(this: BossFloor, c: BossPartyChoice): Promise<string> }).bossPartyChoice.call(floor, choice);
    const partyChoice = vi.fn(bossPartyChoice);
    const director = new Proxy({}, { get: () => vi.fn(async () => undefined) });
    const ctx = {
        director,
        music: { play: vi.fn(), stop: vi.fn(async () => undefined) },
        sfx: { play: vi.fn(async () => undefined) },
        player,
        playerDexNo: HERO.dexNo,
        boss: { species: 'Azelf', dexNo: 482 },
        dungeonId: 'test',
        script,
        // The keeper scene's own box (a `local` choice asks here).
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            const result: StoryTextResult = {};
            for (const line of lines) {
                if (typeof line === 'string') continue;
                const entry = record(line);
                if (entry) result[entry.id] = pick(entry);
            }
            return result;
        }),
        partyChoice,
        spawnLoneBoss: vi.fn(async () => null),
        spawn: vi.fn(async () => null),
        passWithoutFight: async () => undefined,
        awardMoney: vi.fn(),
        dungeonLevel: 50,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: { cameras: { main: { fadeIn: vi.fn(), fadeOut: vi.fn() } }, tweens: { add: vi.fn(), killTweensOf: vi.fn() } },
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
        reducedMotion: () => true,
        partnerBody: () => null,
    } as unknown as BossEncounterContext;
    const setChoice = vi.fn(async () => undefined);
    return { ctx, asked, partyChoice, storySay, setChoice, memory: { setChoice } };
}

/** A scene with only the vow in it: the real choice, no staging around it. */
function sceneAsking(choice: KeeperChoice, where: 'intro' | 'outro'): KeeperSceneSpec {
    // Replies stay out: they are lines and staging, not the vow.
    const bare: KeeperChoice = { ...choice, replies: {} };
    const spec: KeeperSceneSpec = { mood: 'calm', intro: [], challenge: [], outro: [] };
    return where === 'intro' ? { ...spec, choice: bare } : { ...spec, outroChoice: bare };
}

/** Pecharunt's "Keep it." as the scene writes it. */
function keepAsk(): KeeperBeat {
    const found = PECHARUNT_FIRST.outro.find(entry => isKeeperDirection(entry) && 'prompt' in entry && entry.prompt.endsWith('.keep-ask'));
    if (!found) throw new Error('no "Keep it." in Pecharunt\'s outro');
    return found as KeeperBeat;
}

const PARTNER_WATCHER = expect.objectContaining({ dexNo: PARTNER.dexNo, name: PARTNER.name, species: PARTNER.species, who: 'partner' });

describe('the Vow page in the keeper scenes (doc 68 §3.4, #6487)', () => {
    const partyVows = [
        ['Vow 1, Azelf at the lake', AZELF_FIRST, FIRST_VOW_CHOICE_ID],
        ['Vow 2, Arceus on the mountain of wells', ARCEUS_FIRST, SECOND_VOW_CHOICE_ID],
    ] as const;

    for (const [name, scene, id] of partyVows) {
        it(`${name}: a party vote that reaches the box as a vow, the Partner watching`, async () => {
            const choice = scene.choice!;
            expect(choice.id).toBe(id);
            expect(choice.local).toBeUndefined();
            const last = choice.options[choice.options.length - 1];
            const h = harness(() => last);
            await playKeeperIntro(h.ctx, sceneAsking(choice, 'intro'), h.memory);

            expect(h.partyChoice).toHaveBeenCalledWith(expect.objectContaining({ step: id, vow: true }));
            expect(h.asked).toEqual([{ id: expect.stringContaining(id), vow: { watcher: PARTNER_WATCHER }, party: true, options: [...choice.options] }]);
            // The Partner watches in their own coat.
            expect(h.asked[0].vow?.watcher?.variant).toEqual({ shiny: true });
            // What the save records is the verdict, as before the page.
            expect(h.setChoice).toHaveBeenCalledExactlyOnceWith(id, last);
        });
    }

    it("Vow 3, Pecharunt's farewell: this player's own box, never a party vote, asked as a vow", async () => {
        const choice = PECHARUNT_FIRST.outroChoice!;
        expect(choice.id).toBe(THIRD_VOW_CHOICE_ID);
        expect(choice.local).toBe(true);
        const h = harness(() => 'count');
        await playKeeperOutro(h.ctx, sceneAsking(choice, 'outro'), h.memory);

        expect(h.partyChoice).not.toHaveBeenCalled();
        expect(h.storySay.say).not.toHaveBeenCalled();
        expect(h.asked).toEqual([{ id: THIRD_VOW_CHOICE_ID, vow: { watcher: PARTNER_WATCHER }, party: false, options: [...choice.options] }]);
        expect(h.setChoice).toHaveBeenCalledExactlyOnceWith(THIRD_VOW_CHOICE_ID, 'count');
    });

    it('Vow 3 that closes unanswered still records the first option, as before the page', async () => {
        const choice = PECHARUNT_FIRST.outroChoice!;
        const h = harness(() => 'not-an-option');
        await playKeeperOutro(h.ctx, sceneAsking(choice, 'outro'), h.memory);
        expect(h.setChoice).toHaveBeenCalledExactlyOnceWith(THIRD_VOW_CHOICE_ID, choice.options[0]);
    });

    it('"Keep it." (A4-5c): the one option, written by the pen, and recorded nowhere', async () => {
        const h = harness(asked => asked.options[0]);
        const spec: KeeperSceneSpec = { mood: 'calm', intro: [], challenge: [], outro: [keepAsk()] };
        await playKeeperOutro(h.ctx, spec, h.memory);

        expect(h.partyChoice).toHaveBeenCalledWith(expect.objectContaining({ promptKey: 'story.act4.pecharunt.first.keep-ask', vow: true }));
        expect(h.asked).toEqual([{ id: expect.stringContaining('keep-ask'), vow: { watcher: PARTNER_WATCHER }, party: true, options: ['go'] }]);
        expect(h.setChoice).not.toHaveBeenCalled();
    });

    it('a choice that is not a vow reaches the box without the page', async () => {
        // Latias's question at Pitfall Valley (doc 68 §2.4): a Keeper choice, not a vow.
        const choice = LATIAS_FIRST.outroChoice!;
        expect(choice.id).toBe(LATIAS_HOME_CHOICE_ID);
        expect(choice.vow).toBeUndefined();
        const h = harness(asked => asked.options[0]);
        await playKeeperOutro(h.ctx, sceneAsking(choice, 'outro'), h.memory);

        expect(h.partyChoice).toHaveBeenCalledWith(expect.not.objectContaining({ vow: expect.anything() }));
        expect(h.asked).toHaveLength(1);
        expect(h.asked[0].vow).toBeUndefined();
        expect(h.setChoice).toHaveBeenCalledExactlyOnceWith(choice.id, choice.options[0]);
    });

    it('a one-option prompt that is not a vow ("Show me.") reaches the box without the page', async () => {
        const h = harness(asked => asked.options[0]);
        const spec: KeeperSceneSpec = { mood: 'calm', intro: [], challenge: [], outro: [{ prompt: 'story.test.show-me' }] };
        await playKeeperOutro(h.ctx, spec, h.memory);
        expect(h.asked).toEqual([{ id: expect.stringContaining('show-me'), vow: undefined, party: true, options: ['go'] }]);
    });

    it('asks exactly the three vows and "Keep it." as vows across the keeper scenes', () => {
        const vows = [AZELF_FIRST.choice, ARCEUS_FIRST.choice, PECHARUNT_FIRST.outroChoice].map(c => c?.vow);
        expect(vows).toEqual([true, true, true]);
        const prompts = PECHARUNT_FIRST.outro.filter(entry => isKeeperDirection(entry) && 'prompt' in entry);
        expect(prompts).toEqual([{ prompt: 'story.act4.pecharunt.first.keep-ask', vow: true }]);
    });
});
