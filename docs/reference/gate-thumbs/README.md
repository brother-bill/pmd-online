# The Dungeon Gate's thumbnails

One 128x96 picture per dungeon tileset, 104 in all: a small room cut from the
tileset's own atlas (wall, floor, and its water, lava or chasm). The gate
draws one on the row of every **open place not cleared yet**. A cleared place
keeps its boss's portrait and a locked one its region's icon (owner,
2026-12-22). Design: [doc 69](../../design/69-dungeon-hud-and-gate.md) §11 G7.

**Status: staged, waiting on the upload.** The game is safe to ship first: a
row asks for its picture, and keeps the region's icon until the file has
loaded. A missing file is asked for once a session.

## Upload (the operator's step)

[`staging/`](staging/) is the CDN's layout. `cdn.plan` lists every file under
the folder it is given, so nothing but the pictures goes in there. From the
app's root, on the machine with the asset pipeline:

```bash
mkdir -p ~/pokemon-assets/pipeline/staging/feature/gate
cp -a docs/reference/gate-thumbs/staging/feature/gate/thumb ~/pokemon-assets/pipeline/staging/feature/gate/
fleet run cdn.plan --param dir=feature/gate/thumb
```

The plan should say 104 new, 0 replaced. That is over 100 objects, so the
`cdn.upload` command it prints carries the list's hash rather than the list.
Use this route, not a copy with a year-long `immutable` header: these names
do not change when a picture is cut again.

## Making them again

```bash
pnpm run gate:thumbs -- --out docs/reference/gate-thumbs/staging
```

It reads the live atlases, and the cut is `composeGateThumb`
(`src/app/features/dungeon/lib/gate/gate-thumb.ts`). The wall is the first
variant with something drawn on it: in 37 tilesets variant 0 is one flat
color.

## The finished list

Captures of the running game on the staged files:

- [Desktop](previews/desktop.png), 1920x1080. Quicksand Cave is one of the 37 cut
  again.
- [Phone](previews/phone.png): two cleared rows, three pictures, one locked.
- [The same phone list before the upload](previews/phone-before-upload.png).
