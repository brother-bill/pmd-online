import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { CafeVisitorContext } from './act2-cafe-cutscene';
import {
    ACT3_SOUL_DEW_LINES,
    SOUL_DEW_ENTRANCES,
    SOUL_DEW_MARKS,
    playSoulDew,
    soulDewAnimations,
    soulDewPoint,
    soulDewView,
} from './act3-soul-dew-cutscene';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const POST = { x: 800, y: 122 };

interface FakeActor {
    species: string;
    spawnedAt: { x: number; y: number };
    sprite: { x: number; y: number };
    position: { x: number; y: number };
    alpha: number[];
    walkTo: ReturnType<typeof vi.fn>;
    fadeTo: ReturnType<typeof vi.fn>;
    faceToward: ReturnType<typeof vi.fn>;
    setAlpha: ReturnType<typeof vi.fn>;
}

function harness(opts: { spawns: boolean; post?: { x: number; y: number } | null }) {
    const said: StoryLine[] = [];
    /** Everything the scene did, in order: a line said, an actor spawned, walked, faded, an emote. */
    const events: string[] = [];
    const spawned = new Map<string, FakeActor>();
    const stage = {
        spawn: vi.fn(async (species: string, at: { x: number; y: number }) => {
            if (!opts.spawns) return null;
            const actor: FakeActor = {
                species,
                spawnedAt: { ...at },
                sprite: { ...at },
                get position() {
                    return { ...this.sprite };
                },
                alpha: [],
                walkTo: vi.fn(async (to: { x: number; y: number }) => {
                    events.push(`walk:${species}`);
                    actor.sprite = { ...to };
                }),
                fadeTo: vi.fn(async (alpha: number) => {
                    events.push(`fade:${species}`);
                    actor.alpha.push(alpha);
                }),
                faceToward: vi.fn(),
                setAlpha: vi.fn((alpha: number) => actor.alpha.push(alpha)),
            };
            events.push(`spawn:${species}`);
            spawned.set(species, actor);
            return actor;
        }),
        remove: vi.fn((actor: FakeActor) => events.push(`remove:${actor.species}`)),
    };
    const restoreCamera = vi.fn();
    const setPlayerVisible = vi.fn();
    const panTo = vi.fn(async () => undefined);
    const emote = vi.fn(async (sprite: { x: number }, glyph: string) => {
        const who = [...spawned.values()].find(actor => actor.sprite === sprite)?.species ?? '?';
        events.push(`emote:${who}:${glyph}`);
    });
    const sparkle = vi.fn(async () => void events.push('sparkle'));
    const post = opts.post === undefined ? POST : opts.post;
    const ctx = {
        scene: {},
        director: { panTo, emote, sparkle },
        stage,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: (species: string) => species,
        say: async (lines: (string | StoryLine)[]) => {
            for (const line of lines as StoryLine[]) events.push(`say:${line.text}`);
            said.push(...(lines as StoryLine[]));
            return {};
        },
        cafeAt: () => post,
        setPlayerVisible,
        restoreCamera,
    } as unknown as CafeVisitorContext;
    return { ctx, said, events, stage, spawned, restoreCamera, setPlayerVisible, panTo, emote };
}

const keys = (choice: 'stay' | 'come') =>
    [...ACT3_SOUL_DEW_LINES.open, ...ACT3_SOUL_DEW_LINES[choice], ...ACT3_SOUL_DEW_LINES.why, ...ACT3_SOUL_DEW_LINES.form].map(line => line.key);
const at = (who: keyof typeof SOUL_DEW_MARKS) => soulDewPoint(POST, SOUL_DEW_MARKS[who]);

describe('A3-3c, the Soul Dew at the café (owner R4: both siblings on stage)', () => {
    it('stay: both siblings are already at the counter, the party in front, and every line plays in order', async () => {
        const { ctx, said, events, stage, spawned, restoreCamera, setPlayerVisible, panTo } = harness({ spawns: true });
        await playSoulDew(ctx, { latiasHome: 'stay' });
        expect(stage.spawn).toHaveBeenCalledWith('Latias', at('latias'), expect.objectContaining({ facing: 'right' }));
        expect(stage.spawn).toHaveBeenCalledWith('Latios', at('latios'), expect.objectContaining({ facing: 'right' }));
        expect(stage.spawn).toHaveBeenCalledWith('Pikachu', at('hero'), expect.objectContaining({ facing: 'up' }));
        expect(stage.spawn).toHaveBeenCalledWith('Eevee', at('partner'), expect.objectContaining({ facing: 'up' }));
        // Seated: nobody walks in and nobody is hidden but Chansey, who comes later.
        for (const sibling of ['Latias', 'Latios']) {
            expect(spawned.get(sibling)!.walkTo, sibling).not.toHaveBeenCalled();
            expect(spawned.get(sibling)!.setAlpha, sibling).not.toHaveBeenCalled();
        }
        // Both siblings are on stage before the first word.
        expect(events.indexOf('spawn:Latios')).toBeLessThan(events.indexOf(`say:${said[0].text}`));
        expect(panTo).toHaveBeenCalledWith(soulDewView(POST), expect.any(Number));
        expect(setPlayerVisible).toHaveBeenCalledWith(false);
        expect(said.map(line => line.text)).toEqual(keys('stay'));
        // Latias sees the Soul Dew after the narration sets the table, before she speaks.
        const exclaim = events.indexOf('emote:Latias:!');
        expect(exclaim).toBeGreaterThan(events.indexOf('say:story.act3.soul-dew.stay.0'));
        expect(exclaim).toBeLessThan(events.indexOf('say:story.act3.soul-dew.stay.1'));
        // They speak with their own faces.
        for (const [fragment, name] of [['.stay.1', 'Latias'], ['.stay.2', 'Latios']] as const) {
            expect(said.find(line => line.text.endsWith(fragment))?.speaker?.name).toBe(name);
        }
        // Everyone is struck at the end, and the walker and the camera come home.
        for (const species of ['Latias', 'Latios', 'Pikachu', 'Eevee', 'Chansey']) {
            expect(stage.remove).toHaveBeenCalledWith(spawned.get(species));
        }
        expect(setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(restoreCamera).toHaveBeenCalled();
    });

    it('a save from before the choice plays the stay staging', async () => {
        const { ctx, said, stage } = harness({ spawns: true });
        await playSoulDew(ctx, { latiasHome: null });
        expect(stage.spawn).toHaveBeenCalledWith('Latios', at('latios'), expect.anything());
        expect(said.map(line => line.text)).toEqual(keys('stay'));
    });

    it('come: the siblings glide in together, faded in on the way, and turn on each other before they argue', async () => {
        const { ctx, said, events, stage, spawned } = harness({ spawns: true });
        await playSoulDew(ctx, { latiasHome: 'come' });
        for (const [species, who] of [['Latias', 'latias'], ['Latios', 'latios']] as const) {
            const actor = spawned.get(species)!;
            // Spawned out of sight at the path, then walked to the counter, fading in.
            expect(actor.spawnedAt).toEqual(soulDewPoint(POST, SOUL_DEW_ENTRANCES[who]));
            expect(actor.alpha).toEqual([0, 1]);
            expect(actor.walkTo).toHaveBeenCalledWith(at(who), expect.any(Number));
            expect(actor.sprite).toEqual(at(who));
        }
        expect(spawned.get('Latias')!.faceToward).toHaveBeenCalledWith(at('latios'));
        expect(spawned.get('Latios')!.faceToward).toHaveBeenCalledWith(at('latias'));
        // Arriving together: both arrive before either says a word, and both bristle.
        const firstWord = events.indexOf('say:story.act3.soul-dew.come.1');
        for (const species of ['Latias', 'Latios']) {
            expect(events.indexOf(`walk:${species}`), species).toBeLessThan(firstWord);
            expect(events.indexOf(`emote:${species}:💢`), species).toBeLessThan(firstWord);
        }
        expect(said.map(line => line.text)).toEqual(keys('come'));
        expect(stage.remove).toHaveBeenCalledTimes(5);
    });

    it('Chansey walks up with Form 9-L after the Soul Dew is set down, before she speaks', async () => {
        for (const latiasHome of ['stay', 'come'] as const) {
            const { ctx, events, spawned } = harness({ spawns: true });
            await playSoulDew(ctx, { latiasHome });
            const nurse = spawned.get('Chansey')!;
            expect(nurse.spawnedAt, latiasHome).toEqual(soulDewPoint(POST, SOUL_DEW_ENTRANCES.chansey));
            expect(nurse.alpha, latiasHome).toEqual([0, 1]);
            expect(nurse.sprite, latiasHome).toEqual(at('chansey'));
            expect(events.indexOf('sparkle')).toBeLessThan(events.indexOf('spawn:Chansey'));
            expect(events.indexOf('walk:Chansey')).toBeLessThan(events.indexOf('say:story.act3.soul-dew.chansey.1'));
        }
    });

    it('plays as dialogue alone when there is no café or no sprite', async () => {
        for (const latiasHome of ['stay', 'come'] as const) {
            for (const opts of [{ spawns: true, post: null }, { spawns: false }]) {
                const { ctx, said, restoreCamera, setPlayerVisible, emote } = harness(opts);
                await playSoulDew(ctx, { latiasHome });
                expect(said.map(line => line.text)).toEqual(keys(latiasHome));
                expect(emote).not.toHaveBeenCalled();
                // The walker is never hidden behind a stand-in that never came.
                expect(setPlayerVisible).not.toHaveBeenCalledWith(false);
                expect(restoreCamera).toHaveBeenCalled();
            }
        }
    });

    it('strikes the cast and restores the camera when a line throws', async () => {
        const { ctx, stage, restoreCamera, setPlayerVisible } = harness({ spawns: true });
        ctx.say = async () => {
            throw new Error('box gone');
        };
        await expect(playSoulDew(ctx, { latiasHome: 'stay' })).rejects.toThrow('box gone');
        expect(stage.remove).toHaveBeenCalledTimes(4);
        expect(setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(restoreCamera).toHaveBeenCalled();
    });

    it('declares Idle and Walk for every body it stands up', () => {
        const script = new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });
        const decl = soulDewAnimations(script);
        expect(decl.map(need => need.species).sort()).toEqual(['Chansey', 'Eevee', 'Latias', 'Latios', 'Pikachu']);
        for (const need of decl) expect(need.animations).toEqual(CUTSCENE_WALK_ANIMATIONS);
    });

    it('keeps the whole group in one frame round Spinda, the siblings a sprite apart', () => {
        const points = [POST, ...(Object.keys(SOUL_DEW_MARKS) as (keyof typeof SOUL_DEW_MARKS)[]).map(at)];
        const xs = points.map(point => point.x);
        const ys = points.map(point => point.y);
        // Well inside the town camera's narrowest view (960×540 at zoom 3: 320×180 world px).
        expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(160);
        expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(90);
        // Owner R4: two siblings on stage, never one blob of two overlapping sprites.
        expect(Math.abs(at('latias').x - at('latios').x)).toBeGreaterThanOrEqual(48);
    });
});
