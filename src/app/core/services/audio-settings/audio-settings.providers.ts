import { inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';
import { AudioSettingsService } from './audio-settings.service';

/** Arms `AudioSettingsService` at boot: it follows the page's visibility, for "Mute when the tab is in the background". */
export function provideAudioSettings(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(AudioSettingsService).start())]);
}
