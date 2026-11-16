import type { KitchenAutopilotPort } from './kitchen-autopilot';
import { KitchenAutopilot } from './kitchen-autopilot';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, stepKitchen } from './kitchen-machine';
import type { KitchenDir, KitchenIntent } from './kitchen-protocol';

/**
 * What the crew bot puts on the wire for one chef (`KitchenAutopilot`). The
 * bot steers off the APPLIED state, where a guest's own `mv` lands a round
 * trip after it is sent; what the pilot must not do is ask for that heading
 * again every tick until it does (doc 45 §3.7).
 */

const SETUP: KitchenSetup = {
    seed: 11,
    blueprintId: 'diner',
    menu: ['apple_slices', 'dream_juice', 'sitrus_sizzle'],
    chefs: [
        { peer: 'aaa', species: 'Charmander' },
        { peer: 'bbb', species: 'Piplup' },
    ],
    assists: { patience: 3, speed: 0, burn: 0 },
    countdownSeconds: 1,
};

/** A port for the guest (chef 1) that records what it was handed and holds nothing. */
function guestPort(pendingMove: KitchenDir | null = null): KitchenAutopilotPort & { sent: KitchenIntent[] } {
    const sent: KitchenIntent[] = [];
    return {
        me: 1,
        pendingPresses: 0,
        pendingMove,
        sent,
        submit: intent => void sent.push(intent),
    };
}

/** The first applied state in which the crew sends the guest's chef walking. */
function firstWalk(): { state: KitchenState; d: KitchenDir } {
    let s = initKitchen(SETUP);
    for (let tick = 0; tick < 2_000; tick++) {
        s = stepKitchen(s, []);
        const probe = guestPort();
        new KitchenAutopilot().applied(s, probe);
        const mv = probe.sent.find(intent => intent.kind === 'mv');
        if (mv?.kind === 'mv' && mv.d !== 0) return { state: s, d: mv.d };
    }
    throw new Error('the crew never walked the guest');
}

describe('KitchenAutopilot', () => {
    it('sends the heading the crew wants when no mv is in flight', () => {
        const { state, d } = firstWalk();
        const port = guestPort(null);
        new KitchenAutopilot().applied(state, port);
        expect(port.sent).toContainEqual(expect.objectContaining({ kind: 'mv', d }));
    });

    it('does not send an mv an unacked one already carries', () => {
        const { state, d } = firstWalk();
        const port = guestPort(d);
        new KitchenAutopilot().applied(state, port);
        expect(port.sent.filter(intent => intent.kind === 'mv')).toEqual([]);
    });

    it('does send a new heading over an unacked older one', () => {
        const { state, d } = firstWalk();
        const other: KitchenDir = d === 1 ? 2 : 1;
        const port = guestPort(other);
        new KitchenAutopilot().applied(state, port);
        expect(port.sent).toContainEqual(expect.objectContaining({ kind: 'mv', d }));
    });
});
