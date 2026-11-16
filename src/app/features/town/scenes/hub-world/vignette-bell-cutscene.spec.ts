import { describe, expect, it, vi } from 'vitest';
import { BELL_CHOICE_ID, playVignetteBell, type VignetteBellContext } from './vignette-bell-cutscene';
import { StoryScript } from '../../../../shared/lib/story/story-script';
import type { StoryLine, StoryTextResult } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Doc 15 A1-6, the evening bell's scene body (the square entry after Mt.
 * Blaze). WHEN it plays is `hub-story-moments.spec.ts`; this is the tone
 * choice it records and that the square is handed back whole: overlays
 * gone, player shown, the hub theme back and the camera the player's. It
 * was only reached in a browser through `story-dev-panel`'s dev-tool jump.
 */
function context(pick?: 'ask' | 'wait' | 'sit-closer', spawns = true) {
    const log: string[] = [];
    const said: string[] = [];
    const destroyed: string[] = [];
    const listeners = new Map<string, () => void>();
    const camera = {
        width: 640,
        height: 360,
        once: vi.fn((event: string, fn: () => void) => void listeners.set(event, fn)),
        off: vi.fn((event: string) => void listeners.delete(event)),
        // A fade-out that completes at once, as the real one does on its event.
        fadeOut: vi.fn(() => {
            log.push('fadeOut');
            listeners.get([...listeners.keys()][0]!)?.();
        }),
        fadeIn: vi.fn(() => void log.push('fadeIn')),
        stopFollow: vi.fn(),
        centerOn: vi.fn(),
    };
    const gameObject = (name: string) => {
        const object = {
            setScrollFactor: () => object,
            setDepth: () => object,
            setAlpha: () => object,
            setOrigin: () => object,
            destroy: vi.fn(() => void destroyed.push(name)),
        };
        return object;
    };
    let rectangles = 0;
    const scene = {
        cameras: { main: camera },
        add: {
            rectangle: vi.fn(() => gameObject(`rect${rectangles++}`)),
            text: vi.fn(() => gameObject('bell')),
        },
        tweens: { add: vi.fn() },
    };
    const actor = () => ({ walkTo: vi.fn(async () => void log.push('walk')), face: vi.fn() });
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const ctx: VignetteBellContext = {
        scene: scene as unknown as VignetteBellContext['scene'],
        stage: {
            spawn: vi.fn(async () => (spawns ? actor() : null)),
            destroyAll: vi.fn(() => void log.push('destroyAll')),
        } as unknown as VignetteBellContext['stage'],
        director: { wait: vi.fn(async () => undefined) } as unknown as VignetteBellContext['director'],
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) said.push(typeof line === 'string' ? line : line.text);
            const choice = lines.find((line): line is StoryLine => typeof line !== 'string' && !!line.choice);
            return choice && pick ? { [BELL_CHOICE_ID]: pick } : {};
        }),
        hillWaypoint: () => ({ x: 400, y: 120 }),
        setPlayerVisible: vi.fn((visible: boolean) => void log.push(`player:${visible}`)),
        playEveningTheme: vi.fn(() => void log.push('evening')),
        crossfadeToHubTheme: vi.fn(() => void log.push('hubTheme')),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
    };
    return { ctx, log, said, destroyed };
}

describe('playVignetteBell — the evening bell', () => {
    it('asks whose bell it is, answers the pick, and returns it', async () => {
        const { ctx, said, log } = context('sit-closer');
        const picks = await playVignetteBell(ctx);
        expect(picks).toEqual({ [BELL_CHOICE_ID]: 'sit-closer' });
        expect(said).toContain('story.act1.bell.5');
        expect(said).toContain('story.act1.bell.reply.sit-closer');
        expect(said.at(-1)).toBe('story.act1.bell.close.2');
        // Sitting closer is a walk, not just a line.
        expect(log).toContain('walk');
    });

    it('answers "wait" when the box closes without a pick', async () => {
        const { ctx, said, log } = context();
        await playVignetteBell(ctx);
        expect(said).toContain('story.act1.bell.reply.wait');
        expect(log).not.toContain('walk');
    });

    it('hands the square back whole, even when the pair cannot be staged', async () => {
        for (const spawns of [true, false]) {
            const { ctx, log, destroyed } = context('ask', spawns);
            await playVignetteBell(ctx);
            expect(destroyed.sort()).toEqual(['bell', 'rect0', 'rect1']);
            expect(log.indexOf('player:false')).toBeLessThan(log.indexOf('player:true'));
            expect(log.slice(-5)).toEqual(['destroyAll', 'player:true', 'hubTheme', 'restoreCamera', 'fadeIn']);
        }
    });
});
