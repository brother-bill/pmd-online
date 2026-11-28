import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { ACT2_CAFE_LINES, cafeMark, cafeView, playCafeVisitor, type CafeVisitorContext } from './act2-cafe-cutscene';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };

function harness(opts: { spawns: boolean; post?: { x: number; y: number } | null }) {
    const said: StoryLine[] = [];
    const spawned = new Map<string, { sprite: { x: number; y: number }; walkTo: ReturnType<typeof vi.fn>; fadeTo: ReturnType<typeof vi.fn> }>();
    const stage = {
        spawn: vi.fn(async (species: string, at: { x: number; y: number }) => {
            if (!opts.spawns) return null;
            const actor = {
                sprite: { ...at },
                walkTo: vi.fn(async () => undefined),
                fadeTo: vi.fn(async () => undefined),
            };
            spawned.set(species, actor);
            return actor;
        }),
        remove: vi.fn(),
    };
    const restoreCamera = vi.fn();
    const setPlayerVisible = vi.fn();
    const panTo = vi.fn(async () => undefined);
    const post = opts.post === undefined ? { x: 800, y: 122 } : opts.post;
    const ctx = {
        scene: {},
        director: { panTo, emote: vi.fn(async () => undefined) },
        stage,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: (species: string) => species,
        say: async (lines: (string | StoryLine)[]) => {
            said.push(...(lines as StoryLine[]));
            return {};
        },
        cafeAt: () => post,
        setPlayerVisible,
        restoreCamera,
    } as unknown as CafeVisitorContext;
    return { ctx, said, stage, spawned, restoreCamera, setPlayerVisible, panTo };
}

const everyKey = () => Object.values(ACT2_CAFE_LINES).flat().map(line => line.key);

describe('A2-2a, a legendary customer (doc 68 §2.4)', () => {
    it('seats Latias by Spinda\'s counter, the party in front of it, and says every line in order', async () => {
        const { ctx, said, stage, spawned, restoreCamera, setPlayerVisible, panTo } = harness({ spawns: true });
        await playCafeVisitor(ctx);
        const post = { x: 800, y: 122 };
        expect(stage.spawn).toHaveBeenCalledWith('Latias', cafeMark(post, 'latias'), expect.objectContaining({ facing: 'right' }));
        expect(stage.spawn).toHaveBeenCalledWith('Pikachu', cafeMark(post, 'hero'), expect.anything());
        expect(stage.spawn).toHaveBeenCalledWith('Eevee', cafeMark(post, 'partner'), expect.anything());
        // Owner R3: she sits a step from Spinda, and the party is right there with them.
        const latias = cafeMark(post, 'latias');
        expect(Math.hypot(latias.x - post.x, latias.y - post.y)).toBeLessThan(48);
        for (const who of ['hero', 'partner'] as const) {
            const at = cafeMark(post, who);
            expect(Math.hypot(at.x - post.x, at.y - post.y), who).toBeLessThan(64);
        }
        // The camera goes to the group, and the walker hides behind its stand-in.
        expect(panTo).toHaveBeenCalledWith(cafeView(post), expect.any(Number));
        expect(setPlayerVisible).toHaveBeenCalledWith(false);
        expect(said.map(line => line.text)).toEqual(everyKey());
        // She is a speaker with a face, never a narrator's voice from nowhere.
        expect(said.filter(line => line.text.includes('.latias.')).every(line => line.speaker?.name === 'Latias')).toBe(true);
        // She flies off before Spinda's last word, and the camera comes home.
        const guest = spawned.get('Latias')!;
        expect(guest.fadeTo).toHaveBeenCalledWith(0, expect.any(Number));
        expect(stage.remove).toHaveBeenCalledWith(guest);
        expect(setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(restoreCamera).toHaveBeenCalled();
    });

    it('plays as dialogue alone when there is no café or no sprite', async () => {
        for (const opts of [{ spawns: true, post: null }, { spawns: false }]) {
            const { ctx, said, restoreCamera } = harness(opts);
            await playCafeVisitor(ctx);
            expect(said.map(line => line.text)).toEqual(everyKey());
            expect(restoreCamera).toHaveBeenCalled();
        }
    });

    it('names nobody it need not: no Latios, no "cold room", no "graypatch"', async () => {
        const en = (await import('../../../../../../public/i18n/en.json')).default as { story: { act2: { cafe: unknown } } };
        const text = JSON.stringify(en.story.act2.cafe).toLowerCase();
        for (const word of ['latios', 'cold room', 'graypatch', 'invisible']) expect(text).not.toContain(word);
    });
});
