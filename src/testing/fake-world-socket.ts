import type { WorldCafeServerFrame } from '@singularity/pmd-contracts';
import type { WorldSocket } from '../app/features/multiplayer/lib/world-room';

/**
 * A `WorldSocket` a spec drives by hand: it records every frame `WorldRoom`
 * sends and lets the test play the relay's side of doc 50 §13 — open, a
 * server frame, a drop. Nothing here touches the network.
 */
export class FakeWorldSocket implements WorldSocket {
    readyState = 0;
    /** Every frame the room sent, parsed. */
    readonly sent: Record<string, unknown>[] = [];
    closedWith: number | null = null;
    onopen: WorldSocket['onopen'] = null;
    onmessage: WorldSocket['onmessage'] = null;
    onclose: WorldSocket['onclose'] = null;
    onerror: WorldSocket['onerror'] = null;

    send(text: string): void {
        this.sent.push(JSON.parse(text) as Record<string, unknown>);
    }

    close(code?: number): void {
        this.closedWith = code ?? null;
        this.readyState = 3;
    }

    // ── The relay's side ──
    open(): void {
        this.readyState = 1;
        this.onopen?.(new Event('open'));
    }

    raw(data: unknown): void {
        this.onmessage?.({ data } as MessageEvent);
    }

    frame(frame: unknown): void {
        this.raw(JSON.stringify(frame));
    }

    /** The connection dropping without a goodbye (an error, then a close: 1006 unless told otherwise). */
    drop(code = 1006): void {
        this.readyState = 3;
        this.onerror?.(new Event('error'));
        this.onclose?.({ code } as CloseEvent);
    }

    framesOf(t: string): Record<string, unknown>[] {
        return this.sent.filter(frame => frame['t'] === t);
    }
}

/**
 * A café state as the relay sends it (`WorldCafeServerFrameSchema`, doc 75
 * §2.1): vacant and closed unless `overrides` say otherwise. The menu is
 * three real recipes, so it is one a service could cook.
 */
export function fakeCafeState(overrides: Partial<WorldCafeServerFrame> = {}): WorldCafeServerFrame {
    return {
        t: 'cafe',
        status: 'vacant',
        chef: null,
        waitlist: [],
        settings: { name: "Spinda's Café", menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'spinda', open: 0 },
        crew: [],
        orders: [],
        ...overrides,
    };
}
