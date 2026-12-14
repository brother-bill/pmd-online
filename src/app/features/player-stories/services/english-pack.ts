import type { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

/**
 * The English pack every key in a scene pack is checked against (doc 90
 * §1.3): loaded at boot as the default language, fetched when it is not.
 * Null when it cannot be had (offline before it ever loaded).
 */
export async function loadedEnglishPack(translate: TranslateService): Promise<unknown> {
    const loaded: unknown = translate.translations['en'];
    if (loaded) return loaded;
    return firstValueFrom(translate.getTranslation('en'), { defaultValue: null }).catch(() => null);
}
