import type { LookSwitchName, LookSwitchReport, LookSwitches, LookTarget } from './look-switches';

/**
 * The look switches' door on a view's e2e probe (`__pmdTestApi.camp3d.look`,
 * `home3d.look`; doc 79). The switches themselves are a dynamic import,
 * fetched on the probe's first call, so neither view's chunk carries them
 * and a player never downloads them. One set of switches per scene: a new
 * scene (a rebuilt view) gets a fresh set, and the old one is restored first.
 */
export interface LookProbe {
    /** Flip one switch (`LOOK_SWITCHES`); `shipped` undoes it. Null with no scene. */
    set(name: LookSwitchName, state: string): Promise<LookSwitchReport | null>;
    /** The state of every switch now; null with no scene. */
    states(): Promise<Record<LookSwitchName, string> | null>;
    /** Every switch back to `shipped`, and every hidden object shown again. */
    restore(): Promise<void>;
    /** The mask helpers: hide one placed piece, or every actor; `show` undoes both. */
    hidePiece(instanceId: string): Promise<number>;
    hideSprites(): Promise<number>;
    show(): Promise<void>;
    /** The probe is going: restore what is loaded, at once. */
    dispose(): void;
}

export function lookProbe(scene: () => { lookTarget(): LookTarget } | null): LookProbe {
    let owner: object | null = null;
    let switches: LookSwitches | null = null;
    let disposed = false;
    const current = async (): Promise<LookSwitches | null> => {
        const live = disposed ? null : scene();
        if (!live) return null;
        if (owner !== live || !switches) {
            const { LookSwitches } = await import('./look-switches');
            if (disposed || scene() !== live) return null;
            switches?.restore();
            owner = live;
            switches = new LookSwitches(live.lookTarget());
        }
        return switches;
    };
    return {
        set: async (name, state) => (await current())?.set(name, state) ?? null,
        states: async () => (await current())?.states() ?? null,
        restore: async () => (await current())?.restore(),
        hidePiece: async instanceId => (await current())?.hidePiece(instanceId) ?? 0,
        hideSprites: async () => (await current())?.hideSprites() ?? 0,
        show: async () => (await current())?.show(),
        dispose: () => {
            disposed = true;
            switches?.restore();
            switches = null;
            owner = null;
        },
    };
}
