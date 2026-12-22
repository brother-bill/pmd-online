import { vi } from 'vitest';
import { switchablePack } from '../../../../testing/switchable-pack';
import { CLUB_BAR } from '../config/rhythm.config';
import { ClubScene } from './club.scene';

/**
 * The Stadium bar says its drink's name in the language on screen (#7288):
 * the walk-up prompt, whose target is built once per visit, and the order's
 * question. Driven through the shipped methods on a prototype stand-in, as
 * `club-enter-claim.spec.ts` is.
 */

/** A canvas object whose every method returns itself: nothing here is about how it draws. */
const canvasThing: unknown = new Proxy({}, { get: () => () => canvasThing });

function stage() {
    const pack = switchablePack('es');
    const shown: string[] = [];
    const prompt = {
        visible: false,
        setText: (text: string) => {
            shown.push(text);
            return prompt;
        },
        setPosition: () => prompt,
        setVisible: () => prompt,
    };
    const confirm = vi.fn(async (_data: { title: string; body: string }) => false);
    const scene = Object.assign(Object.create(ClubScene.prototype) as object, {
        scene: { isActive: () => true },
        rhythm: { active: () => false },
        ordering: false,
        hubMenu: { open: () => false },
        dialogs: { hasOpenDialogs: () => false, confirm },
        player: { sprite: { x: CLUB_BAR.x + CLUB_BAR.width / 2, y: CLUB_BAR.y + CLUB_BAR.height + 18 } },
        interactPrompt: prompt as unknown,
        notice: null,
        updateControlsCard: () => undefined,
        setNearestTarget: () => undefined,
        time: { now: 0 },
        add: { text: () => canvasThing, graphics: () => canvasThing, zone: () => canvasThing },
        barflyTarget: () => [],
        inputDevice: { worldPrompt: (label: string) => label },
        trans: { instant: pack.instant },
    }) as unknown as { interactPrompt: unknown; buildTargets(): void; updatePrompts(): void; orderDrink(): Promise<void> };
    return { scene, pack, shown, prompt, confirm };
}

describe('ClubScene: the bar names its drink', () => {
    it('on the walk-up prompt, through a language switch on the floor', () => {
        const { scene, pack, shown, prompt } = stage();
        scene.buildTargets();
        // The label it built, for one that keeps what it is told.
        scene.interactPrompt = prompt;
        scene.updatePrompts();
        expect(shown.at(-1)).toBe(`Pide un Zumo Sueño (${CLUB_BAR.price} Poké)`);
        pack.language.set('en');
        scene.updatePrompts();
        expect(shown.at(-1)).toBe(`Order a Dream Juice (${CLUB_BAR.price} Poké)`);
    });

    it('in the order it asks about', async () => {
        const { scene, confirm } = stage();
        await scene.orderDrink();
        expect(confirm.mock.calls[0][0].title).toBe('Zumo Sueño');
        expect(confirm.mock.calls[0][0].body).toContain('Zumo Sueño');
    });
});
