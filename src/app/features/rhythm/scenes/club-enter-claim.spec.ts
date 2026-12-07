import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { EnterClaimService } from '../../../core/services/input/enter-claim.service';
import { CLUB_WALK } from '../config/rhythm.config';
import { ClubScene } from './club.scene';

/**
 * Enter on the Stadium floor (player report 2026-12-06: "in the stadium
 * Enter does not open chat, only T"). The club binds Enter to "use what is
 * in front of you", so it holds `EnterClaimService`'s claim while a walk-up
 * is in range and lets go of it everywhere else, where the chat widget opens
 * the composer instead (`chat-widget.component.spec.ts` presses the key).
 * Driven through the shipped `updatePrompts` on a prototype stand-in, as
 * `club-click-walk-scene.spec.ts` drives the click walk.
 */

const BAR = { x: 900, y: 600 };
const FAR = BALANCE.walkUpPromptRadiusPx * CLUB_WALK.scale * 3;

function stage(opts: { song?: boolean } = {}) {
    const sprite = { x: BAR.x, y: BAR.y };
    const enterClaim = new EnterClaimService();
    const prompt = {
        visible: false,
        setText: () => prompt,
        setPosition: () => prompt,
        setVisible: (visible: boolean) => Object.assign(prompt, { visible }),
    };
    const song = { on: opts.song ?? false };
    const bar = vi.fn();
    const scene = Object.assign(Object.create(ClubScene.prototype) as object, {
        scene: { isActive: () => true },
        rhythm: { active: () => song.on },
        ordering: false,
        hubMenu: { open: () => false },
        dialogs: { hasOpenDialogs: () => false },
        player: { sprite },
        interactPrompt: prompt,
        notice: null,
        updateControlsCard: () => undefined,
        inputDevice: { worldPrompt: (label: string) => label },
        trans: { instant: (key: string) => key },
        enterClaim,
        targets: [{ id: 'bar', ...BAR, labelX: 0, labelY: 0, key: 'k', act: bar }],
    }) as unknown as {
        updatePrompts(): void;
        activate(): Promise<void>;
    };
    return { scene, sprite, enterClaim, bar, song, prompt };
}

describe('ClubScene — Enter is the walk-up\'s only at a walk-up', () => {
    it('holds the claim beside a walk-up, so Enter uses it', async () => {
        const { scene, enterClaim, bar, prompt } = stage();
        scene.updatePrompts();
        expect(prompt.visible).toBe(true);
        expect(enterClaim.held()).toBe(true);
        await scene.activate();
        expect(bar).toHaveBeenCalledTimes(1);
    });

    it('lets go of it away from every walk-up, so Enter opens chat', async () => {
        const { scene, sprite, enterClaim, bar } = stage();
        scene.updatePrompts();
        expect(enterClaim.held()).toBe(true);

        sprite.x = BAR.x + FAR;
        scene.updatePrompts();
        expect(enterClaim.held()).toBe(false);
        // ...and the club's own Enter handler does nothing there either.
        await scene.activate();
        expect(bar).not.toHaveBeenCalled();
    });

    it('lets go of it during a song, when no walk-up answers', () => {
        const { scene, enterClaim, song } = stage();
        scene.updatePrompts();
        expect(enterClaim.held()).toBe(true);
        song.on = true;
        scene.updatePrompts();
        expect(enterClaim.held()).toBe(false);
    });

    it('never clears a claim another scene holds', () => {
        const { scene, sprite, enterClaim } = stage();
        const incoming = {};
        enterClaim.set(incoming, true);
        sprite.x = BAR.x + FAR;
        scene.updatePrompts();
        expect(enterClaim.held()).toBe(true);
        enterClaim.set(incoming, false);
        expect(enterClaim.held()).toBe(false);
    });
});
