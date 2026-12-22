import type { Mission } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { leaveMissionPrompt } from './leave-mission-prompt';
import { enNode } from '../../../../testing/en-pack';

/** The English pack's own rows, so the spec reads what a player reads. */
function t(key: string, params: Record<string, unknown> = {}): string {
    const row = enNode(key);
    if (typeof row !== 'string') throw new Error(`no English row for ${key}`);
    return row.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

const base: Mission = {
    id: 'rescue-1',
    kind: 'daily',
    type: 'rescue',
    dungeonId: 'tiny-woods',
    targetFloor: 3,
    client: 'Bidoof',
    target: 'Caterpie',
    difficulty: 1,
    reward: { money: 100, rp: 10 },
};

describe('leaveMissionPrompt — "Your mission here isn\'t done. Leave anyway?"', () => {
    it('names what is left and asks to leave anyway', () => {
        const prompt = leaveMissionPrompt([base], t);
        expect(prompt.title).toBe("Your mission here isn't done");
        expect(prompt.body).toBe('Still on this floor: Caterpie. Leave anyway?');
        expect(prompt.confirmLabel).toBe('Leave anyway');
        expect(prompt.cancelLabel).toBe('Stay on this floor');
    });

    it('opens on "stay": a press already on its way must not abandon the job', () => {
        expect(leaveMissionPrompt([base], t).defaultTo).toBe('cancel');
    });

    it('lists every open job — the client for a delivery, the item for a find', () => {
        const prompt = leaveMissionPrompt(
            [
                { ...base, id: 'deliver-1', type: 'deliver-item', client: 'Wurmple', target: 'oran_berry' },
                { ...base, id: 'find-1', type: 'find-item', target: 'oran_berry' },
                { ...base, id: 'outlaw-1', type: 'defeat-outlaw', target: 'Zubat' },
            ],
            t,
        );
        expect(prompt.body).toBe('Still on this floor: Wurmple, Oran Berry, Zubat. Leave anyway?');
    });

    it.each<[string, Partial<Mission>]>([
        ['Zubat', { type: 'escort', variant: 'bodyguard', target: 'Zubat' }],
        ['Deluxe Box', { type: 'find-item', variant: 'treasure-hunt', target: 'box_deluxe' }],
        ['Zubat', { type: 'defeat-outlaw', variant: 'thief', target: 'Zubat' }],
        ['Zubat', { type: 'defeat-outlaw', variant: 'monster-house', target: 'Zubat' }],
        ['Zubat', { type: 'defeat-outlaw', variant: 'impostor', target: 'Zubat' }],
        // The plain escort beside the bodyguard: the client, as before.
        ['Bidoof', { type: 'escort', target: 'Zubat' }],
    ])('names %s for a special job (#7152)', (name, over) => {
        expect(leaveMissionPrompt([{ ...base, ...over }], t).body).toBe(`Still on this floor: ${name}. Leave anyway?`);
    });
});
