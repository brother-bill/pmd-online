import { BALANCE } from '../../shared/config/balance.config';
import { armyPitFor } from '../../shared/lib/colosseum/colosseum-army';
import { crowdCast, crowdSeats, crowdSeed, type CrowdPlan } from '../../core/scenes/colosseum/colosseum-crowd-plan';
import { arenaLayout } from '../../core/scenes/colosseum/colosseum-layout';
import { Colosseum3dStands } from './colosseum-3d-stands';

/**
 * The 3D stands hold the 2D crowd's plan at every bout of a run (owner
 * 2026-10-30: "all the arena spectators disappeared at some point"). They
 * went empty at the first bigger pit, bout 3, and stayed empty until the
 * Final: the 2D crowd re-seats in the tick the pit changes, so the 3D view's
 * first frame on a new pit already saw the new plan and took it for built.
 *
 * The 2D side here is the scene's order: the layout and its plan change
 * together (`buildArena` seats synchronously), the plan's seed is the bout's
 * (`castCrowdFor`), and a guest still loading re-seats the same plan later.
 */

const spacing = BALANCE.colosseumPresenter.crowdSpacingPx;
const BOUTS = BALANCE.colosseum.bouts;

/** What the 2D scene's source holds once bout `bout` of run `run` is revealed. */
function revealed(bout: number, run = 1): { pit: { w: number; h: number }; plan: CrowdPlan } {
    const { w, h } = armyPitFor(bout);
    const layout = arenaLayout(w, h);
    return { pit: layout.pit, plan: crowdCast(crowdSeats(layout, spacing), crowdSeed(`run${run}-bout${bout}`, layout.pit), { finale: bout === BOUTS - 1 }) };
}

/** A few 3D frames on what the source shows; the plans it built and how often it emptied the stands. */
function frames(stands: Colosseum3dStands, shown: { pit: { w: number; h: number }; plan: CrowdPlan | null }, n = 3): { built: string[]; cleared: number } {
    const built: string[] = [];
    let cleared = 0;
    for (let i = 0; i < n; i++) {
        const out = stands.frame(shown.pit, shown.plan);
        if (out.clear) cleared++;
        if (out.build) built.push(out.build.key);
    }
    return { built, cleared };
}

describe('Colosseum3dStands: the 3D stands hold the crowd at every bout', () => {
    it('runs a ladder whose pit grows partway (the case that emptied the stands)', () => {
        const pits = Array.from({ length: BOUTS }, (_, b) => armyPitFor(b));
        const changes = pits.filter((p, i) => i > 0 && (p.w !== pits[i - 1]!.w || p.h !== pits[i - 1]!.h)).length;
        expect(changes).toBeGreaterThan(0);
    });

    it('builds each bout\'s crowd, bout 1 to the Final, emptying the stands only for a new pit', () => {
        const stands = new Colosseum3dStands();
        let previous: { w: number; h: number } | null = null;
        for (let bout = 0; bout < BOUTS; bout++) {
            const shown = revealed(bout);
            expect(shown.plan.bodies.length).toBeGreaterThan(0);
            const { built, cleared } = frames(stands, shown);
            expect(built, `bout ${bout + 1}`).toEqual([shown.plan.key]);
            expect(stands.key, `bout ${bout + 1}`).toBe(shown.plan.key);
            const newPit = previous !== null && (previous.w !== shown.pit.w || previous.h !== shown.pit.h);
            expect(cleared, `bout ${bout + 1}`).toBe(newPit ? 1 : 0);
            previous = shown.pit;
        }
    });

    it('does not rebuild when a guest arrives and the same plan is re-seated', () => {
        const stands = new Colosseum3dStands();
        const shown = revealed(2);
        frames(stands, shown);
        const again = { pit: shown.pit, plan: { ...shown.plan, bodies: [...shown.plan.bodies] } };
        expect(frames(stands, again).built).toEqual([]);
        expect(stands.key).toBe(shown.plan.key);
    });

    it('builds a new pit\'s crowd when it is seated after the pit (none in between)', () => {
        const stands = new Colosseum3dStands();
        frames(stands, revealed(1));
        const next = revealed(2);
        const gap = frames(stands, { pit: next.pit, plan: null });
        expect(gap).toEqual({ built: [], cleared: 1 });
        expect(stands.key).toBe('');
        expect(frames(stands, next).built).toEqual([next.plan.key]);
    });

    it('builds the next run\'s opener after a cash-out back to the first pit', () => {
        const stands = new Colosseum3dStands();
        for (let bout = 0; bout < BOUTS; bout++) frames(stands, revealed(bout));
        const opener = revealed(0, 2);
        expect(frames(stands, opener).built).toEqual([opener.plan.key]);
    });

    it('builds at once when the view opens (or the page reloads) partway through a run', () => {
        for (let bout = 0; bout < BOUTS; bout++) {
            const stands = new Colosseum3dStands();
            const shown = revealed(bout);
            expect(frames(stands, shown)).toEqual({ built: [shown.plan.key], cleared: 0 });
        }
    });

    it('drops a build overtaken by a newer plan while its sheets loaded', () => {
        const stands = new Colosseum3dStands();
        const first = revealed(0);
        frames(stands, first);
        const second = revealed(1);
        frames(stands, second);
        expect(stands.current(first.plan.key)).toBe(false);
        expect(stands.current(second.plan.key)).toBe(true);
    });
});
