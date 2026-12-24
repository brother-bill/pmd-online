import { describe, expect, it, vi } from 'vitest';
import { ZoneScene } from './zone.scene';
import type { StorySpeaker } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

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
    const speakers: (StorySpeaker | undefined)[] = [];
    let holds = 0;
    const note = (what: string) => void steps.push({ what, held: holds > 0 });
    const entry = { id: 'onix-1', species: 'Onix', dexNo: 95, ...opts.entry };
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
        sayStory: async (lines: ({ text: string; choice?: unknown; speaker?: StorySpeaker } | string)[]) => {
            for (const line of lines) if (typeof line === 'object') speakers.push(line.speaker);
            const last = lines[lines.length - 1]!;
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
    return { talk, steps, speakers, release, residents };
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

    it('speaks every line with its own face: its form, its coat and its look (player report 2026-12-24)', async () => {
        const faces = async (entry: object) => {
            const h = harness('swap', { entry });
            await h.talk();
            // The greeting, the offer and "joined the team".
            expect(h.speakers).toHaveLength(3);
            return h.speakers.map(speaker => speaker?.variant);
        };
        const thrice = (variant: unknown) => [variant, variant, variant];
        expect(await faces({ species: 'Marowak-Alola', dexNo: 105 })).toEqual(thrice({ variantId: '0001' }));
        expect(await faces({ species: 'Lilligant-Hisui', dexNo: 549, shiny: true })).toEqual(thrice({ shiny: true, variantId: '0001' }));
        expect(await faces({ species: 'Unown', dexNo: 201, arrivedAs: { name: 'Unown-B' } })).toEqual(thrice({ variantId: '0001' }));
        expect(await faces({ species: 'Meowstic-F', dexNo: 678 })).toEqual(thrice({ variantId: '0000/0000/0002' }));
        expect(await faces({ species: 'Bulbasaur', dexNo: 1, look: 1 })).toEqual(thrice({ variantId: '0001' }));
        expect(await faces({ species: 'Onix', shiny: true })).toEqual(thrice({ shiny: true }));
        expect(await faces({ species: 'Onix' })).toEqual(thrice(undefined));
    });
});
