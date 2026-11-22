import type { CDPSession, Page } from '@playwright/test';
import { decodePng } from './png';
import { brightShare, type FrameSample, type ShareBox } from './frame-flash-core';

export { FLASH_LIMITS, flashAfterDark, type FrameSample, type ShareBox } from './frame-flash-core';

/** A screencast that is running: `stop` ends it and hands back its frames, judged. */
export interface FrameRecording {
    stop(): Promise<RecordedFrames>;
}

/** The frames a recording caught, in order, and the raw PNG of each (for an attachment). */
export interface RecordedFrames {
    readonly samples: readonly FrameSample[];
    readonly pngs: readonly Buffer[];
}

/**
 * Record every frame the compositor puts on screen, from now until `stop`,
 * through CDP's screencast (the frames Playwright's own video is made of).
 * Each frame is acknowledged as it arrives, which is what asks Chromium
 * for the next one, and decoded only at `stop`, in Node, so the recording
 * costs the page nothing but the capture itself (`png.ts` says why the
 * page is never asked to decode).
 *
 * `box` is where each frame is judged (`brightShare`), as shares of the
 * frame: keep it off the HUD and off the loading card's title, which are
 * meant to stay lit over the black. Frames are small (`maxWidth` 320), as
 * a flash of the whole picture needs no detail to be seen.
 *
 * A frame's time is the compositor's swap time where CDP gives one, else
 * the moment Node received it. Both are epoch ms, comparable with the
 * page's own `Date.now()`.
 */
export async function recordFrames(page: Page, box: ShareBox): Promise<FrameRecording> {
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const frames: { at: number; png: Buffer }[] = [];
    cdp.on('Page.screencastFrame', frame => {
        const at = frame.metadata.timestamp ? frame.metadata.timestamp * 1000 : Date.now();
        frames.push({ at, png: Buffer.from(frame.data, 'base64') });
        void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => undefined);
    });
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 320, maxHeight: 320, everyNthFrame: 1 });
    return {
        async stop() {
            await cdp.send('Page.stopScreencast').catch(() => undefined);
            await cdp.detach().catch(() => undefined);
            return {
                samples: frames.map(frame => ({ at: frame.at, bright: brightShare(decodePng(frame.png), box) })),
                pngs: frames.map(frame => frame.png),
            };
        },
    };
}
