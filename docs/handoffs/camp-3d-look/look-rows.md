# 3D camps: each camp's look rows under the shared rig and grade (#4819)

Parent #4819, the sibling of [fidelity.md](fidelity.md) for each biome's
own rows: `camp-biome.config.ts`'s `look.times` (sun, fill, exposure,
grade), so a camp's models, ground and sprites read as one place at day,
golden hour and night. Judged by numbers, by the owner's direction
(2026-11-26): the measures are doc 67 §14.12, and
`camp-3d-look-rows.spec.ts` computes and holds them.

## What changed

| camp | rows |
|---|---|
| Forest | none: the reference since #4852 (its rows are `CAMP_3D.look.times`, held by the spec) |
| Cave Stop | day bounce `hemiGround` 0x6e6a58 → 0x7a7660 |
| Spring | day bounce 0x4e6a5c → 0x5c7a68; golden sun 0xffad62 → 0xffc286 |
| Snow | day exposure 0.82 → 0.78 |
| Garden | its own rows now: day exposure 0.9, bounce 0x8a8c58; night exposure 1.3, bounce 0x5a6c7a; the Forest's golden hour |
| Cliff | day exposure 0.9, bounce 0xa29470; night exposure 1.3, bounce 0x60687a |
| Canyon | day exposure 0.86, bounce 0xa8885c; night exposure 1.3, moon 0xaab8f4, sky 0x7488c4, bounce 0x6c6a7a, grade saturation 0.88 → 0.96 |

No palette, fog, rim or atmosphere value changed. The numbers before and
after, camp by camp, and the reason for each row are in doc 67 §14.12. In
short:

- **The night, on bright floors.** A bright floor sits in ACES's shoulder
  by day and hardly darkens by night, while the models stand in its toe.
  On the Garden, the Cliff and the Canyon (all on the Forest's day and
  night rows) the models fell 15 to 20% further behind the ground by night
  than by day, against the Forest's 8 to 11%. Holding their day lower and
  opening their night a little brings every camp inside 12%.
- **The lawn's color.** By day those three lawns lost a fifth of their
  saturation in the shoulder; now 0.84 to 0.88 of it (the Forest 0.92).
  Under the moon the Canyon's straw kept 0.43; now 0.52.
- **The Spring's golden hour.** The Forest's orange sun darkens a
  blue-green lawn more than the models standing on it: they stood out of
  it 13% more than by day. Its golden sun is now a paler gold, the mist's.

## Behavior (decided)

- **The band is the Forest's own.** Its sprites fall 10.5% against the
  ground by night, so every camp is held within 12% of its day at golden
  hour and at night. Holding all seven tighter would mean re-grading the
  Forest, which #4852 reviewed with pictures the same day.
- **The Snow gives up a little day, not night.** Its night has no room: a
  brighter bounce or exposure takes its dusk past three quarters of golden
  hour's light (`camp-3d-biome.spec.ts`), and moving sky into bounce or
  moon into fill dims its models faster than the field. Its day exposure
  went 0.82 → 0.78, which is what its low exposure was for (the field's
  shading).
- **By day the three bright camps' models sit a little darker against
  their ground** (−4 to −8%), the price of a lawn that keeps its color.
  All three stay at or above the Forest's ratio.
- **The bounce follows the floor.** Where a camp took the Forest's brown
  bounce over a green lawn or pale sand, its bounce is now its own floor's
  hue. It moves the numbers little (a third of a round model's fill); it is
  there for the hue.
- **Sprites use the models' albedo in the measure.** No sprite albedo is
  audited, so a sprite is the camp's mean model gray lit as a billboard.
  The sprite figures are then the lighting's difference alone (the leaned
  normal takes more sky), which is the part a row can move.

## Pictures

At most two, by the owner's direction: one High day frame, after only, of
each of the two camps whose rows changed most (the Canyon and the Garden).
See "Picture results" below.

## Checks

See "Check results" below.
