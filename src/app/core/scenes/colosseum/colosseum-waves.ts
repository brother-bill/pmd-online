import type { ShownEvent as ColosseumEvent } from '../../services/colosseum/colosseum-shown';

/**
 * How the presenter plays a turn (doc 64 §3.7): one MOVEMENT BEAT in which
 * every step tweens together, then the strikes in WAVES. A wave is a run of
 * consecutive strikes whose attackers and targets are all distinct, at most
 * `maxPerWave` of them; they play at the same time. A faint belongs to the
 * strike that caused it and plays when that blow lands. Status ticks and regen (the world phase)
 * are one last beat of their own.
 *
 * Pure: the grouping is the presenter's whole pacing, so it is unit-tested
 * here and the Phaser half only plays what this hands it.
 */

export type StepEvent = Extract<ColosseumEvent, { k: 'step' }>;
export type StrikeEvent = Extract<ColosseumEvent, { k: 'strike' }>;
export type TickEvent = Extract<ColosseumEvent, { k: 'tick' }>;
export type FaintEvent = Extract<ColosseumEvent, { k: 'faint' }>;
export type EndEvent = Extract<ColosseumEvent, { k: 'end' }>;

export interface PresenterWave {
    strikes: StrikeEvent[];
    /** Steps that came after the first strike (rare: they play before the wave's swings). */
    steps: StepEvent[];
    faints: FaintEvent[];
    /**
     * The faints each strike caused, aligned with `strikes` (the sim sweeps
     * the board after every strike, so a faint follows its killing blow):
     * a body falls when that blow lands, as in a dungeon turn.
     */
    strikeFaints: FaintEvent[][];
}

export interface PresenterTurn {
    n: number;
    /** The movement beat: every step before the first strike. */
    steps: StepEvent[];
    waves: PresenterWave[];
    /** The world phase: status damage and regen, then its faints. */
    ticks: TickEvent[];
    tickFaints: FaintEvent[];
    /** The statuses standing at the turn's end (the sim's `detail` log), by fighter. */
    statuses?: Readonly<Record<string, readonly string[]>>;
    /** Every standing fighter's HP at the turn's end: the bars end each turn on the sim's truth. */
    hp?: Readonly<Record<string, number>>;
    end?: EndEvent;
}

const emptyWave = (): PresenterWave => ({ strikes: [], steps: [], faints: [], strikeFaints: [] });

/** Group one turn's events (as `ColosseumSim.step()` returns them). */
export function groupTurn(events: readonly ColosseumEvent[], maxPerWave = 8): PresenterTurn {
    const turn: PresenterTurn = { n: 0, steps: [], waves: [], ticks: [], tickFaints: [] };
    let wave: PresenterWave | null = null;
    let busy = new Set<string>();
    let inTicks = false;
    for (const event of events) {
        switch (event.k) {
            case 'turn':
                turn.n = event.n;
                if (event.st) turn.statuses = event.st;
                if (event.hp) turn.hp = event.hp;
                break;
            case 'step':
                if (wave) wave.steps.push(event);
                else turn.steps.push(event);
                break;
            case 'strike': {
                const ids = [event.id, ...event.hits.map(h => h.id)];
                const fits =
                    wave !== null &&
                    !inTicks &&
                    wave.strikes.length < maxPerWave &&
                    ids.every(id => !busy.has(id));
                if (!fits) {
                    wave = emptyWave();
                    turn.waves.push(wave);
                    busy = new Set();
                    inTicks = false;
                }
                ids.forEach(id => busy.add(id));
                wave!.strikes.push(event);
                wave!.strikeFaints.push([]);
                break;
            }
            case 'tick':
                inTicks = true;
                turn.ticks.push(event);
                break;
            case 'faint':
                if (inTicks || !wave) turn.tickFaints.push(event);
                else {
                    wave.faints.push(event);
                    wave.strikeFaints[wave.strikeFaints.length - 1]?.push(event);
                }
                break;
            case 'end':
                turn.end = event;
                break;
        }
    }
    return turn;
}

/** How long a grouped turn takes at a speed (ms per beat), for the HUD's ETA. */
export function turnDurationMs(turn: PresenterTurn, beats: { moveMs: number; waveMs: number }): number {
    const move = turn.steps.length > 0 ? beats.moveMs : 0;
    const ticks = turn.ticks.length > 0 || turn.tickFaints.length > 0 ? beats.waveMs / 2 : 0;
    return move + turn.waves.length * beats.waveMs + ticks;
}
