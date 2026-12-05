# Live fights, touches and scenes: build plan (2026-12-04)

Condensed from a planning agent's read of the code at 8bfce56 plus the uncommitted live-view work. Line numbers drift.
Goal: brawls, guest touches and adult scenes happen in the room, in the normal third/first-person camera, with time
running. No panels, no cutaways.

## Key findings

- Rules and presentation are already separate. KEEP the rules, numbers, text and poses: fight.ts (class Fight),
  brawlaim/brawlai/brawlscenes/brawllines/brawlvoices/brawlher/brawlclothes, desire, duel.ts, duelmoves, duelstage
  (pure), touch.ts, touchtalk.ts, sexpose.ts (pose data + placeBody), battlepose.ts (applyPose), brawlscene.ts
  (brawlBeats).
- REPLACE the presentation: fightpanels.ts (menus, needle meters), battleview.ts (cloned bodies in their own scene),
  touchcomic.ts, comic.ts, comicfx.ts, and their glue in game.ts.
- applyPose / placeBody set bones outright on any PoseBones, so they can drive the real room models. No IK exists in
  room code. Body.pose (player.ts ~970-1119) sets every bone each frame, then layers poseShow/poseReaction/poseAct.
- A Fight or Duel is never saved; devresume.ts rebuilds battles by field capture, so keep timers OUT of Fight/Duel.
- With `guardMeter` off, foe swings are rolled: a ready-made "auto guard" accessibility option.
- The Adult content Off/Suggestive/Explicit setting in GAME_CONCEPT 7.8 does not exist in code.

## Fights, live

- fight.ts gets a pure split of act(): `herAct(move, aim?, timed?)`, `foeAct(index)`, `guardLive(pos)`,
  `liveRound()`. act() stays as their exact composition (same random() order) so every existing test still passes;
  add tests/fightlive.test.ts proving equivalence. Tavern passthroughs next to fightMove/fightGuard, each calling
  afterFightStep.
- New pure scheduler brawllive.ts owns three clocks: her action lock (strike 0.55 s, kick 0.8, shove 0.6, grabs 0.9,
  talk 1.4, mind/stance 1.8), a timer per foe (2.4-4.2 s, one swing in the air at a time, paused while
  reaching/offering/downed), and a round clock (~4 s) calling liveRound.
- Aim: new brawlzone.ts `zoneAt(height, foe bones)` -> face / gut / low / knees from the aim ray through the dot
  (third person needs a non-flat aim ray during a brawl). Weak-spot marks from fight.weakSeen, hit % from aimChance.
- Strike: LMB tap = rolled strike; hold and release = timed strike on a ring at the dot (strikeMeterFor/strikeAt).
- Guard: foe swing is telegraphed once; RMB/Space pressed at the right moment -> guardAt (dodge / block / full).
  One new tunable LIVE_SLOW (~0.5). C = her Dodge move.
- HUD: hotbar from fight.choices() (keys 1-9, Q radial for groups), foe stamina + lust over heads, her bars in the
  status card, roll tags in a corner feed, foe lines as speech bubbles.
- Offers and reaches use the live choice strip; Pull away is always last, always enabled; no timer may answer yes.
- Held brawl scenes: brawlBeats poses on her and the foe's real actor in place; one pose held until it lets go.

## Touches, live

- tavern.ts: read-only `touchPrompt` getter and `cancelTouch()` (= Pull away). Keep ticking while the prompt is up.
- New reachrig.ts (two-bone arm IK) and touchspots.ts (the SHOTS table moved out of touchcomic.ts).
- New livetouch.ts: guest's hand reaches (0.85 s), stops 5 cm short and WAITS for her answer; walking >1.3 m away or
  the guest leaving = Pull away. Answer -> tavern.chooseTalk, then the existing in-room reaction (Sibling.react).
- Cloth on her real model: eased top pull, a held skirt lift (new Body.setSkirtHold), an "undress" act. Painted
  underwear can't be moved aside yet without vanishing: owner decision or new art.

## Adult scenes, live

- duel.ts split: `herAct`, `partnerAct`; act() stays their composition.
- Staged pose layer (P0): `Body.setStaged({pose, place, weight})` applied at the end of Body.pose, blending from the
  walk pose; GuestActor "staged" mode.
- stagespot.ts finds the anchor: open floor, the nearest real table, the bar, a wall, her bed. Partners are the real
  guests in the room (or walk in from the door).
- Camera: orbit mode in ViewMode around the participants, with the existing collision; first person from her head.
- Rules cards become a side card; scene choices on the hotbar; Stop always on its own key.
- Room meanwhile: tavern keeps ticking; watchers gather in a ring. Suggested: guests' patience frozen while they watch.

## Build order ([P] = parallel-safe)

Foundation: P0 staged pose layer (player.ts, guests.ts, stagepose.ts) [P]; P1 live HUD primitives (livehud.ts:
subtitles, corner feed, choice strip, hotbar) [P]; P2 ViewMode lock-on / orbit / vertical aim [P]; P3 input: mouse
buttons with press/release timestamps, new keys [P].

Fights: F1 fight.ts live API + tests [P]; F2 brawllive.ts scheduler; F3 brawlzone.ts [P]; F4 wiring in game.ts via a
LiveHost adapter (brawlstage3d.ts); F5 brawlhud.ts; F6 held scenes in the room; F7 retire the brawl panels.

Touches: T1 tavern accessors; T2 reachrig + touchspots [P]; T3 livetouch.ts; T4 live cloth moves (after P0, same file).

Scenes: S1 duel live API [P]; S2 stagespot.ts [P]; S3 livescene.ts + livescene3d.ts; S4 the room meanwhile; S5 side
cards; S6 walking upstairs / to the yard together.

## Smallest playable slices

- Fight: one foe, screen stays "play"; LMB strike by zone, RMB timed guard, Kick/Shove/Talk/Throw keys, bars over
  heads. Reaches/offers fall back to the old panels for now. (~900 lines: F1, minimal F2, F3, P3, thin F4.)
- Scene: the dev scene-pose tester re-pointed to pose her and a partner in the taproom with the orbit camera.
- Touch: one live touch with IK reach, hover-wait, 4-choice strip, in-room reaction.

## Risks

- Tests assert turn order through Fight.act / Duel.act: keep act() a strict composition.
- Esc with the pointer locked is swallowed by the browser: Pull away and Stop need their own key.
- Poses were authored with men drawn 1.1x on an empty stage: in the room they need per-scene offset tuning and will
  clip furniture.
- Guests have no Dresser; undressing a real guest needs new work (swapping to a clone is a vanish).
- Posing more bodies every frame plus IK: limit to people within ~6 m.

## Owner decisions needed

1. Freeze guests' patience while they watch a taproom scene?
2. Keep the old close-up comic panel as an optional inset (default off)?
3. May sleeping / going to bed still fade?
4. Painted underwear during live touches: stays on until "pull aside" cloth exists, or allow it to vanish?
5. Add the Off / Suggestive / Explicit content setting before explicit scenes play in the open taproom?

## Built so far (2026-12-04, scene foundation: P0, P2 orbit, S2, S0 slice)

- **P0 staged pose layer.** `src/game/stagepose.ts`: `Staged { pose (sexpose Body or a BattlePose + mirror), place,
  weight, extra?, scale?, stageScale?, lift?, sway?, from? }`, `applyStaged`, `sceneBreath(t, heat, edge, flinch,
  hard)` and `sceneSway` (moved out of BattleView.pose, which now calls them). `Body.setStaged(staged | null)` /
  `stagedPose` in player.ts, applied by `poseStaged()` at the end of `Body.pose` (after poseShow, poseReaction,
  poseAct, the jump layer and the phone overlay; before hair and skirt solve, so the skirt follows): the room body's own
  PoseBones, hipsBaseY/Z and legLength, set by applyPose/placeBody, then slerped back toward the walk pose by `weight`;
  the root's local place/turn from `place` (eased from `from` or its rest), its scale times `scale`; let go, the root
  goes back to its rest. `Sibling.setStaged`, `Sibling.headTurn`. guests.ts: `Walker.standAt(x, y, z, yaw)`; GuestActor
  mode "staged" (`stage(anchor, staged)`, `staged`, `unstage()` back to the seat or out): no seat logic, posed every frame.
  Tests: tests/stagepose.test.ts (weight 0 = walk pose untouched; weight 1 = placeBody on a copy, three bodies; root
  eased from `from` and restored; man's scale; a Walker at an anchor; sceneBreath).
- **S2 stagespot.ts.** `findStageSpot(kind, her, room, needs)` for "floor" (built round where she stands and faces,
  turned then slid up to 1.5 m to the nearest spot every footprint clears), "table" (nearest real table; the scene
  table's open end on a real end first, the end nearest her first, then the long sides, slid along the edge; that
  table ignored), "bar" (customers' side, slid along), "wall" (nearest long thin collider's face on her side; the
  scene's wall or post face on it), "upstairs" (her bed, along it, raised to its top, BED_TOP 0.55 from the bed's
  build in furnishings.ts). `stageNeeds(scene, joins)` = footprint circles of her, him and any joins (down each body's
  length as laid, knees for a kneeler, nothing above 1.2 m), her place, the scene's table, its wall face.
  `feetClear`, `toRoom`, `bodyFootprint`. House `BAR`, world `TABLE_HEIGHT`/`BAR_HEIGHT` are now exported for it.
  Tests: tests/stagespot.test.ts (rect fixtures).
- **P2 orbit.** viewmode.ts `orbitAround(focus: OrbitFocus {center, yaw, pitch, radius, floor})` (eases onto it over
  0.6 s from wherever the camera was; called again for a new pose), `orbitCenter`, `endOrbit`, `orbiting`. Mouse turns
  it freely (sensitivity applies), wheel zooms 0.8 to 4 m, kept out of the room by the third person's own clearance code
  (now shared: `roomAlong`, `keepInSight`; a line-of-sight ray from the centre, which sits by table tops) and turned
  round to the nearest clear side when the pose's own view is blocked (`clearOrbitYaw`). V in a scene: from her head
  bone, turned with her head, mouse-look clamped to 70 degrees either way. No dot and no aim while orbiting. Spring
  follow, BODY_CLEAR lift, recenter, sprint camera, turnToward are untouched outside a scene.
- **S3 (first cut) livescene.ts.** `LiveScene(kind, anchor, scene, cast, manScale, stageScale)`: eases in (0.8 s, she
  steps from where she stood), blends pose changes (0.5 s), breathes (sceneBreath from her arousal), eases out (0.6 s),
  `release()`. `orbitFocus(fov, aspect)` turns ScenePose.view into the room (yaw + anchor yaw, pitch negated, the
  bodies' laid-out box or the view's focus/distance; an eye-POV view such as footjob's is framed normally).
- **API for the phone camera and others.** `game.liveScene` -> `LiveSceneInfo | null`:
  `{ active, kind, scene, anchor: { kind, x, y, z, yaw, at, top }, participants: [{ role: "her" | "lead" | "join",
  slot, name: "Female" | "Male", root, body, guestId }] }`; `active` false while easing out. Read it each frame.
- **S0 slice: the dev scene pose tester plays in the room.** ] panel -> Scene pose tester -> pick a pose: her (where she
  stands) and a man of the chosen kind (a guest body from makeGuestBody, dressed; one more per join slot with Joins on)
  posed in the taproom at the anchor, orbit camera on them, the tavern ticking round them. `[` steps to the next pose
  (same anchor if it still fits, else a new one), `\` eases out and puts her back where she stood; she can't walk or
  jump meanwhile. Her clothes: top pulled off her breasts for strip, grope, suck, paizuri, standPaizuri (Dresser.setPull,
  eased with the scene); a skirt held up at the back or front for the poses at her behind or between her legs
  (Body.setStaged lift). Nothing is taken off.
- **Scale decision.** Men are grown to SCENE_MAN_SCALE (1.1) as the scene eases in and back as it eases out (Staged
  `scale`), so every contact lands where the poses were tuned; per-scene offsets would mean retuning all 33. ROOM_TUNE in
  livescene.ts holds room-only offsets (doggy: both raised 0.17 so knees and shins are on the floor, not in it); a real
  table's top (0.79) vs the picture's (0.74) raises her 5 cm on it.
- **Checked by eye** (tools/posepreview/livescene.preview.ts renders the real models in world.glb's taproom from the
  orbit's opening view, and reports each body's lowest point). Reads right in the room: kiss, caress, tease, strip,
  grope, stroke, grab, spank, bentover, carry, tableBack, rimjob (at a real table), againstWall and standPaizuri (at a
  real wall), soldierGangbang, kickCounter, doggy (after ROOM_TUNE), cowgirl/reverse (her 7 cm in the floor), joins.
- **Needs tuning** (the picture never showed a floor): a kneeling or squatting body goes through it: her in kneel,
  throat, paizuri, gangbang, downed (16-20 cm), prone (10), piledriver (33, her shoulders), footjob (16); him in suck
  (26), licked (41), missionary and used (21), prone (24), slumped (17); tableBent her toes 13 cm in the floor off the
  table's end. Raising one body moves its contact with the other, so these need the KNEEL legs/drops retuned per pose
  (or foot bones pointing the toes in a kneel). lapRide has no bench in the room (both on air): it needs a "seat" anchor
  at a real chair. kickCounter's join stood on the picture's bench. The bed scene (upstairs) is unit-tested but not
  rendered (the bed is built in code, not in world.glb).
- **Can't be acted out yet (left on, not vanished):** her leggings and painted underwear (no pull-aside cloth: owner
  decision 4); her shoes (the picture went barefoot; in the room they stay on, heels through the floor kneeling); his
  clothes (guests have no Dresser). The partner is a body made for the test, appearing in place (no walk-in yet). A
  drunk sway still tips her Sibling group a little during a scene.

Next, in order: S1 duel live API [P]; P1 live HUD primitives [P]; P3 input timestamps [P]; S3 rest (livescene3d.ts:
real guests as partners via GuestActor.stage, walking to the anchor, Duel moments driving setScene/jolt/heat); S4 the
room meanwhile (watchers ring, frozen patience); S5 side cards; kneel/floor retune above; "seat" anchor for lapRide;
S6 walking upstairs together. Fights F1-F7 and touches T1-T4 as above (T4 can reuse Staged.lift for a held skirt).

## Rhythm (2026-12-04)

- **Scenes move now, not only hold.** `src/game/scenerhythm.ts`: every scene pose has a `Rhythm` (thrust, ride, bob,
  sway, slap). The pose as tuned is the stroke's deep end; each body's `Motion` says how far it is from there at the
  shallow end (along its own front and up, plus arch, drop, torso, head, arms, legs), with a `lag` so whoever's pushed
  moves just after whoever pushes. Our own motion; nothing taken from any other game.
- **LiveScene** plays it: pace (W / S in a scene: Slow, Steady, Fast, Frantic) eases the rate (0.8 to 2.6 strokes a
  second) and size; her build rises with the pace (a kiss slower than being taken) to her peak: held deep, shuddering,
  CLIMAX_TIME 3.2 s, then back to slow at AFTER_CLIMAX. `beat` ({ struck, climax }) each frame: a cloth sound on each
  stroke, a notice at her peak. Tests: tests/scenerhythm.test.ts. Preview: livescene.preview.ts PACE, WARM, FRAMES, FRAME_DT.
- **Still to do:** real moans and skin sounds (no such clips yet), the camera's small push on each stroke, her soft
  bust bones answering the stroke (check they do in game), retune the kneel/floor poses (above) so the motion doesn't
  dip a body further into the floor.
