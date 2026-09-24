import { KitchenBot } from './kitchen-bot';
import type { KitchenState } from './kitchen-machine';
import type { KitchenDir, KitchenIntent } from './kitchen-protocol';

/**
 * The slice of a café session the autopilot presses through —
 * `KitchenSession` and `RestaurantSessionService` both are one.
 */
export interface KitchenAutopilotPort {
    /** The local chef's roster index, -1 while spectating. */
    readonly me: number;
    /** Own presses (not movement) sent and not yet acked. */
    readonly pendingPresses: number;
    /** The direction our newest unacked `mv` carries, or null when every `mv` is acked. */
    readonly pendingMove: KitchenDir | null;
    submit(intent: KitchenIntent): void;
}

/**
 * `KitchenBot` cooking through a real session (doc 45 §8.3's "a scripted bot
 * on each client"; `__pmdTestApi.restaurantBot`).
 *
 * **Every client runs the WHOLE crew, and presses only its own chef.** The
 * bot is deterministic — a function of the states it is shown and its own
 * memory — and every client applies the same frames in the same order, so a
 * crew bot fed every applied state reaches the same decisions for every
 * chef on every client: the same jobs, the same station reservations, the
 * same "you take the order, I'll wash". That is the coordination a kitchen
 * needs, and it costs nothing on the wire. (One bot per client that only
 * knew its own chef cooked half as much: two chefs took the same ticket and
 * reached for the same pot, and the day was lost.)
 *
 * Each client then sends only its own chef's intents. The host's land on the
 * next tick, exactly as in the golden; a guest's land a round trip later,
 * and the crew is built for that (`KitchenBotOptions.lagged`): it walks in
 * legs whose start and stop are pressed a leg apart instead of steering on
 * what it sees — steering on a picture a round trip old overshoots and
 * swings (the probe watched a guest's chef pace the dining room for a whole
 * day, 2026-09-24) — and it waits a round trip for a press's effect before
 * pressing again, so a slow ack is never a second press. Every copy of the
 * crew runs the same lagged plan, host's chefs included, so they agree.
 *
 * Nor a second `mv` saying what an unacked one already says. The bot steers
 * off the APPLIED state, where a guest's chef turns a round trip after the
 * press — so until the ack it sees the old heading every tick and asks for
 * the new one again. Each ask was a fresh seq, and the outbox resends every
 * unacked seq on its own timer. At 4 fps (a ~400 ms round trip) a guest's
 * crew pressed 2,931 intents in a day to the host crew's 299, and put 25 a
 * second on the wire (doc 45 §3.7). The host reads only `d` off an `mv`, so
 * the repeats carried nothing; a held key sends one `mv` per change, and so
 * does this.
 *
 * `applied` must see EVERY applied state, in order — hook it to the
 * session's apply, not to a render frame, which can skip ticks.
 */
export class KitchenAutopilot {
    private readonly bot = new KitchenBot(undefined, { lagged: true });

    /** What the crew is doing, chef by chef (`KitchenBot.describe`) — the probe's diagnosis of a stall. */
    describe(): string[] {
        return this.bot.describe();
    }

    /** One applied state; presses whatever the crew plans for the local chef. */
    applied(state: KitchenState, port: KitchenAutopilotPort): KitchenIntent[] {
        const me = port.me;
        const pressed: KitchenIntent[] = [];
        for (const input of this.bot.plan(state)) {
            if (!('i' in input) || input.c !== me) continue;
            if (input.i.kind === 'mv' && input.i.d === port.pendingMove) continue;
            port.submit(input.i);
            pressed.push(input.i);
        }
        return pressed;
    }
}
