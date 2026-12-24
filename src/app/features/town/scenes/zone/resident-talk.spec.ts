import { describe, expect, it, vi } from 'vitest';
import { ZoneScene } from './zone.scene';

/**
 * Talking to a camp resident (doc 65) is one conversation in one story box:
 * the offer, the save writes behind the answer, and the outcome. The box is
 * held for all of it (`StorySayService.hold`). Unheld, the box closed on its
 * own `setTimeout(0)` while the party was written and reopened for "Onix
 * joined the team!", which flickered on screen and read as the end of the
 * talk to the camp e2e (base-camps, run 41164509719).
 */

interface Step { what: string; held: boolean }

function harness(pick: 'swap' | 'stay', opts: { joins?: boolean; entry?: object } = {}) {
    const steps: Step[] = [];
    let holds = 0;
    const note = (what: string) => void steps.push({ what, held: holds > 0 });
    const entry = { id: 'onix-1', species: 'Onix', dexNo: 95, ...opts.entry };
    const coats: unknown[] = [];
    const release = vi.fn();
    const residents = {
        entry: (id: string) => (id === entry.id ? entry : undefined),
        attend: vi.fn(() => release),
        remove: vi.fn(),
    };
    const scene = Object.create(ZoneScene.prototype) as ZoneScene;
    Object.assign(scene, {
        residents,
        residentTalk: false,
        dialogBusy: false,
        scene: { isActive: () => true },
        storyState: { speciesName: (name: string) => name, memberName: (entry: { species: string }) => entry.species },
        storyText: (key: string) => key,
        interactableClockDay: () => 'day-1',
        campSync: { markDirty: vi.fn() },
        storySay: {
            hold: async <T>(work: () => Promise<T>) => {
                holds++;
                try {
                    return await work();
                } finally {
                    holds--;
                }
            },
        },
        sayStory: async (lines: ({ text: string; choice?: unknown; speaker?: { variant?: unknown } } | string)[]) => {
            const last = lines[lines.length - 1]!;
            coats.push(typeof last === 'string' ? undefined : last.speaker?.variant);
            note(`say:${typeof last === 'string' ? last : last.text}`);
            return typeof last === 'object' && last.choice ? { 'camp-resident': pick } : {};
        },
        save: {
            getParty: async () => [{ id: 'pikachu-1', species: 'Pikachu', partySlot: 1 }],
            // A real write yields to a task: the gap a scheduled close used to land in.
            moveToStorage: async (id: string) => {
                note(`storage:${id}`);
                await new Promise(resolve => setTimeout(resolve, 0));
            },
            moveToParty: async (id: string) => {
                note(`party:${id}`);
                await new Promise(resolve => setTimeout(resolve, 0));
                return opts.joins ?? true;
            },
        },
    });
    const talk = () => (scene as unknown as { talkToResident(id: string): Promise<void> }).talkToResident(entry.id);
    return { talk, steps, release, residents, coats };
}

describe('talking to a camp resident', () => {
    it('holds the story box from the offer, through the swap, to "joined the team"', async () => {
        const h = harness('swap');
        await h.talk();
        expect(h.steps).toEqual([
            { what: 'say:story.camp.resident.offer', held: true },
            { what: 'storage:pikachu-1', held: true },
            { what: 'party:onix-1', held: true },
            { what: 'say:story.camp.resident.joined', held: true },
        ]);
        expect(h.residents.remove).toHaveBeenCalledWith('onix-1');
        expect(h.release).not.toHaveBeenCalled();
    });

    it('holds a refused join to its "party is full" line, puts the ally back and frees the resident', async () => {
        const h = harness('swap', { joins: false });
        await h.talk();
        expect(h.steps.map(step => step.what)).toEqual([
            'say:story.camp.resident.offer', 'storage:pikachu-1', 'party:onix-1', 'party:pikachu-1',
            'say:story.camp.resident.full',
        ]);
        expect(h.steps.every(step => step.held)).toBe(true);
        expect(h.release).toHaveBeenCalledTimes(1);
    });

    it('a resident asked to stay says so in the same box and goes back to its spot', async () => {
        const h = harness('stay');
        await h.talk();
        expect(h.steps).toEqual([
            { what: 'say:story.camp.resident.offer', held: true },
            { what: 'say:story.camp.resident.stayed', held: true },
        ]);
        expect(h.release).toHaveBeenCalledTimes(1);
    });

    it('speaks with its own face: a female forme, an arrived form, alternate colors, a shiny coat', async () => {
        const coat = async (entry: object) => {
            const h = harness('stay', { entry });
            await h.talk();
            return h.coats[0];
        };
        expect(await coat({ species: 'Meowstic-F', dexNo: 678 })).toEqual({ variantId: '0000/0000/0002' });
        expect(await coat({ species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } })).toEqual({ variantId: '0001' });
        expect(await coat({ species: 'Bulbasaur', dexNo: 1, look: 1 })).toEqual({ variantId: '0001' });
        expect(await coat({ shiny: true })).toEqual({ shiny: true });
        expect(await coat({})).toEqual({});
    });
});
