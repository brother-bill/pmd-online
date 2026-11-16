import { describe, expect, it, vi } from 'vitest';
import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../../shared/lib/story/story-script';
import { ACT2_CAFE_LINES, playCafeVisitor, type CafeVisitorContext } from './act2-cafe-cutscene';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };

function harness(opts: { spawns: boolean; table: { x: number; y: number } | null }) {
    const said: StoryLine[] = [];
    const guest = {
        sprite: { x: 0, y: 0 },
        faceToward: vi.fn(),
        walkTo: vi.fn(async () => undefined),
        fadeTo: vi.fn(async () => undefined),
    };
    const stage = {
        spawn: vi.fn(async (_species: string, at: { x: number; y: number }) => {
            if (!opts.spawns) return null;
            Object.assign(guest.sprite, at);
            return guest;
        }),
        remove: vi.fn(),
    };
    const restoreCamera = vi.fn();
    const ctx = {
        scene: {},
        director: { panTo: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        stage,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: (species: string) => species,
        say: async (lines: (string | StoryLine)[]) => {
            said.push(...(lines as StoryLine[]));
            return {};
        },
        cafeAt: () => ({ x: 800, y: 122 }),
        cafeTableAt: () => opts.table,
        restoreCamera,
    } as unknown as CafeVisitorContext;
    return { ctx, said, stage, guest, restoreCamera };
}

const everyKey = () => Object.values(ACT2_CAFE_LINES).flat().map(line => line.key);

describe('A2-2a, a legendary customer (doc 68 §2.4)', () => {
    it('seats Latias, visible, beside the café table and says every line in order', async () => {
        const { ctx, said, stage, guest, restoreCamera } = harness({ spawns: true, table: { x: 768, y: 204 } });
        await playCafeVisitor(ctx);
        expect(stage.spawn).toHaveBeenCalledWith('Latias', { x: 804, y: 202 }, expect.objectContaining({ facing: 'left' }));
        expect(said.map(line => line.text)).toEqual(everyKey());
        // She is a speaker with a face, never a narrator's voice from nowhere.
        expect(said.filter(line => line.text.includes('.latias.')).every(line => line.speaker?.name === 'Latias')).toBe(true);
        // She flies off before Spinda's last word, and the camera comes home.
        expect(guest.fadeTo).toHaveBeenCalledWith(0, expect.any(Number));
        expect(stage.remove).toHaveBeenCalledWith(guest);
        expect(restoreCamera).toHaveBeenCalled();
    });

    it('plays as dialogue alone when there is no table or no sprite', async () => {
        for (const opts of [{ spawns: true, table: null }, { spawns: false, table: { x: 768, y: 204 } }]) {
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
