# Blender bridge: her in Blender = her in the game

Her **master** is `art/female_master.blend`. You edit it in Blender, and **Send to game** puts exactly that in
the game. There is one copy of the shaping code: Blender never works a slider out itself. A small server runs
the game's own `Dresser` and `face.ts`, and shows Blender what the game would show.

## Setup (once)
- The add-on is `tools/blender/tarven_bridge`. A junction links it into Blender's add-on folder
  (`%APPDATA%\Blender Foundation\Blender\5.1\scripts\addons\tarven_bridge`), and it is enabled in the preferences.
- Open `art/female_master.blend`. The **Tarven** tab is in the 3D view's sidebar (N).
- The game's dev server (`npm run dev`) reloads the game by itself whenever a model or paint file changes
  (`vite.config.ts`). `devresume.ts` then puts the game back where it was.

## The panel
| Part | What it does |
|---|---|
| **Send to game** | Exports the `FemaleRig` collection with build_world's own `export_collection`, packs it smaller (`glb_pack.py`) and splits her outfits into files of their own (`glb_split.py`): `public/models/female.glb` (her body, hair, shoes, jewellery, stains, the tavern dress, skeleton) plus `public/models/female/<Outfit>.glb`. The paint layers go along too. Every piece goes out, hidden ones included. Takes about 20 s. Headless: `npm run send`. |
| **Game view** | **Start server** runs `npm run bridge` (or run it yourself). Every game slider, the outfit, hair, bust shape, posed/undressed, **Start look** (what the player sees first) and **As built**. The GameView meshes sit beside the master and are never exported or saved. **Master shows the same** hides the master's other outfits, hair and shoes, as the game does. |
| **Face** | Expression picks one of the game's expressions and the game view shows it: its brows, eyes and mouth are her face's **shape keys** (below), with the face's numbers over them (blink, lookX, lookY, pupil, blush, crease, wet, tears, heart, sweat), which the sliders change. **Reset** puts the expression's own numbers back. (Before 2026-11-21 this panel edited 30 face numbers in `face.ts`, with Save and Fit; those are gone with the face rig they drove.) |
| **Edit game view** | Sculpt or move points on the game view at any slider setting (e.g. J cup in the tee). **Apply edits to master** carries the moves onto the master, sends, re-shapes and refines (up to 3 passes, aiming for under 0.5 mm; the test came to 0.57 mm). |
| **Cloth (drape)** | Blender's cloth simulation, baked for the game. **Preview drape** simulates the garment she has on at the game view's cup and shows it there; nothing is stored. **Bake drape** Sends first, then simulates at each chosen cup (default A,C,F,J,M,Q,U,Z): the garment is welded and dropped over her game-shaped body as a collider, with the top of each piece and her sleeves pinned and her legwear left out. It stores the cloth's move from the game's own fit as `_CLOTH_DRAPE_<cup>` on the master garment, then Sends again. The game lays these on last, blended by the bust slider like the bust fixes, so at a baked cup it shows the simulated cloth exactly (checked: 0.000 mm at J). About 70 s per cup. **Clear drapes** removes them. |
| **Paint (2K)** | **Paint this object** gives the selected object (or her body) a second UV map, `Paint`, and a clear 2048 px picture `art/paint/P_<object>.png`, then opens Texture Paint. Clear pixels show the game's own colour, recolours included. Painted pixels show the paint. |
| **Game look** | Flat, diffuse Solid shading with her blocky textures, plus a `GameCamera` with the game's 32° view from (0, 10, 10). |
| **Game shot** | The open game page (`npm run dev`, in a browser) draws her from the scene's camera with its full screen pass and sends the frame back. It loads as the image `GameShot`. The relay is in `vite.config.ts` (`/__tarven/view`, `/__tarven/shot`) and the game side in `src/game/devview.ts`. |

## What's done where
- `tools/bridge/server.preview.ts` (`npm run bridge`, port 8765): `/schema`, `/shape`, `/rest`, `/reload`. It loads her
  face keys as the game does. Shaping takes about 1 s per change. The server reads the GLB's own textures
  (`tools/bridge/png.ts`), so the look's dyes and tones come out as in the game. Recoloured parts show in the game
  view as flat GV_ materials.
- `tools/blender/tarven_bridge/`:
  - `core.py`: paths and the export.
  - `gameview.py`: the game view and edits back.
  - `face_keys.py`, `face_keys_build.py`, `face_keys_out.py`: her face's shape keys (below).
  - `paint.py`: the paint layers.
  - `merge_build.py`: merging a new build into the master.
  - `glb_diff.py`: compares two GLBs.
  - `export_master.py`: headless Send.
  - `hand_rig.py`: gives the master her jointed hands (`tools/blender/hand_bones.py`, 2026-12-05; see "Her hands" below).
  - `bust_bones.py`: gives the master her soft bust bones (`tools/blender/bust_soft.py`: four on each breast under
    `Female_Bust`, sharing its weight on every mesh; build_world and merge_build run it too). Safe to run again.
- `tools/blender/build_world.py`: `TARVEN_SAVE_MASTER=<path.blend>` saves her rig as a master. `TARVEN_OUT` sends
  the GLBs to a scratch folder. `main()` now only runs as a script, so the bridge can import its export.
- `src/game/paint.ts` and `retro.ts`: the paint layers are one texture array shared by every retro material. A
  mesh's `uv1` u value says which layer it uses (1 + layer); a mesh without `uv1` isn't painted.

## Her model's files (2026-11-22)
Send writes her model smaller and in pieces. The game shows exactly the same thing: every outfit at four cups, standing
and posed, matches to 0.0000 mm (`tools/bridge/dressersnap.preview.ts`, `glbpackcheck.preview.ts`).

- **Packed** (`tools/blender/glb_pack.py`): her per-cup keys (`_BUST_KEY_*`, `_BUST_FIX_*`, `_CLOTH_DRAPE_*`) are stored
  sparse, only the points that move. Normals are 8-bit and 0–1 UVs 16-bit (KHR_mesh_quantization); the game turns them
  back into floats as it loads (`src/game/unpack.ts`). Positions and skin weights are left exact: the face keys find
  points by position, and 16-bit weights moved some cloth up to 1.6 mm (the "four heaviest bones" pick in
  `skinWeightsOnto`). The model went from 72.6 MB to 52.5 MB.
- **Split** (`tools/blender/glb_split.py`): the base `female.glb` is 23 MB, and each of the 21 outfits is 0.6–2.7 MB in
  `public/models/female/`. The base lists them in `asset.extras.tarvenOutfits`.
  - The game (`src/game/outfitfiles.ts`) loads the base and her start outfit, and fetches the rest one by one 3 s after
    the game starts.
  - Putting on an outfit that isn't in yet keeps what she had on until it arrives (`game.ts` lookToShow). Guests wear
    their plain clothes until theirs is in.
  - An arriving outfit is bound onto her bones by name (`attachOutfit`), fitted by her Dresser (`Dresser.addMeshes`,
    which does the same setup the constructor does), and outlined.
- **The tools** see the whole model as before: `stripImages` (`tools/posepreview/raster.ts`) merges the outfit files
  back in (`glbmerge.ts`), and `python tools/blender/glb_split.py merge <base> <out>` does the same in Python.
- A code build that writes a single full `female.glb` still works: without the outfit list, the game just has every
  outfit already.

## Her hands (2026-12-05)
Her forearm and hand used to be one bone (`ForeArm`), the fingers two (`HandFingers`, `HandTips`) and the thumb one
(`HandThumb`). Now, each side (`tools/blender/hand_bones.py`):
- `ForeArm_X` (the elbow, as before) with two twist bones at the elbow, `ForeTwist_X` and `ForeTwistMid_X`: the game
  turns them back by all and half of the forearm's turn about its length (`hand.ts`), so the skin twists from none at
  the elbow to all of it at the wrist instead of wringing the elbow.
- `Hand_X` (the wrist), and `Thumb1..3_X`, `Index1..3_X`, `Middle1..3_X`, `Ring1..3_X`, `Pinky1..3_X` (each finger's
  knuckle, middle and last joint; the thumb's root, knuckle and last joint). Every bone points up with no roll, so the
  game's rest stays the identity. The old three hand bones are gone from her rig; the code still curls them on a body
  that has them (the partner's).
- **Where the joints are:** read off her own hand once (`hand_rig.py --find`, from the old weights, the nails and
  women's phalanx proportions) and kept on `Female_Body` as `tarven_hand_joints` (her right hand; the left is the
  mirror). Move a joint by editing that property and running `hand_rig.py --reweight`.
- **Weights:** every point keeps the weight the old forearm and hand bones had on it, shared out by where it lies
  (`hand_bones.shares`): along the forearm to the twist bones, across the wrist (3 cm blend) to the hand, into each
  finger by its nearness to the finger's middle line and across each joint (about 1 cm). The nails take the skin's.
  Clothes and stains take the shares of the skin nearest them (`transfer`), at most four bones a point.
- **Merging:** the build's armature still has the old hand; `merge_build` runs `hand_bones.apply` after the foot bones:
  the bones are made again from `tarven_hand_joints`, her body's own weights are kept (it's `tarven_keep`), and the
  build's clothes take theirs from her skin. Rerunning `hand_rig.py` changes nothing (checked).
- **Her shape:** `hand_rig.py --reshape` (run once, 2026-12-05) gave her forearms a firmer taper to a slim but not
  stick-thin wrist, a fuller palm, fingers a little thicker towards their roots and evened out along their length with
  a touch of knuckle, and a fuller thumb: up to 3.5 mm, only points her forearm and hand bones hold (her face and
  crotch untouched), UVs and point attributes untouched, sleeves and arm stains moved with the skin under them. It
  isn't to be run again (it would reshape her again): her body's `tarven_hand_reshaped` makes it refuse without `--force`.

## Her shoulders and neck (2026-12-05)
Her upper arms hung straight off `Torso`, and her skin's weights from the sculpt swap had `Female_Head` in streaks and
islands down her upper back (bowing her head to her phone pulled spikes out of her back, through any top) and a narrow
UpperArm/Torso blend that pinched her armpit into a slot as her arm went up. Now (`tools/blender/shoulder_bones.py`):
- **`Clavicle_X`** each side, a child of `Torso`, its joint at the top of her breastbone; `UpperArm_X` is its child.
  Pointing up with no roll like all her bones. The joints are on `Female_Body` as `tarven_shoulder_joints` (her right
  side; the left is the mirror). The game raises it by a share of the arm's lift past 70 degrees and turns the arm back
  by as much (`shoulder.ts`, called at the end of `player.ts` Body.pose), so her shoulder rises and her armpit opens
  while the arm points as posed. A model without the bones (his) is left alone. The Dresser shapes it as `Torso`
  (appearance.ts `linkBones`), so the sliders shape her shoulders as before.
- **Neck:** `Female_Head` is a harmonic field (each point the mean of its neighbours: no islands, no streaks) from 1 above
  z 1.476 (under her jaw; her chin's lowest point is 1.501) to 0 at the base of her neck (where her outline flares 1.2 cm
  past her neck's radius: 1.42 front and back, 1.44 at the sides) and below.
- **Armpits:** the bust's soft bones fade out within 7.5-12 cm of the shoulder joint; the arm's share of UpperArm +
  Torso is smoothed over 19 cm round it (900 passes; 180 and 450 were tried, 900 left the softest crease); the clavicle
  takes the torso's share over the top of her shoulder, fading out down her chest and back.
- **Patches on her skin** (underwear, pubic hair, areolae) take their neck/shoulder shares from the skin under them
  (the underwear and pubic patches now carry all of their skin points' weights: see their section below).
- Her clothes and stains take the shares of the skin nearest them (`transfer`); her hair, eyes, mouth, shoes and
  piercings keep theirs.
- `tarven_bridge/shoulder_rig.py [--find] [--reweight] [--arms] [out.blend]` applies it; `merge_build` runs `shoulder_bones.apply`
  after the hand bones. Her armpit's rest shape was not changed: a Taubin relax of it moved it 0.6 mm at most (it is
  already smooth and ~4 mm-dense there); the pinch was the deformation.
- **Shoulder tops (later, 2026-12-05):** that 900-pass blend also spread the arm's share 8 cm over the top of her
  shoulder, so with her arm out her deltoid stayed behind as a lump and the arm came out thin under it.
  `shoulder_rig.py --arms` (`shoulder_bones.reshare_arms`; run once, her body's `tarven_arms_reshared` says so) lays
  the share out by where a point is round the arm: over the outside of her shoulder a short blend (`ARM_BLEND["top"]`:
  8 cm wide, centred 1 cm above the joint), so the deltoid goes with the arm; towards her armpit and the side of her
  chest the long one she had; then 30 smoothing passes. Clavicle, bust and neck weights untouched. Checked at 70, 90
  and 120 degrees out to the side, with and without the game's clavicle share. `weight_body` lays it out the same way.
- **In Blender nothing drives the clavicle** (the game does, `shoulder.ts`), so an arm raised by hand past ~90 degrees
  creases more at the top of her shoulder than in the game. No driver was added: the game's rule also turns the upper
  arm back by the clavicle's turn, which a driver can't do without a dependency cycle. No corrective shape key either:
  the game has no way to play one for her arm.
- **Her hands "droop" with her arm straight out:** that is her rest pose (a relaxed wrist bent ~7 degrees past her
  forearm, the fingers a little curled), not her weights; the wrist blend doesn't collapse.

## Her underwear and pubic patches (2026-12-05)
`T_lingerie` (the shell her bras and briefs are drawn on) and `T_pubic` were copied from a swap build's body in
November and laid on her sculpt: coarse faces (6 mm, the pubic one up to 5 cm) bridging her cleft and the gap between
her thighs, crumpled over her sacrum and crotch, 890 triangles facing into her, and the bust weights her skin had
lost at her armpits. In Blender that drew as dark and light torn shards in her armpits and down her sides and dark
triangles on her upper back; with her legs spread 25 degrees the crotch faces stretched into 19 cm blades. The game
hid the patches while she was nude and re-weighted them as it loaded, but drew the folds as holes in her bra and
briefs.

`tools/blender/overlay_rebuild.py` (`tarven_bridge/overlay_rebuild.py [--only T_lingerie,T_pubic] [out.blend]`;
with no out.blend it backs up to `art/_backup/female_master_preshards_<time>.blend`) makes both again from her skin
as it is, the way build_world's `add_lingerie` / `add_pubes` do:
- her own skin faces (and her vulva's grid over her mound) copied out by the patch's lift along her normals, each
  point with its skin point's weights, bust keys and attributes; in her cleft and between her thighs a point goes out
  only a third of the gap;
- the holes over her vulva and anus closed with a fine membrane, eased smooth and lifted over them;
- UVs in the game's frames, mapped onto her by the landmarks `overlays_refit.py` used (within ~3 mm of the old ones).
No skin point moves (checked: positions, UVs and attributes identical); a rerun gives the same patches. Her body is
kept through merges (`tarven_keep`), so `merge_build` keeps them. The underwear patch reaches the base of her neck as
before; its neckline and armholes follow her skin's faces, so they're a little ragged (nothing is drawn there). With
her legs spread 25 degrees its longest face is 5.5 cm (the membrane at her perineum), the pubic one's 3.2 cm.

## Her clothes' fit (2026-12-05)
The clothes were her old skin's faces lifted and carried onto her sculpt, with only their corners kept off it. On her
fuller skin: skin and her underwear's patch stood through the coarse jeans, shorts and breeches (faces 3-5 cm long) over
her rear and thighs; the tops kept the old body's back muscles as crumples and had ragged necklines; a twelfth of the
underwear patch's faces faced into her. `tools/blender/cloth_fit.py` (`tarven_bridge/cloth_refit.py`; merges get it via
`core.fit_clothes`):
- splits edges over 2 cm on pieces lying on her (twice), closes small holes lying on her skin (not cuffs or necklines);
- eases the skin-copied pieces smooth where they lie within 2.5-5 cm of her (Taubin), an open edge only along itself;
- keeps every corner, edge middle and face middle 2.5 mm off her skin and 1.5 mm off the patches on it;
- gives each point the skin's bone weights under it (fading back to its own by 9 cm), as the game does as it loads;
- carries the stains on each garment (`<Name>_CumOn<Outfit>_...`) along;
- `overlay_normals` turns the underwear and pubic patches' inward faces (1,489) out first.
The Tee is never split (its cup keys are per point). Known gap: the modern tops (hoodie, casual, sporty) leave a notch of
skin at the front of each shoulder, where the build's neckline cut and sleeve cap don't meet.

## Her hips and elbows bending (2026-12-05; superseded in part by "Her joints" above: the bend is a chain now, the
front of her hip is on it, and her hip joint moved)
Sat down (her thighs 80-110 degrees forwards) her hips collapsed: her skin blended Hips into Thigh by height alone over a
12 cm band, and linear blend skinning drew that band in towards the joint by up to 35% (the tops of her thighs flattened
and twisted into the pelvis, her groin and the leggings over it bunched, her rear stretched). Her elbows did the same
bent 120-145 degrees (up to 58%: a hinge in a tube). Now:
- **`HipBend_X`** (a child of Hips at each thigh's joint) and **`ElbowBend_X`** (a child of UpperArm at each elbow).
  The games turn them by half the thigh's turn / half the forearm's bend less its twist (`src/engine/hip.ts`,
  `elbow.ts`; Tarven `src/game/hip.ts`, `elbow.ts`), as the bones' matrices are worked out, so every pose source bends
  them; `player.ts` and `battlepose.poseBones` install them. The Dresser shapes a bend bone's weight as half each of the
  two bones it bends between (`appearance.ts` `shapeSplit`), so the sliders shape her as before. In Blender each has
  drivers (half its thigh's / forearm's quaternion), so posing her by hand bends them too.
- **Weights** (`tools/blender/hip_bones.py`, `elbow_bones.py`): the skin round each joint shares its weight over the
  three bones by the limb's share t (Hips 1-2t and HipBend 2t up to t = 1/2, then HipBend and Thigh), the soft bones
  (Glute, Belly with Hips; ThighSoft with Thigh) shared out with their bones. The hip's t is laid out round her leg
  (`SHARE`) and smoothed. Over the front of her hip the skin is shared straight between Hips and Thigh, not over the
  bend (`FRONT_CHORD`): turned round the joint it stood up in a hard ridge across the tops of her thighs at the desk
  (seen from its webcam); folded straight, her groin creases in a soft curve with her lower belly over it. Round her
  side and rear the bend keeps her volume. Her vulva and anus keep their own t; her outer lips (1.2 to 4 cm out from
  her middle) go with her thighs more the further out (`CROTCH_EASE`), so with her knees together her thighs close
  over her vulva instead of leaving a pinched V. No point moves, so the crotch keys are unchanged. Sat on the sofa,
  points within 16 cm of the hip joint pulled in by over 15%: 2,660 a side before; now only the front crease's
  (~350, which fold in by design), none at her side or rear.
- **Clothes** take the skin's weights (each module's `transfer`, then `cloth_fit`'s weights step on every garment).
- `tarven_bridge/hip_rig.py`, `elbow_rig.py [--reweight] [out.blend]` apply them; `merge_build` runs `hip_bones.apply`
  and `elbow_bones.apply` after the shoulder bones (her body's `tarven_hip_bend` / `tarven_elbow_bend` say the weights
  are laid out; the bones are made again on the build's armature).

## Her joints: where they turn, and corrective bones (2026-12-05, later)
The user: her knees, elbows and hips didn't bend like a real body. Two things were wrong: three joints turned about the
wrong place, and linear blend skinning drew every joint's skin in across the chord between its two bones (a hinge in a
tube: a 50/50 point comes in by 1 - cos(bend/2), 74% at 150 degrees).

**Where her joints turn** (`tools/blender/joint_pivots.py`; checked by slicing her skin across each joint, then by
measuring the bend both ways):

| Joint | Was | Now |
|---|---|---|
| Head | 0.5 cm behind the skin of her throat | 3 cm back, at her cervical spine. Nodding 30 degrees folded her throat to 17% of its length; now 48%, and the back of her neck stretches instead |
| Thigh | the middle of her hip's depth | moved 3 cm forwards, then put back the same evening: sat, it drew her thighs out long from her rear (the user, side by side with her rig before) |
| Shin | the middle of her knee's depth | moved 1.2 cm back, then put back: with the kneecap's push it made her bent knee read as an extra segment |

Checked and left: ankles (her malleoli), toes, clavicles (top of her breastbone), shoulders, elbows (0.6 cm back
measured worse), wrists (1 cm on measured the same), fingers and thumbs (fitted that morning), Torso (2.5 cm in front of
her lumbar spine, but moving it back stretched her belly more as she leans back) and the soft bones.

Each moved bone keeps the place the sliders shape about: its `shape_shift` (old place less new, game frame) goes to the
game as a bone extra, and the Dresser adds it to the joint it shapes about (appearance.ts), so every slider shapes her as
before. Code that measured from her head's old place (her eyes: player.ts eyePoint, selfie.ts, streamcam.ts,
seathands.ts) reads it through `jointhelp.ts fromBuilt` / `builtJoint`. Sat, her thighs now lie 3.5 cm lower under the
joint, so a seat's clearance is 2 cm more (spotuse.ts JOINT_LIFT, player.ts SIT_CLEARANCE) and her rear is pushed down 2
cm as she sits (HipRear), so both still meet the seat.

**Sat, her leg runs smoothly from her body** (the user, later that evening: from the side her leg looked "cut down" where
it met her belly, and her calf started a notch behind her knee). On the side of a joint that folds, the bend chain keeps
each point's distance from the joint, so skin shared over too long a band turns only part of the way and drops below
the rest of the limb. The front of her hip's blend is now centred 4 cm below the joint (was 6.5) and smoothed 60
passes (was 400), the back of her knee's 3 cm wide (was 4.5) and smoothed 30 (was 60), and the fold pushes that drew
them in are off (HipFront none; KneeBack and KneeCalf 8 cm from 105 degrees). Along her thigh's top, sat at 95 degrees,
the dip below the line from her lower belly to her knee went from 43 mm to 23 (none at 120), the notch behind her knee
from 20 mm to 12, and her thigh's front no longer stretches (+1%). Her thigh's top now meets her belly in a soft fold
where the two press (up to 12 mm into each other at the desk, 22 at 120 degrees); at 150 degrees her knee comes in by
up to 12.6% and her calf and thigh meet 19 mm deep at 14 points.

**Corrective bones** (`joint_math.py` has every number and the reasoning; `joint_bones.py` the shared Blender parts):
- **Bend chains** at her hips (`HipBendHi`, `HipBend`, `HipBendLo`), knees (`KneeBend*`, new), elbows (`ElbowBend*`) and
  shoulders (`DeltoidHi`, `Deltoid`, `DeltoidLo`, children of Clavicle): a quarter, half and three quarters of the child's
  turn, so the skin across a joint is shared over five bones a quarter of the bend apart (at 150 degrees 1 - cos 18.75 =
  4% from the chord). Her wrists have one half bend (`WristBend`).
- **Push helpers** (move, no turn; amount 1 - cos(bend/2), or a smoothstep over a ramp of the bend): `KneeCap` (no push
  now: pushed out it lengthened her bent knee); `KneeBack` and `KneeCalf` draw the back of her thigh and her calf in towards their bones past 100
  degrees so they meet; `ElbowPoint` out behind; `ElbowInner` and `ElbowFore` draw the crease in past 80 degrees;
  `HipFront` draws her groin's fold in, `HipRear` (no push now: pushed back and down it drew her seat into a long sweep), `HipInner` draws the tops of her inner
  thighs together (sat with her knees together they close over her crotch instead of leaving a pit).
- **The forearm's twist** is now found after its bend about the elbow's hinge is taken off (`hand.ts hingeTwist`): her
  forearm is carried 16 degrees out from square to the hinge, so the old turn about its length read a plain 120 degree
  bend as 51 degrees of twist and wrung her elbow by it.
- **Weights**: each module lays the skin round its joint out by the child's share t (sector blends, smoothed), over the
  chain, then each push takes its share of the bone it rides with where its mask says. Her body's overlays follow her
  skin (`joint_bones.overlays_follow`) and every garment takes her skin's weights (cloth_fit's weights step). No point of
  her moves (her face and crotch keys are unchanged: tests/crotchkeys.model.test.ts passes).
- **The games** drive them as the bones' matrices are worked out (src/engine/jointhelp.ts, knee.ts, wrist.ts, elbow.ts,
  hip.ts, shoulder.ts `installDeltoids`; Tarven src/game/*), installed by player.ts and battlepose.poseBones; a body without
  them is left alone. The Dresser shapes each helper half as each bone it bends between (`cornerPair`). Garments loading
  onto her skin keep the bones of the skin point nearest them when the points round them hold more than four
  (skinWeightsOnto).
- **In Blender** each helper has drivers doing what the game does (plain expressions; a driver holds 255 characters, so
  the forearm's twist and swing are worked out into the rig's `tarven_tw_*` / `tarven_sw*_*` properties first). The
  forearm's twist bones are driven now too. Checked: Blender's pose matches the game's to 0.001 mm.
- `tarven_bridge/joint_rig.py [--keep] [out.blend]` applies it all (pivots, then hip, elbow, knee, wrist, deltoid, overlays,
  garment weights); `merge_build` runs the same steps (the pivots before the hip bones). Body properties
  `tarven_joint_pivots`, `tarven_knee_bend`, `tarven_wrist_bend`, `tarven_deltoid` say they're done.

- **Her hip joints lowered (2026-12-05, later):** her thighs turned about 0.989 m, 23 cm above her crotch, inside her
  lower belly (9-10 cm above where a 1.70 m body's hip joint is, at the pubic bone). Sat down the top of her thigh could
  rise only 2 cm over it, so it met her belly 10 cm under a wall of it: the dip at her groin the user marked from the side
  (OLD had it too; no reshaping of her skin could take it away). `joint_pivots.PIVOTS["Thigh_R"]` is (0.091, 0.036, 0.93)
  now (same depth, 37% back from her front), her hip weights laid out again round it, and her rear's blend
  (`hip_bones.SHARE["back"]`) 4 cm under the joint (was 9) so her rear and the backs of her thighs sit level (21.3 / 21.1
  cm under her hips' bone sat as the user's references). Tried 0.90 too (no dip, but it reads stretched). The games:
  player.ts SIT_CLEARANCE 0.13, spotuse JOINT_LIFT 0, BUILT_MEASURES; hip.ts / knee.ts pushes match joint_math.py.
  Backup before: `art/_backup/female_master_fixed2_prepivot_20261205_210307.blend`.
- **One crease at her groin, her rear on the seat (2026-12-05, latest):** sat down the top of her thigh was 3 cm lower by
  her belly than along it and folded in several ripples (the user: "wave on the crease", the thigh should be full): over
  the front of her hip the thigh's share was spread over the quarter, half and three-quarter bends and blurred by 60
  smoothing passes, so that skin lagged and folded ring by ring. `hip_bones.SHARE["front"]` is (-0.04, 0.04) now and the
  front is smoothed `FRONT_PASSES` (15; blended in by how much a point faces the front, her side and rear keep 60): the
  top of her thigh turns with it to one clean crease (sat as the references, 21 / 18 / 12 / 9 cm out from the joint
  the top of her thigh 5.7 / 6.7 / 7.4 / 7.2 cm over it, was 5.3 / 5.4 / 3.2 / 2.2). `SHARE["back"]` (0.0, 0.10): the bottom of her rear rolls
  onto the seat (12 cm behind her hips' bone 1.7 cm off it, was 4.5), her lowest point 20.8 cm under her hips' bone (was
  21.4). Push helpers tried and not kept: a lift on the thigh's top, a filler on the crease (bumps, a flap). Her standing
  groin crease has crumpled faces in the mesh (T_smalls beside the mons, 55 real folds; not the rig). Backup before:
  `art/_backup/female_master_precrease_20261205.blend`. Not yet exported to the games.

**Measured** (her right side as the game skins her; worst draw-in towards the joint's hinge off the crease's side; points of
one side of a crease more than 2 mm into the other):

| Joint, bend | Before | After |
|---|---|---|
| Knee 90 / 120 / 150 | 29% / 50% / 74%, 77 mm through at 150 | 2% / 4% / 9%, none through |
| Elbow 90 / 120 / 145 | 61% / 85% / 83% (the twist bones wringing it) | 3% / 6% / 8%; at 145 the two sides of the fold touch, 6 mm at 5 points |
| Hip: desk / sofa / 110 / 120 / knees up | 20% / 20% / 24% / 28% / 13%, up to 36 mm of thigh in her belly | 3% / 10% / 4% / 4% / 1%, none through |
| Wrist +-60 | 13% | 3.4% |
| Shoulder 90 / 150 | 28% / 70% | 18% / 48% (her torso's own share over the top of her shoulder doesn't turn) |

## Her legwear (2026-12-05)
Every outfit's legwear bands (`T_hose` .. `T_hose_ankle`: the T-shirt outfit's leggings, the dresses' tights) were
her old skin's faces (the dresses' seat band 22,000 faces from 0.1 mm to 1 cm, triangles and quads) or thinned
triangles (the leggings), and folded into lumps across her lap sat down. `tools/blender/leggings_rebuild.py`
(`tarven_bridge/leggings_rebuild.py [--only <garments>] [out.blend]`) makes them again as a pair of tights is cut:
rings round her hips from the garment's own waistband down to her crotch, rings round each leg to its own cuff with a
ring at each of its band cuts (so the game's legwear styles and rolled-down leggings, which show and hide bands, end
on clean rings; `T_legroll` is left as it is; a leg without a band keeps its gap: the priestess's right thigh), and a
seam under her crotch shared by both legs: all quads, 8,500-9,200 points a garment (was 12,500-22,800), 1.3 cm round
the thigh, rings 8 mm apart over her hips and thigh tops (12 mm apart they drew the fold across her lap as a sawtooth
in the game) and 12 mm below. Each point is her skin cast from inside 2.5 mm out; taut over her vulva and in her cleft; kept 2.5 mm
off her (her vulva's and anus's outer pieces count) and 1.5 mm off the patches on her; waistband and cuffs turned
under, the waistband's seam pressed in; UVs in the dresses' frame (the bands are 32 px knit tiles); the skin's
weights; its stains carried; the garter kept off it. Rerunning it finds the same waistband, cuffs and cuts (it reads
them off the legwear it made). Leggings points inside her skin (Blender, her skin's own weights): 321 at rest and 1,767
sat on the sofa before, 0 and 142 after (at her crotch and under her rear; in the game the leggings take her skin's
weights as they load and covered her there, sofa checked). Run it after `hip_rig.py`.

## Her necklace (2026-12-05)
`tools/blender/necklace.py` (`tarven_bridge/necklace_rebuild.py`) makes `Female_JewelNecklace` again: a 1.1 mm chain
from her neck's base (as above) walked down her skin as a chain falls (6 mm at the back and sides, 5.6 cm in front), eased
and kept off her skin, with a ring and an eight-sided stone at the bottom; T_pewter and T_gem as before; the skin's
weights. Run it after `shoulder_rig.py`.

## Her face's shape keys (2026-11-21)
Her expressions are shape keys, the way Karryn's Prison layers a face: one expression's brows, another's eyes, a third's
mouth. The game plays them as morph targets (`src/game/face.ts`, `facekeys.ts`); nothing in code moves her face's points
any more.

- **The file:** `art/female_face_keys.blend`. It holds her head (the master's `Female_Body` cut at the neck, z > 1.40 m) and
  her face's pieces: `Brows`, `Mouth`, `Eye_L`, `Eye_R`, `Lash_L`, `Lash_R`. The master itself has no face keys.
- **The keys (79), the same on every piece:**
  - `Brow_<expression>`, `Eye_<expression>`, `Mouth_<expression>` for the 24 expressions. `neutral` is Basis.
  - `Blink` (lids shut), `Look_Left/Right/Up/Down` (her own left/right; she faces +Y, her right is +X), and
    `Pupil_Big/Small`.
  - Every piece's key values follow `Face`'s (drivers). Tarven tab > **Face keys** > **Show** sets a whole expression.
  - **Sculpt <key> on all pieces** pins that key on every piece for sculpting.
- **To the game:** **Send face keys** writes `public/models/female_face.json` (only the points each key moves). The dev
  server reloads the game, and the bridge server reloads. Headless:
  `D:/blender/blender.exe -b art/female_face_keys.blend --python tools/blender/tarven_bridge/face_keys_out.py`.
- **How the game finds the points:** by where they sit in Basis (to 0.002 mm), so the file doesn't depend on the GLB's
  vertex order. Don't sculpt Basis. If the master's face is reshaped, the keys file has to be rebuilt on it, and the
  game warns in the console about points it can't find.
- **Where the first shapes came from:**
  - Brows and mouths were baked from the old face rig (`src/game/facerig.ts`, `tools/bridge/facebake.preview.ts`); they
    match what the game showed before to 0.001 mm.
  - `Look_*` turn each eyeball 16° about its fitted centre.
  - `Pupil_Big/Small` are the master eyes' own keys. The exporter never sent the master's eye keys (it writes Basis), so
    the game hadn't had them before.
  - **The `Eye_*` keys and `Blink` are empty.** The old rig closed the old face's separate lid pieces; her new lids are
    her face skin, which it never moved. Sculpt them.
  - **2026-12-05: the `Mouth_*` and `Eye_*` keys are made by `face_mouth.py`** (Blink by `face_blink.py`): her jaw turns
    about its hinge, her lips' corners, raises, press, pout and round move with smooth falloffs, her cheeks rise with a
    smile, the inside of her mouth follows her lips and clears her teeth, and her lids close to face.ts EYE_SHUT. Each
    expression is a few numbers at the top of the script (MOUTH, EYES). It backs the keys file up to `art/_backup` and
    saves over it; the Brow_, Blink, Look_ and Pupil_ keys are left alone. Then send the keys as usual.
    `D:/blender/blender.exe -b art/female_face_keys.blend --python tools/blender/tarven_bridge/face_mouth.py`
- **Building it again:** `face_keys_build.py` never writes over an existing keys file unless `FORCE=1`, and backs it up
  to `art/_backups` first. Rebuilding throws away sculpted keys. It is built from a bake of a GLB exported from the
  current master:
  ```
  $env:FACEBAKE_MODEL="<that glb>"; $env:FACEBAKE_OUT="ref/_bridge/face_baked.json"; npx vitest run -c tools/bridge/facebake.config.ts
  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/face_keys_build.py -- ref/_bridge/face_baked.json
  ```
- **Checking:** `npx vitest run -c tools/bridge/facekeyscheck.config.ts` loads the model and keys as the game does. It
  reports how far each expression has moved from the old rig.

## Her vulva's and anus's shape keys, and their controls (2026-12-05)
Eight shape keys open and hold her vulva and anus; both games play them over her own vulva and anus meshes
(`src/game/crotchkeys.ts`, Private Account's `src/engine/crotchkeys.ts`; `Dresser.setOpening`, `Dresser.setHold`).

- **The file:** `art/female_crotch_keys.blend`: her hips and upper thighs cut from the master's `Female_Body` (object
  `Crotch`, its overlays T_lingerie and T_pubic left out), her rig with the thighs turned out, and the controls.
- **The keys**, four per part: `<Part>_Open` (round something in her: 1 fully open, 2 stretched), `<Part>_Close`
  (clenched), `<Part>_SpreadL` / `<Part>_SpreadR` (her own left (-X) / right side drawn open by a hand; both, two hands).
  Only the vulva's and anus's own faces (T_vulva, T_labia, T_canal, T_anus, T_anus_skin) move, and never a point her
  skin shares with them (that would tear them from it in the game): each key fades to nothing in from that edge.
- **Where they started (2026-12-05 rebuild):** the old file (2026-11-22) was made before her tunnels went in
  (2026-11-23: the PENETRATION_PREVIEW text, the `Penetrate vulva/anus (tunnel)` modifiers): 1642 of its points were no
  longer on her and its anus keys found nothing. Rebuilt from the master: `Open` is now her tunnels round a shaft
  (`crotch_tunnel_bake.py`: the modifier with the shaft all the way in less with it out, halved, so Open 2 is the
  shaft's whole stretch), kept out to 16 mm along her skin from the slit (8–12 mm from the anus's pucker) and faded in
  8 mm from the edge; `Spread` is 0.6 of Open on its side plus a sideways pull; `Close` presses the lips in and gathers
  the anus's rim. They're starting points to sculpt. The old file is `art/_backup/female_crotch_keys_20261205_140542.blend`.
- **Controls:** the empty `CrotchControls` (in front of her vulva) has a number per key, in the game's ranges
  (`Vulva_Open` 0–2, the rest 0–1), and `Legs_Spread` (degrees her thighs turn out; 25 as built, 0 her rest pose; the
  bones' rest is untouched). Each key's value and each thigh's turn is a driver reading them (plain `var` /
  `radians(var)` expressions, so they work with scripts off). Set them in **Tarven tab > Crotch keys**, in the object's
  Custom Properties, or in the sidebar's **Controls** tab: the text block `crotch_controls_ui.py` (Register on) adds it
  when Blender is allowed to run the file's scripts, with mixes (Rest, Open, Stretched, Two hands, Clench, Anus open)
  and **Reset** (all keys 0, legs 25). Sculpting is as before: the sculpt button pins a key whatever its number.
  `crotch_controls.py` puts the controls on a file built before them.
- **Rebuild** (after the master's crotch or tunnels change; backs the file up to `art/_backup`):
  `blender -b art/female_master.blend --python tools/blender/tarven_bridge/crotch_tunnel_bake.py -- ref/_bridge/crotch_tunnel_bake.json`,
  then `FORCE=1 blender -b art/female_master.blend --python tools/blender/tarven_bridge/crotch_keys_build.py -- ref/_bridge/crotch_tunnel_bake.json`.
- **Send:** **Tarven tab > Send crotch keys**, or `blender -b art/female_crotch_keys.blend --python tools/blender/tarven_bridge/crotch_keys_out.py`,
  writes `public/models/female_crotch.json`; copy it to Private Account's `public/models/` too. Check it with
  `npx vitest run -c tools/bridge/crotchkeyscheck.config.ts` (here) or `npx vitest run tests/crotchkeys.model.test.ts`
  (Private Account): every key point found on `female.glb`, nothing moved on the seam with her skin.
- **The anus in the game:** with its tunnel her anus no longer reads as the game's old disc and cone (`anus.ts`), so
  since 2026-11-23 it never opened; with the keys, the Dresser plays its keys alone (`appearance.ts` shapeAnus). The
  game's own vulva opening is unused while the keys are there. The anus's type and size sliders do nothing on it now.
- **Her master has no controls of its own:** the keys live only in this file. Arm and leg spread for checking the master
  would be the same kind of driver on `Female_UpperArm_*` and `Female_Thigh_*` (not added: the master was another
  job's at the time).

### Her crotch with her legs spread (checked 2026-12-05)
The long spiky faces seen from below with her legs open 25° and arms 70° are her **overlay shells inside `Female_Body`**,
not her skin, keys or tunnels: **T_lingerie** (414 faces, 526 points round her crotch) and **T_pubic** (95 faces,
144 points) are coarse (16–80 mm edges at rest) and lie across the gap between her thighs, their corners weighted
Hips + Thigh_L on one side and Hips + Thigh_R on the other (T_pubic's Hips weight jumps 0.7 across one face), so spreading
her legs pulls them into blades up to 19 cm long. Her skin there stretches smoothly (1 mm faces up to 1.8–3× along her
groin creases and across her perineum, no tears); the vulva and anus pieces stay whole. Fix (on the master, by whoever
owns the overlays): give those overlay points the weights of the skin under them (Data Transfer, nearest face
interpolated, from T_smalls/T_labia, then blurred as `crotch_weights.py` does), and subdivide or drop the faces that
bridge the gap under her crotch. The face and point numbers are in `ref/_bridge/leg_spread_spikes.json`; renders in
`ref/_bridge/crotch_renders/`.

## When the build code changes (keeping your edits)
```
D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/merge_build.py -- [--dry]
```
- It builds her fresh and compares three versions of each object: your master, the baseline
  (`art/female_master_baseline.blend`, her as last built) and the new build.
- An object you didn't touch takes the new build.
- An object only you changed keeps your version.
- An object both changed takes the new build plus your moves.
- Materials you changed are kept. Names stay plain (`T_skin_f`, never `T_skin_f.001`).
- It backs the master up to `ref/_sculpt_backups` first. If the master is open in Blender, revert it there
  afterwards, without saving first.

## Checked (2026-11-20)
- **Export:** an unedited master exports the same GLB as a code build (0 m difference; only build_world's
  factory cube is gone). Sending from the open Blender gives the identical model.
- **Merge:** a hip edit plus a simulated build change merge to exactly base + yours + build's. The hair takes the
  build's version, and your tee colour is kept.
- **Paint:**
  - The Paint UV reuses her own UV seams (repacked islands, corner splits joined), so the GLB keeps all 36,102
    body points.
  - Every outfit and slider shapes to 0.000 mm of the unpainted model. Smart UV had added 4,836 points and moved
    the tee by 9 mm.
  - In the browser, a test mark shows on her face exactly where it was painted.

## Cloth drape notes (2026-11-20)
- Free sleeves crumple, as in every drape tried on this tee. That's why **Pin sleeves past** (0.14 m from her middle)
  is on by default.
- Shrink and strong gravity bunch the turned-under hem.
- The defaults (quality 8, 40 frames, stiffness 15, bending 0.5) settle the tee over a J cup with a straight front.
- Other sliders (hips, waist) and poses still move the cloth the game's way, with the baked drape riding on top.
- A drape is a still shape that follows the bust slider. Cloth that sways while she walks would be a separate,
  in-game feature.

## Known gaps
- The Game look is close, not exact. The game's vertex snap, dither and skin glow only show in a **Game shot**.
- In the game view, recoloured skin shows flat, without the faint mottle the game keeps. The underwear and pubic
  patches are hidden there: the game draws pictures on them, and shown flat they covered her like a white sheet.
- Recoloured materials (2026-11-20): dirndl colours checked against its preset.
- Stopping the server from a terminal can leave its vitest worker running on the port; the panel's **Stop** kills
  the whole tree.
- A dev server started before `vite.config.ts` existed has neither the auto reload nor the Game shot relay: restart
  `npm run dev` once.
