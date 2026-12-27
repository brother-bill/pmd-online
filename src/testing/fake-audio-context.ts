/**
 * A WebAudio stand-in, because jsdom has none.
 *
 * It models the three things `AudioGraphService` leans on and that are easy
 * to get wrong when you cannot hear the result: a context that starts
 * `suspended` and only becomes `running` when something resumes it, a
 * `createMediaElementSource` that throws on a second tap of the same
 * element (as every real implementation does), and an `AudioParam` that
 * REMEMBERS its automation calls — `setTargetAtTime` is a schedule, not an
 * assignment, so a spec asserting on `gain.value` alone would pass on a
 * fade that never runs.
 *
 * Install/restore per spec file: the suite shares module state between
 * files (see CLAUDE.md), and a fake left on `window` is a fake the next
 * file's `AudioGraphService` would silently build a graph on.
 */

export type ParamOp = 'setValueAtTime' | 'setTargetAtTime' | 'cancelScheduledValues';

export interface ParamEvent {
    op: ParamOp;
    value?: number;
    time: number;
    /** `setTargetAtTime`'s time constant. */
    tau?: number;
}

export class FakeAudioParam {
    value = 1;
    readonly events: ParamEvent[] = [];

    setValueAtTime(value: number, time: number): this {
        this.value = value;
        this.events.push({ op: 'setValueAtTime', value, time });
        return this;
    }

    /** Records only — the value glides on the audio thread, out of reach. */
    setTargetAtTime(target: number, time: number, tau: number): this {
        this.events.push({ op: 'setTargetAtTime', value: target, time, tau });
        return this;
    }

    cancelScheduledValues(time: number): this {
        this.events.push({ op: 'cancelScheduledValues', time });
        return this;
    }

    /** The ops in order, for `expect(...).toEqual([...])`-style asserts. */
    ops(): ParamOp[] {
        return this.events.map(event => event.op);
    }

    /** Targets of every ramp scheduled so far. */
    ramps(): ParamEvent[] {
        return this.events.filter(event => event.op === 'setTargetAtTime');
    }
}

export class FakeGainNode {
    readonly gain = new FakeAudioParam();
    connectedTo: unknown = null;
    disconnected = false;

    constructor(readonly context: FakeAudioContext) {}

    connect(destination: unknown): unknown {
        this.connectedTo = destination;
        return destination;
    }

    disconnect(): void {
        this.disconnected = true;
        this.connectedTo = null;
    }
}

export class FakeMediaElementSource {
    connectedTo: unknown = null;
    disconnected = false;

    constructor(
        readonly context: FakeAudioContext,
        readonly mediaElement: HTMLMediaElement,
    ) {}

    connect(destination: unknown): unknown {
        this.connectedTo = destination;
        return destination;
    }

    disconnect(): void {
        this.disconnected = true;
        this.connectedTo = null;
    }
}

export class FakeAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 0;
    readonly destination = { id: 'destination' };
    readonly gains: FakeGainNode[] = [];
    readonly sources: FakeMediaElementSource[] = [];
    resumeCalls = 0;
    suspendCalls = 0;
    /** Set false to refuse `resume()` the way iOS does outside a gesture. */
    allowResume = true;

    private readonly tapped = new Set<HTMLMediaElement>();

    /** The real context's `statechange` handler, fired on every move below. */
    onstatechange: (() => void) | null = null;

    resume(): Promise<void> {
        this.resumeCalls++;
        if (!this.allowResume) return Promise.reject(new Error('not allowed'));
        this.moveTo('running');
        return Promise.resolve();
    }

    suspend(): Promise<void> {
        this.suspendCalls++;
        this.moveTo('suspended');
        return Promise.resolve();
    }

    /**
     * The platform moves the context by itself (iOS interrupting it in the
     * background, or resuming it). The event comes later, as a browser
     * queues it, so a handler reads whatever state the context has by then.
     */
    moveTo(state: AudioContextState): void {
        if (this.state === state) return;
        this.state = state;
        queueMicrotask(() => this.onstatechange?.());
    }

    createGain(): FakeGainNode {
        const gain = new FakeGainNode(this);
        this.gains.push(gain);
        return gain;
    }

    createMediaElementSource(el: HTMLMediaElement): FakeMediaElementSource {
        if (this.tapped.has(el)) {
            throw new DOMException('already connected', 'InvalidStateError');
        }
        this.tapped.add(el);
        const source = new FakeMediaElementSource(this, el);
        this.sources.push(source);
        return source;
    }

    close(): Promise<void> {
        this.state = 'closed';
        return Promise.resolve();
    }
}

export interface FakeAudioHarness {
    /** Every context the code under test constructed — expect exactly one. */
    readonly contexts: FakeAudioContext[];
    /** The context, asserting there is one. */
    context(): FakeAudioContext;
    restore(): void;
}

/**
 * Put a fake `AudioContext` on `window` for the length of one spec file.
 *
 * `running: true` skips the gesture dance for specs that are about levels
 * rather than about unlocking.
 */
export function installFakeAudioContext(opts: { running?: boolean } = {}): FakeAudioHarness {
    const scope = window as unknown as Record<string, unknown>;
    const hadOwn = Object.prototype.hasOwnProperty.call(scope, 'AudioContext');
    const previous = scope['AudioContext'];
    const contexts: FakeAudioContext[] = [];

    scope['AudioContext'] = class {
        constructor() {
            const ctx = new FakeAudioContext();
            if (opts.running) ctx.state = 'running';
            contexts.push(ctx);
            return ctx as unknown as object;
        }
    };

    return {
        contexts,
        context(): FakeAudioContext {
            const ctx = contexts[0];
            if (!ctx) throw new Error('no AudioContext was created');
            return ctx;
        },
        restore(): void {
            if (hadOwn) scope['AudioContext'] = previous;
            else delete scope['AudioContext'];
        },
    };
}

/**
 * jsdom's `HTMLMediaElement` refuses to play, load or pause ("not
 * implemented"). Stub them for the length of a spec file so the services
 * under test can drive an element the way they do in a browser.
 */
export function stubMediaElementPlayback(): () => void {
    const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
    const saved = {
        play: proto['play'],
        pause: proto['pause'],
        load: proto['load'],
    };
    proto['play'] = function play(this: HTMLMediaElement): Promise<void> {
        return Promise.resolve();
    };
    proto['pause'] = function pause(): void {};
    proto['load'] = function load(): void {};
    return () => {
        proto['play'] = saved.play;
        proto['pause'] = saved.pause;
        proto['load'] = saved.load;
    };
}
