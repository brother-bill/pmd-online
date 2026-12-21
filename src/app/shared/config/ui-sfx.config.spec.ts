import { UI_SFX_ASSETS, VOW_PEN_SOUND, queueUiSfx, uiSoundFile, type UiSoundRow } from './ui-sfx.config';

describe('the Vow pen sound', () => {
    it('plays the text crawl blip until its own file is on the CDN', () => {
        expect(VOW_PEN_SOUND.shipped).toBe(false);
        expect(UI_SFX_ASSETS.vowPen).toBe(VOW_PEN_SOUND.standIn);
        expect(VOW_PEN_SOUND.standIn).toBe(UI_SFX_ASSETS.textSpeak);
    });

    it('plays its own file once its row is shipped', () => {
        const shipped: UiSoundRow = { ...VOW_PEN_SOUND, shipped: true };
        expect(uiSoundFile(shipped)).toBe('sound/menu/VowPen.mp3');
    });

    it('never queues the unshipped key, so the preloader cannot 404 on it', () => {
        const urls: string[] = [];
        queueUiSfx({ audio: (_key, url) => urls.push(url) }, path => path);
        expect(urls).not.toContain(VOW_PEN_SOUND.file);
        expect(urls).toContain(VOW_PEN_SOUND.standIn);
    });
});
