import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { Scenes } from '../../../../shared/enums/scenes';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { RestaurantScene } from '../../../restaurant/scenes/restaurant.scene';
import { exitSigns } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { GuildGroundsScene } from './guild-grounds.scene';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';

/**
 * The walk-up prompt at a way out (owner playtest 2026-11-13: "once close
 * enough, it should say head to Pokemon Square with an arrow").
 *
 * Driven through the real `DistrictScene` methods on a prototype stand-in,
 * as `town-run-follow.spec.ts` does: a real scene needs a Phaser game. The
 * stand-in carries exactly what the prompt pass and the departure read, and
 * real English from `en.json`, so the words asserted are the words shipped.
 */

const EN = JSON.parse(readFileSync(join(process.cwd(), 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

function translate(key: string, params?: Record<string, string>): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params?.[name] ?? '');
}

/** The Guild Grounds' road south, as the scene builds it from its map. */
const NORTH_SIGNS: ExitSign[] = exitSigns(
    NORTH_DESCRIPTOR.exits,
    new Map<string, MapRect>([['hub', NORTH_DESCRIPTOR.exits['hub'].rect!]]),
    { width: 912, height: 696 },
);

interface PromptLabel {
    text: string;
    visible: boolean;
    setText(text: string): PromptLabel;
    setVisible(visible: boolean): PromptLabel;
}

function label(): PromptLabel {
    const subject: PromptLabel = {
        text: '',
        visible: false,
        setText(text) { subject.text = text; return subject; },
        setVisible(visible) { subject.visible = visible; return subject; },
    };
    return subject;
}

type StandIn = Record<string, unknown> & {
    nearestTarget: string | null;
    promptAnchor: { x: number; y: number } | null;
    departing: boolean;
};

function standIn(proto: object, options: { at: { x: number; y: number }; stations?: { key: string; x: number; y: number }[]; canDepart?: boolean }) {
    const announce = vi.fn(async () => undefined);
    const prompt = label();
    const sprite = { ...options.at };
    // A handoff Phaser accepted: the scene reads as leaving (`handingOff`).
    const transitionTo = vi.fn(async () => {
        Object.assign(scene, { sys: { isTransitioning: () => true, settings: { isTransition: false } } });
    });
    const scene = Object.assign(Object.create(proto), {
        scene: { isActive: () => true },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
        descriptor: NORTH_DESCRIPTOR,
        trans: { instant: translate },
        inputDevice: { worldPrompt: (text: string) => `[E] ${text}` },
        exitAnnouncer: { announce },
        exitSignsHere: NORTH_SIGNS,
        interactPrompt: prompt,
        player: { sprite, inputLocked: false },
        dialogService: { hasOpenDialogs: () => false },
        hubMenu: { open: () => false },
        playerCard: { isOpen: () => false, capturesInput: () => false },
        worldMap: { isOpen: () => false },
        chatCapture: { inputCaptured: () => false },
        chat: { inputCaptured: () => false },
        promptTargets: () => options.stations ?? [],
        promptLabel: (key: string) => `station ${key}`,
        canDepart: () => options.canDepart ?? true,
        openStation: vi.fn(async () => undefined),
        followPrompt: () => undefined,
        fadeOut: vi.fn(async () => undefined),
        transitionTo,
        departing: false,
        dialogBusy: false,
        nearestTarget: null,
        promptAnchor: null,
    }) as StandIn;
    const call = (method: string, ...args: unknown[]) =>
        (Reflect.get(proto, method) as (...a: unknown[]) => unknown).call(scene, ...args);
    return { scene, prompt, announce, transitionTo, sprite, call };
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** On the Guild Grounds' path, 20 px above its road south's trigger (y 680). */
const ON_THE_ROAD = { x: 160, y: 660 };

describe('the Guild Grounds: the road south to Pokémon Square', () => {
    it('offers "To Pokémon Square ↓" when the walker is near, over the trigger', () => {
        const { scene, prompt, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD });
        call('updatePrompt');
        expect(scene.nearestTarget).toBe('exit:hub');
        expect(prompt.visible).toBe(true);
        expect(prompt.text).toBe('[E] To Pokémon Square ↓');
        // Hung over the trigger's nearest point, not over the walker.
        expect(scene.promptAnchor).toEqual({ x: 160, y: 680 });
    });

    it('hides the prompt and says nothing while a cutscene owns input, and offers it again after', () => {
        const { scene, prompt, announce, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD });
        Object.assign(scene, { cutsceneActive: true });
        call('updatePrompt');
        expect(scene.nearestTarget).toBe('exit:hub');
        expect(prompt.visible).toBe(false);
        expect(announce).not.toHaveBeenCalled();
        Object.assign(scene, { cutsceneActive: false });
        call('updatePrompt');
        expect(prompt.visible).toBe(true);
        expect(announce).toHaveBeenCalledTimes(1);
    });

    it('offers nothing from across the lawn', () => {
        const { scene, prompt, call } = standIn(GuildGroundsScene.prototype, { at: { x: 160, y: 560 } });
        call('updatePrompt');
        expect(scene.nearestTarget).toBeNull();
        expect(prompt.visible).toBe(false);
    });

    it('shares the walk-up with a station beside the road: nearest wins, the road measured to its trigger', () => {
        // A station 14 px off and the trigger 20 px off: the station.
        const beside = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD, stations: [{ key: 'notice', x: 170, y: 650 }] });
        beside.call('updatePrompt');
        expect(beside.scene.nearestTarget).toBe('notice');
        expect(beside.prompt.text).toBe('[E] station notice');
        // Two steps further down the road, the trigger is 6 px off: the road
        // (every camp's road sign stands at the mouth of its road home).
        const into = standIn(GuildGroundsScene.prototype, { at: { x: 160, y: 674 }, stations: [{ key: 'notice', x: 170, y: 650 }] });
        into.call('updatePrompt');
        expect(into.scene.nearestTarget).toBe('exit:hub');
    });

    it('tells a screen reader once per approach, in words', () => {
        const { announce, sprite, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD });
        call('updatePrompt');
        call('updatePrompt');
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('The way to Pokémon Square is here. Keep walking south to go.', 'polite');
        // Away and back is a second approach.
        Object.assign(sprite, { y: 560 });
        call('updatePrompt');
        Object.assign(sprite, ON_THE_ROAD);
        call('updatePrompt');
        expect(announce).toHaveBeenCalledTimes(2);
    });

    it('leaves by the road when the prompt is pressed, as walking in would', async () => {
        const { scene, transitionTo, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD });
        call('updatePrompt');
        call('interactWithNearestStation');
        expect(scene.departing).toBe(true);
        expect(scene['openStation']).not.toHaveBeenCalled();
        await settle();
        expect(transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, { from: 'north' });
    });

    it('a shut road stays shut when pressed', async () => {
        const { scene, transitionTo, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD, canDepart: false });
        call('updatePrompt');
        call('interactWithNearestStation');
        await settle();
        expect(scene.departing).toBe(false);
        expect(transitionTo).not.toHaveBeenCalled();
    });

    it('a road whose handoff is refused gives the map back: faded in, the walker free, one line said', async () => {
        // Owner prod 2026-11-28: the camp faded to black walking out and never
        // came back, the walker locked under it.
        const { scene, call } = standIn(GuildGroundsScene.prototype, { at: ON_THE_ROAD });
        const fadeIn = vi.fn();
        const sayStory = vi.fn(async () => undefined);
        const captureDegradation = vi.fn();
        Object.assign(scene, {
            // Phaser took nothing: the scene does not read as leaving.
            transitionTo: vi.fn(async () => undefined),
            cameras: { main: { fadeIn } },
            sayStory,
            storyText: (key: string) => key,
            crashReports: { captureDegradation, captureException: vi.fn() },
        });
        call('updatePrompt');
        call('interactWithNearestStation');
        expect(scene.departing).toBe(true);
        expect((scene['player'] as { inputLocked: boolean }).inputLocked).toBe(true);
        await settle();
        expect(scene.departing).toBe(false);
        expect((scene['player'] as { inputLocked: boolean }).inputLocked).toBe(false);
        expect(fadeIn).toHaveBeenCalledOnce();
        expect(sayStory).toHaveBeenCalledWith(['story.town.road.stalled']);
        expect(captureDegradation).toHaveBeenCalledWith('district/road-out', expect.any(String),
            expect.objectContaining({ 'road.reason': 'refused', 'road.to': Scenes.HubWorld }));
    });

    it('walking into the trigger still departs only when walking the way out', () => {
        const { scene, call } = standIn(GuildGroundsScene.prototype, { at: { x: 160, y: 688 } });
        const exit = NORTH_DESCRIPTOR.exits['hub'];
        Object.assign(scene['player'] as object, { isMoving: true, direction: 'up' });
        call('maybeDepart', 'hub', exit);
        expect(scene.departing).toBe(false);
        Object.assign(scene['player'] as object, { direction: 'down' });
        call('maybeDepart', 'hub', exit);
        expect(scene.departing).toBe(true);
    });
});

describe('every map that overrides the walk-up still offers its way out', () => {
    it('the West Road (the plot) leaves by its road home when the exit prompt is pressed', () => {
        const leaveBy = vi.fn();
        const scene = Object.assign(Object.create(PlotScene.prototype), { leaveBy });
        const opened = (Reflect.get(PlotScene.prototype, 'openAnchor') as (key: string) => boolean).call(scene, 'exit:hub');
        expect(opened).toBe(true);
        expect(leaveBy).toHaveBeenCalledWith('hub');
    });

    it("the café's door is not offered while its kitchen runs", () => {
        const proto = RestaurantScene.prototype;
        const shown = (kitchen: unknown) =>
            (Reflect.get(proto, 'exitPromptsShown') as () => boolean).call(Object.assign(Object.create(proto), { kitchen }));
        expect(shown(undefined)).toBe(true);
        expect(shown({})).toBe(false);
    });
});
