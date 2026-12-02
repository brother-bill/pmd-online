# Files waiting on the owner's CDN upload

This folder mirrors keys of the asset CDN (`assets.tahatime.com`). Nothing
here ships with the site, and nothing reads it at run time: each file goes
up to the same key on the R2 bucket, and is then deleted from here.

Nothing is waiting. The MP3 twins of the UI blips, battle sounds, fanfares
and quiz music went up on 2026-12-02; `scripts/audio/encode-mp3-twins.ts`
re-creates them from the Ogg files.
