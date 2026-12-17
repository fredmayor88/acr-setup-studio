# What this site and the companion app assume about the game, and how to check it after a game update

Everything here was measured on **ACR 0.7** with the **Lancia Stratos**; what was also measured
with the **Skoda Fabia RS Rally2** says so in its row. The game is in early
access: an update can move a field, change a sign or change what the game sends in a pause, and
nothing in the site's own tests will notice, because the tests run on recordings made with 0.7.

This file lists each assumption, what was measured, which code leans on it, and how to check it
again. Read it when a new game version is out, before trusting the Setups tab's replay or the
companion app's recorder on it.

Where things are:

- **This file**: every assumption, in two halves. First the running game (its live data, what
  the recorded numbers mean), then the game's files and code (everything the Setups tab's model
  was built from). For each: the code that leans on it and how to check it.
- [`game-files/FINDINGS.md`](game-files/FINDINGS.md): the research notes behind the second half
  (how each thing was found, formulas, addresses in the 0.7 exe) and the scripts that read the
  files and the exe.
- [`telemetry/`](telemetry/): three scripts that redo the measurements of the first half on a
  new recording.
- The companion app: <https://github.com/fredmayor88/acr-setup-studio-companion> (`internal/telemetry`
  is the recorder, `internal/game` finds the game and its save folder).
- After the two halves, sections of their own: the Gearing pages and the power and torque curves,
  the cars one by one, everything typed in by hand, what to do when an update adds something,
  the checks done in the game by hand, the companion app, and where the checks are thin.

## Start here: the order of work after a game update

Do the steps in this order. Each names the section with the details. When a step disagrees with
this file, stop and settle that first: the later steps build on the earlier ones. With nothing
changed, the whole list takes about two hours.

1. **Write down what changed.** The new game version (the tools read `ProjectVersion` from the
   install) and the patch notes. Mark which of these the notes name: physics, suspension, tyres,
   a car's data, a new car, a new stage, the setup screen, telemetry. Those sections come first.
2. **Start clean.** Both repositories committed, so that every difference
   after this is the update's.
3. **The companion app, five minutes** ("The companion app" → "What to check, in order", steps 1
   to 5): the game is found, a run is recorded, the list shows its stage and car. If this fails,
   the Drive check still works: `record.py` reads the game's memory itself.
4. **Drive** (20 minutes; "The check after a game update" → "Drive"): the session, `session.py`,
   `fit.mjs` on the Stratos. It says whether the game still does what the model assumes. While
   the recording plays on the page, also look at "The marks, the bump light and the body hits" and
   "What the dashboard shows": no script checks those.
5. **Rebuild** in the order of "Rebuild: the steps" → "The order". Read every diff. A changed
   value is the patch; a missing key, a `null` or a value of the wrong size is a layout that moved.
6. **The gearing pages' own checks** ("The Gearing pages and the power and torque curves" →
   "Checks after the export").
7. **The numbers typed in by hand** ("Typed in by hand": every row). A rebuild does not refresh
   them, and the tests pass with the old ones.
8. **The cars the diff touched** ("The cars, one by one"). A car whose mass, fuel, weight split,
   hubs, springs or suspension asset changed needs its own standstill recording again before its
   replay can be trusted.
9. **In the game, by hand** (10 minutes; "In the game, by hand").
10. **What the update added or removed** ("When an update adds or removes something"): a car, a
    stage, a surface, a tyre, a setting; and the demo runs the site ships.
11. **Tests** on the PC with the game: `npm test` and `npm run test:build` (the tests that compare
    the shipped data with the install run only there), which include the readers' tests.
12. **Write it down**: a row in the version log at the end of this file with the game version, the
    app version and what was checked; new test fixtures only if the old ones no longer stand for
    the game; then the site's changelog and the release.

## The check after a game update

Two parts. Do both: the first sees what the game does, the second what its files hold.

- **Drive** (about 20 minutes): the session below.
- **Rebuild** (about 15 minutes): build the data again from the new install and compare. The
  steps are in "What comes from the game's files and code" → "Rebuild: the steps".

### Drive

You need the game, Python 3 with numpy, and Node. Use a car and setup whose values you know: the
Stratos on its default gravel setup (`Gravel · Balanced`) is the reference.

1. Start the recorder, then the game:
   `python research/telemetry/record.py <folder>`
2. Drive this session (it is the one of 2026-12-07; each step makes one of the cases below):
   1. Start a gravel stage. Stand at the start line through the countdown. Drive 20 s.
   2. Pause for 10 s, resume, drive 10 s.
   3. Restart the stage from the pause menu. Drive 20 s.
   4. Leave to the main menu. Wait 10 s.
   5. Start another stage, with another setup if you can (a tarmac one). Drive 20 s or more.
   6. Finish that stage if it is short. Stay on the result screen 10 s.
   7. Watch the game's own replay for 20 s.
3. Stop the recorder (create a file named `stop` in the folder, or wait for its time limit).
4. `python research/telemetry/session.py <folder>` and compare with "The shared memory" below.
5. For each stage driven, take its long LIVE run from that list and run
   `node research/telemetry/fit.mjs <folder>/packets.bin <first> <last + 1> lancia-stratos Gravel GravelHard`
   (the setup's name and the tyres as driven) and compare with "What the recorded numbers mean".
   Every line the script prints says what is expected.
6. If everything agrees: cut new test fixtures from the new recording if the old ones should be
   replaced (`tools/make_replay_fixture.mjs`), and note the game version here.
   If something differs: the section of that assumption names the code to change.

The recordings of 0.7 are kept by the owner outside the repositories (an 82 s gravel run and
the 9-minute session above). The fixtures in `test/fixtures/replay-*.bin` are cut from the first,
except `replay-skoda-still.bin`, `replay-mini-still.bin`, `replay-alfa-still.bin`, `replay-fulvia-still.bin` and `replay-alpine-still.bin`, cut from the 2026-12-08 recordings of the Skoda Fabia RS Rally2, the Mini Cooper S, the Alfa Romeo GTA, the Lancia Fulvia (its second run) and the Alpine A110: each a standstill at a start line.

## The shared memory

The game publishes live data the way Assetto Corsa and Assetto Corsa Competizione do: three
named pieces of shared memory, with the ACC layout.

| Assumption (ACR 0.7) | Code that leans on it | How to check |
|---|---|---|
| Names `Local\acpmf_physics`, `Local\acpmf_graphics`, `Local\acpmf_static`. The game's process is `acr.exe`. | App: `internal/telemetry` (names), `internal/game` (process name). | `record.py` prints "memory found" as soon as it can open all three mappings by these names, which can be before a stage loads (in the main menu they exist and are zero). |
| Physics page: 800 bytes used, little endian, `packetId` (int32) at byte 0. | App: `PacketBytes = 800`. Site: `PACKET_BYTES` in `js/setups/telemetry.js`. | `session.py`: the live packets have 370 or more filled bytes; `fit.mjs` reads sensible numbers. |
| While driving, a new packet every 3.000 ms (333.3 a second), `packetId` + 1 each time. | Site: time comes from packet numbers (`columns` in `telemetry.js`). App: a ring sized at 334 records a second, 25 minutes by default and 15 to 60 by its setting (app 0.3.0; 20 minutes in 0.2.1, 15 in 0.2.0). It holds driving only, so its length in time stands only while the game sends about 333 packets a second. | `session.py`: LIVE runs at 333.3/s, skipped ids 0 (a few in the first seconds of a stage loading). `fit.mjs` line 1: 3.0000 ms. |
| Main menu, no stage loaded: all three pages are zero, no packets, `packetId` 0. A new stage starts counting from 1. | App: a new stretch starts when the packet number does not go up, after an empty packet, after 1 s without a packet, and when the memory was opened again. Site: `runs` cuts there. | `session.py`: the empty run between two stages has almost no packets and the next LIVE run starts at a low `packetId`. |
| **Pause: "empty packets".** The game keeps sending packets with the next `packetId` and every other byte zero, 750 to 800 a second. On resume the car is where it was (one packet's travel) and `packetId` has moved on by the number of empty packets. | App: an empty packet (bytes 4..799 zero) is not kept, and it ends the stretch. Site: a pause joins two stretches into one run and its time skips the pause (`runs`, `join`). | `session.py`: an `empty` run at 600 to 800/s between two LIVE runs; the second LIVE run says "from the last live packet: 0.05 m". |
| **Restart from the pause menu:** empty packets, about 10 live packets at the old place, about 100 empty ones, then live packets at the start line at speed 0. `packetId` goes on. | Site: a run is cut where the car jumps more than 5 m (`JOIN_M`) beyond what its speed covers in the time between, from one stretch to the next and inside a stretch (read on every 100th record). Two stretches join into one run only with the same car and track names and a rising `packetId`. A run with less than 5 s above 5 km/h is not listed (`MOVING_S`, `MOVING_KMH`). | `session.py`: after the pause's empty run a LIVE run of about 0.03 s, an empty run of about 0.3 s, then a LIVE run that starts hundreds of metres away at speed 0. |
| **Stage finish, result screen, the game's own replay:** the car is slowed to walking pace, then only empty packets. The game's replay publishes nothing. | The app never holds anything but the player's own driving; the page needs no rule to tell a replay from a run. | `session.py`: the last run is `empty` and covers the result screen and the replay. If it shows LIVE packets during the game's replay, the page needs a rule to drop them. |
| No empty packet inside a piece of driving. | App: one empty packet ends the stretch. | `session.py`: the LIVE runs are long and few; a flood of short runs means this broke. |
| Static page: `carModel` is 33 UTF-16 units at byte 68, `track` 33 units at byte 134. The player's name starts at byte 200. `carModel` equals `car.name` in `setups-data/<slug>.game.json` (`Lancia Stratos HF`). `track` is the game's own name for the road (`Greece Loutraki - Aghii Theodori`, `Alsace Obersteigen`), not always the stage's title in the menu. | App: copies 200 bytes of the static page and never more. Site: `staticNames`, and `car.replay.carModel` decides which car's page may load a run. | `session.py`: the last block prints `carModel` and `track` at each change. |
| The static page is written a little after a stage's first physics packets: at packet 6 it was still zero, by packet 14 it was filled. It goes back to zero when the stage is left. | App: a stretch's copy of the static page is taken again at each record until it is not all zero; after that it never changes. | Start the game, drive the first stage, open the page's list: the run must show its stage name. A line with no stage and no car name means the names came later than the app waited for. |
| Graphics page: `status` is 0 all the time, also while driving. `currentTime` (text at byte 12) is the **stage clock**, used since drive round 139. The app hands the page the first 42 bytes of this page with each record (`graphicsBytes` in its index, 42; records of 808 + 42 bytes when the page asks with `graphics=1`): packet number (int32, byte 0), status (int32, byte 4), session (int32, byte 8), then the clock as text at bytes 12 to 41, up to 15 UTF-16 units (little endian) ended by a zero unit, such as `02:40.127` (minutes, seconds, thousandths); all zero when the app could not read the page. What one recording of the game (0.7) showed: it is `00:00.000` while the car waits at the start (about 14 s of records), then counts; it holds during a pause (the app keeps no records in a pause) and starts at 0 again after a restart (which is a new run already); at the finish line it stops and keeps the final time while the game slows the car (about 9.5 s more of records), on the result screen and in the game's own replay; the game rewrites it about 100 times a second while records come 333 times a second, so 3 or 4 records in a row carry the same text; it does not keep pace exactly with the packet count (over a stage of 160 s it was 61 ms behind the packets' 3 ms each), so the page takes the clock's own values and never works the stage time out from the run's time and one offset. | Site: `stageClockMs` (the text as whole milliseconds, -1 when it is not a clock) and `columns` (the column `stageMs`), `stageTimes` (the stage time at each record: a clock step is a series of equal values, and inside it the time goes on with the run's time up to the next step), `stageResult` (the final time, only when the run ends on the finish: the last value held for at least 1 s, after a smaller one), all in `js/setups/telemetry.js`; the run file's column `stageMs` and the stage time in its name (`js/setups/runfile.js`); the player's row (`showStageClock` in `js/setups/page.js`); the list of runs shows the stage time too (`runs` reads it on every 100th record). The clock counts as running only when its next step comes within 0.25 s (`STAGE_HOLD_S`), a final time must be held 1 s (`STAGE_DONE_S`), and the page takes the clock from an app that hands 42 bytes or more. App: the 42 bytes with each record. | **Drive:** finish a short stage, load the run on the page: the time after `Stage` at the end of the run must be the time the game's result screen showed (and the file's name ends with it). `session.py` prints the clock only on the lines where the car, the track or the graphics status changes, so it shows that the clock starts at `00:00.000` and not that it counts; see it count and hold its last value on the page (the stage time in the player's row while the run plays). An app without the 42 bytes (up to 0.2.1) shows no stage time and nothing else changes. |

### The physics page: the fields the site reads

One table in the site holds these: `FIELDS` in `js/setups/telemetry.js`. Offsets in bytes; float32
unless noted; four-valued fields in the order **front left, front right, rear left, rear right**.

`packetId` int32 @0 · `gas` @4 · `brake` @8 · `gear` int32 @16 · `rpms` int32 @20 · `steerAngle` @24 ·
`speedKmh` @28 · `velocity`[3] @32 · `accG`[3] @44 · `wheelLoad`[4] @72 · `wheelsPressure`[4] @88 ·
`wheelAngularSpeed`[4] @104 · `suspensionTravel`[4] @184 · `heading` @208 · `pitch` @212 ·
`roll` @216 · `localAngularVel`[3] @296 · `clutch` @364 · `tyreContactPoint`[4×3] @420 ·
`tyreContactNormal`[4×3] @468 · `tyreContactHeading`[4×3] @516 · `localVelocity`[3] @568.

The rest of the 800 bytes is named in `MORE_FIELDS` in the same file, with the names and the layout of Assetto Corsa
Competizione. A run and its file keep each of these values that is not 0 in every record. The page reads only `slipRatio` (a wheel's spin and lock) and `brakeBias` (the setup check) of them, below.
Filled in 0.7 (four recording sessions, several cars): `fuel` @12 · `wheelSlip`[4] @56 · `tyreCoreTemperature`[4] @152 ·
`airTemp` @288 · `roadTemp` @292 · `finalFF` @308 · `brakeTemp`[4] @348 · `brakeBias` @564 · `currentMaxRpm` int32 @588 ·
`mz`[4] @592 · `fx`[4] @608 · `fy`[4] @624 · `slipRatio`[4] @640 · `slipAngle`[4] @656 · `tyreTemp`[4] @696 · `waterTemp` @712 ·
`padLife`[4] @740 · `discLife`[4] @756 · `ignitionOn`, `starterEngineOn`, `isEngineRunning` int32 @772, 776, 780 ·
`slipVibrations` @788 · `gVibrations` @792.

Measured on the tyres' values (Stratos and Skoda Fabia RS Rally2, tarmac and gravel, above 30 km/h): `fx` is the force along
the wheel and `fy` the force across it, in newtons, `fy` positive to the car's left. Turned into the world with
`tyreContactHeading` and summed, they follow the car's horizontal acceleration with a correlation of 0.96 to 0.99, and the
mass they give is within 4 % of the mass the four `wheelLoad` give. `slipRatio` agrees with the slip worked out from the wheel's speed and its contact
point's movement (correlation 0.97 to 1.00). `slipAngle` is in radians. The temperatures are in kelvin.

Empty in 0.7 (zero while driving): tyre wear, dirt and inner, middle and outer temperatures, damage, brake pressure, ABS and TC activity,
turbo boost, `camberRAD`, `rideHeight`, `cgHeight`, and in the static page
`tyreRadius` and `suspensionMaxTravel`. If an update fills them, the body's height and the camber
could be read instead of worked out.

## What the recorded numbers mean

The world is in metres, Y up. Facing along +z, +x is to the left.

| Assumption (ACR 0.7) | Measured | Code that leans on it | `fit.mjs` line |
|---|---|---|---|
| `suspensionTravel` is the **spring's compression**: free length + adjuster ring − spring length. It is not the wheel's travel. | At standstill the page's own model (`Axle.forces(...).x` under the recorded wheel load) gives the recorded value within 0.7 mm (gravel default) and 1.3 mm (tarmac default). The other surface's default setup is 43 to 46 mm off. Skoda Fabia RS Rally2 (2026-12-08), with its anti-roll bars counted: within 0.8 mm (gravel default) and 0.3 mm (tarmac default). The check reads the **settled end** of the longest stretch under 0.5 km/h: the mean over its last 2 seconds (all of it when it is shorter), because a car can take many seconds to come to rest after the stage starts. A car measured to settle slowly has `settleSeconds` in its `running` numbers (Alpine A110 10, Lancia Fulvia 12): on a shorter standstill the check gives no verdict. Fiat 131 Abarth and Mini Cooper S (2026-12-08, tarmac default, the Mini with its own spring rate): `fit.mjs` says fits, 2 mm and 0.7 mm. Peugeot 306 Maxi, Peugeot 208 Rally4, Lancia 037 and Fiat 124 Abarth (2026-12-08, tarmac default): fits, 0.2 mm (306, first start; 0.1 mm on its second start), 0.2 mm, 0.6 mm and 0.7 mm. Lancia Delta S4, Audi Quattro, Lancia Delta Integrale, Subaru Impreza and Citroën Xsara WRC (2026-12-08, tarmac default): fits, 1.1 mm, 0.3 mm, 0.5 mm, 0.2 mm and 0.8 mm. Lancia Delta S4 Evo2, Hyundai i20 Rally2, Peugeot 206 WRC and VW Polo R5 (2026-12-08, tarmac default): fits, 1.2 mm, 0.4 mm, 0.2 mm and 0.4 mm. Alfa Romeo GTA, Lancia Fulvia (second run) and Alpine A110 (2026-12-08, tarmac default, with their measured numbers, see "Known, not explained"): fits, 0.9 mm, 0.2 mm and 0.1 mm; the Fulvia's first run, which stood 13.2 s, fits by 0.5 mm. (Before the settled end was read, the mean over the whole standstill gave 1.7 mm on the Mini, 0.3 and 2.5 mm on the 306, 0.4 mm on the 208 and 0.2 mm on the Audi.) | `js/setups/replay.js`: the travel table, `checkSetup`. | 3 |
| `wheelLoad` is in newtons, the force between tyre and ground. It holds the hub's weight too, and at impacts the tyre's damping force. | Standing: 2133, 2208, 3114, 3080 N = 1,074 kg on the four tyres (both stages). | `replay.js`: `checkSetup` takes the hub's weight off; the tyre's squash. | 2 |
| `wheelsPressure` is in psi and is the setup's pressure at the start (28/28 gravel default, 25/26 tarmac default). | Stratos: as set. Skoda Fabia RS Rally2: its gravel default read 29 / 29 as set. | `given.js`: the tyre's stiffness (`tyreStiffness`, for the page's measures and the replay). | 2 |
| The tyre is a spring with damping: `k·s + c·ds/dt = load`, `k = stiffnessDeflated + stiffnessPerPsi × psi` and `c = damping`, all from the game's tyre data. | Fitting `c` freely to a bumpy gravel run gives the least mismatch at 500 to 750 N·s/m; the data says 500. Scaling `k` gives a shallow least between 0.85 and 1.2. | `replay.js`: the squash (`loaded radius = radius − s`); `given.js`: `k` (`tyreStiffness`). | 6, 7 |
| `tyreContactPoint` is the ground under the tyre, **also while the wheel is in the air**, and it lies **straight under the wheel centre** (world down), whatever the ground's slope or the wheel's lean. | The rear tyre's point matches the height the front tyre recorded at the same spot: median 0.2 mm, 90% within 2.7 mm. Taking the ground's slope (`tyreContactNormal`) or the wheel's lean into the height made the fit worse or changed nothing. | `replay.js`: the body's height; `telemetry.js`: the ground lines. | 4 |
| `tyreContactNormal` is the **ground's normal** under each tyre, in the world (Y up). Its length is about 1, but not always: normalise it. The slope it gives along a level unit direction d is −(n·d) / n.y. | Five runs of one stage (tarmac and gravel setups): the median length is 1, some are shorter, down to 0.66. Along each wheel's own path, the slope from its normal against the slope of its contact points: correlation 0.92 to 0.99, fitted factor 0.98 to 1.00, 0.4 to 0.9 degrees rms apart. Across an axle, the mean side slope of its two normals against the slope from one contact point to the other: correlation 0.97 to 0.99, factor 0.97 to 1.02, 0.7 to 1.4 degrees rms apart. The side slope under the left wheel differs from that under the right one by 2 to 4.6 degrees rms: the ground is not one plane across the car. | `telemetry.js`: the ground beside the tracks (`ground` with `beside`). | 8 |
| `tyreContactHeading` is a unit vector along the tyre on the ground, pointing **backwards**. | Front wheels follow `steerAngle`; rear wheels stay within 0.7° of the car's direction. | `replay.js`: the front wheels' steering. | 5 |
| `heading = atan2(−forward.x, forward.z)`, forward being the car's direction on the level. | Against the contact points: within 0.05° at standstill, 95% within 0.4° driving. | `replay.js`: `levelFrame`. | 5 |
| `pitch` positive is nose up; `roll` positive is left side down. The body's rotation is pitch about x after roll about z. | Standing on a slope: pitch 2.87° on ground 2.82° nose up; roll 2.84° on ground 2.78° left side down. Driving, they agree with the plane through the four wheels to about ±0.2° and ±0.3°. | `replay.js`: `rotation`. | 2, 5 |
| `steerAngle` is positive to the **right**; between 21° and 35° at the road wheels per unit, depending on the car (about 33° on the Stratos, 26° on the Skoda, 21° on the Citroën Xsara WRC). | r = −0.999 against the wheels' own direction. Skoda Fabia RS Rally2: about −26° of road wheel per unit (−26.4° on gravel, −25.1° on tarmac). Fiat 131 Abarth −26.7° and Mini Cooper S −26.6°. Peugeot 306 Maxi −25.0° (−24.8° on its second start), Peugeot 208 Rally4 −26.3°, Lancia 037 −25.8°, Fiat 124 Abarth −31.3° (2026-12-08, tarmac default). Lancia Delta S4 −27.0°, Audi Quattro −27.0°, Lancia Delta Integrale −27.2°, Subaru Impreza −32.7°, Citroën Xsara WRC −21.2° (2026-12-08, tarmac default). Lancia Delta S4 Evo2 −25.8°, Hyundai i20 Rally2 −22.4°, Peugeot 206 WRC −21.2°, VW Polo R5 −24.3° (2026-12-08, tarmac default). Alfa Romeo GTA −34.6°, Lancia Fulvia −31.7°, Alpine A110 −31.4° (2026-12-08, tarmac default). Over the 19 cars of the tarmac recordings of 2026-12-08 the road wheel turns −21.2° to −34.6° per unit. | Nothing reads it for drawing (the wheels' direction is recorded); a test compares. | 5 |
| `velocity` is in the world; its y is the body's vertical speed. | Used only while no wheel has load (a jump): the body's height follows it between the last and the next loaded moment. | `replay.js`: the stretch with no loaded wheel. | (in the tests) |
| **A wheel's spin and lock** is the game's `slipRatio`, per wheel in the field's order (front left, front right, rear left, rear right): how much faster (positive, spin) or slower (negative, lock) the wheel turns than the ground under it moves, as a share of the ground's speed: 0 rolling, −1 locked, +1 turning twice as fast as the ground. The page counts it only while the wheel has load (`wheelLoad` above 0). **While the wheel moves backwards over the ground the game turns its sign round**: a locked wheel sliding backwards reads about +1, a wheel spinning backwards a negative value. So the site turns it back where the wheel's own speed along its heading (its contact point's movement over 5 records each way) is 0.5 m/s or more backwards; there a wheel that turns forwards (1 rad/s or more) has no value, as the recorded value does not tell spin from lock when the wheel and the ground go opposite ways. Slower than 0.5 m/s the sign stays as recorded, and a wheel turning slower than 1 rad/s is never spin. A lock is never more than 100 %: where the wheel's turning changes quickly the game's value lags it, so under −1.02 it is −1 on a wheel that does not turn (under 1 rad/s) and has no value on one that turns, and from −1.02 to −1 it is −1. | Checked against the slip worked out from the recorded values: the wheel's rim speed (`wheelAngularSpeed`, rad/s, **positive forward**, × the tyre's **free radius**) against the ground's speed along the wheel (its `tyreContactPoint`'s movement over ±0.025 s projected on `tyreContactHeading`, which has **length 1** and points to the **wheel's rear**): correlation 0.97 to 1.00 on the recordings above. Moving backwards, against that worked-out slip (2026-12-16, the five recordings where wheels move backwards, wheel-records at over 3 km/h with a worked-out slip of 10 % or more): the recorded sign is wrong on 14 of 72, 1878 of 2011, 2303 of 2512, 1002 of 1109 and 0 of 20 wheel-records; turned round by the car's forward speed 56, 157, 57, 169 and 0; by each wheel's own direction as above 16, 18, 48, 0 and 0 (50, 5, 16, 21 and 20 of them without a value). `slipRatio` is 0 while the car stands still, and at a launch under 10 km/h it reaches about +8, more than the worked-out slip showed, which divided a spin below 20 km/h by 20 km/h. The worked-out slip itself, on a 192 s gravel run of the Stratos (332 records a second), sampled above 30 km/h: the heading's length 1.0000 (least to largest), its dot product with `velocity` negative in every sample, `wheelAngularSpeed` positive in all but the locked samples. With the brake off above 20 km/h the front wheels, which nothing drives, read −0.3% to +1.5% (1st to 99th percentile, radius 0.299 m), the rear wheels' median about +8.5%. | `telemetry.js`: `wheelSlipRatio` (the sign the same in both directions) and `wheelSlipAround` (the spin and lock fill of the panel's wheels, their tooltip and the details' Slip column, smoothed over the half second around the moment shown). A run saved before the file kept `slipRatio` shows no spin or lock. `js/analysis`: `tyre.slipRatio`, the lock-up and wheelspin events and `brakes.wheelLocked` take `wheelSlipRatio`; `grip.js` leaves a wheel moving backwards out of the limit. | (in the tests) |
| **The game turns a wheel on the tyre's unloaded radius**: the rolling radius in `wheelAngularSpeed` and `slipRatio` is the tyre's unloaded radius (`radius` in the car's tyre data), not the loaded one. So nothing in the recording shows how far a tyre is squashed. | 2026-12-16, 26 recorded stretches of 20 cars on tarmac and gravel: the radius worked out as the speed along the wheel × (1 + `slipRatio`) ÷ `wheelAngularSpeed` (the median over steady records: 30 km/h or more, the wheel loaded, slip ratio within 0.02, slip angle within 2°) lies 0.96 mm under to 0.28 mm over the data's unloaded radius of the tyres the stretch most likely had, on every axle. The squash it would show is 0.4 to 0.5 mm, against 8 to 15 mm from the tyre's stiffness and load, and it does not follow the load (r about 0). 2026-12-16/17, nine Stratos runs with the tyres the player named: the front within 0.18 mm on every run; the driven rear 0.55 mm over on gravel, 0.73 and 0.97 mm over on snow, so a driven axle is held to 1.5 mm and the other to 1 mm. On pieces of 60 s of the wet and snow runs the driven rear reads 1.71 to 2.15 mm over on 4 of 23 pieces (the front within 0.28 mm on all): a stretch that short can refuse the tyres fitted. To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C21 --named <list>` on fresh recordings; the tyres the player named must fit within 1.5 mm on a driven axle and 1 mm on the other. A radius that falls with the load, or one several millimetres under the data's, means the game now rolls the wheel on its loaded radius. | `js/analysis/slide.js`: `tyreRadiusCheck` (the wheels' size against the tyres named for the share of the limit slip; `RADIUS_FIT_DRIVEN_M`, `RADIUS_FIT_M`); `js/analysis/measurements.js`: `tyre.squash` is not given; `testlib/analysisRun.js` turns its wheels on the unloaded radius. | (none) |
| **The tyres' force grows with the slip angle as steeply as their data says.** At slip angles of 1 to 2 degrees a tyre's force over its load grows with the tangent of the slip angle at about `muY0 × gammaY ÷ tan(limitAngle)` of the tyres fitted (no `muY0`: `muX0`; no `gammaY`: 2.25). So the run's own forces tell which kind of tyre was on, without the run's highest force. | 2026-12-17, 35 runs (26 of 20 cars, nine Stratos runs), each axle's median of hypot(`fx`, `fy`) ÷ load ÷ tan(slip angle) over the tyre-records above 30 km/h, over 1200 N, slip angle 1 to 2 degrees, slip ratio within 0.01, not rolling backwards, against that number: the tyres fitted (named by the player on 9 runs, the setup's on the others) read 0.67 to 0.98 on the 64 axles with 1 s or more, none refused. With the limits 0.5 and 1.2 (an axle counts with 1 s; refused when every axle that counts is under 0.5, or every one over 1.2, the ratio as the answer shows it, in 2 decimals): of the other tyres whose size fits, gravel named for dry tarmac is refused on 24 of 24, full snow on 8 of 8, winter on 14 of 14, wet on 3 of 19; dry tarmac named for gravel on 3 of 3; dry tarmac named for wet on 0 of 6. Soft, medium and hard of one kind read within 0.05 of each other and are not told apart. On pieces of 30 s the tyres fitted were refused on none of 136. To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C33,C34 --named <list>`; the tyres the player named must not be refused, and gravel tyres on dry tarmac must be. | `js/analysis/grip.js`: `tyreCheck` (`CHECK_FROM_DEG`, `CHECK_TO_DEG`, `CHECK_RATIO`, `CHECK_LOAD_N`, `CHECK_KMH`, `CHECK_LEAST_S`, `FITS_FROM`, `FITS_TO`, `GAMMA_LEAST`). | (none) |
| **On a dry road a place with unused grip is under 0.30 of the limit slip on tarmac tyres and under 0.25 on gravel tyres.** Gravel tyres give their most force lengthways at about 0.75 to 0.83 of the data's limit slip (five gravel runs), so the same nearness to the limit is a share of 0.30 × 0.78, 0.23 to 0.25. | 2026-12-17, the test of the rule (`tools/check_analysis.mjs` C25: 95 % of the places' time under 70 % of grip used, of force over load against the run's own highest of each axle with 3 s at its limit, and of the car's acceleration), on the recordings with 2 s of places or more: 20 on dry tarmac, all pass at 0.30. On gravel at 0.30 one of 4 failed (grip used 92.9 %); 0.25 was set before it was run, and all 4 pass (the fifth has no place). To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C25 --named <list>`. | `js/analysis/grip.js`: `unusedGrip` on a dry road (`PLACE_SLIDE`, `PLACE_SLIDE_GRAVEL`, `placeSlide`). | (none) |
| **On a wet road and on snow the run's own highest force stands in for the tyres' limit, only where an axle was at its limit for 3 s.** The tyres' limit slip there is not known, so unused grip is taken where both axles' force over load was under 60 % of the highest the run reached (the 99th percentile over 0.1 s). A run that never pushed an axle to its limit has a highest lower than the tyres could give, so the rule is used only when an axle was at its limit (slide share 0.8 to 1.5, over 1200 N, above 30 km/h) for 3 s or more. | 2026-12-17, one car on one stage: wet 2 runs (TarmacWet), snow 3 runs (FullSnow). The highest force over load front/rear: wet 0.98/1.07 and 0.90/0.96, snow 0.70/0.73, 0.70/0.76 and 0.61/0.68; at the limit (s, front/rear) 28.4/60.8, 1.1/19.5, 8.6/49.9, 5.6/51.4, 0.8/13.0. Measured against a hard run of the same stage, a careful run measured against itself misses about a sixth to a third of the time with grip left. Of 23 pieces of 60 s of these runs, 14 answer, 5 are refused by the gate (4 of them of the calm snow run) and 4 by the wheels' size. The 0.30 slide share of the dry road fails on all three snow runs, so it is not used there. To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C35 --named <list>`. | `js/analysis/grip.js`: `unusedGrip` on a wet road and snow (`OWN_UNDER`, `GATE_S`, `ROAD_TYRE`), `forceLoadReference`. | (none) |
| **The brake bias** `brakeBias` is the setup's front brake bias (`Brakes.BrakesMain.FrontBias`) in the setting's own unit and steps (0.005). The player can move it during a stage with keys the game lets them assign, so the setup check takes the value at the stage's start, as the analysis chooses it (telemetry.js `stageSpan`: the attempt that counts, its last record of 0; without a clock that runs, the first moving record). | Checked on 28 recorded stretches (2026-12-16): the same value through each run. The owner's runs of 2026-12-16 (Stratos): on one the bias was moved during the stage, 0.48 to 0.465 in three steps of 0.005 from stage time 114.2 s; on another it was moved before the start, 0.53 in the file's first records and 0.47 from 12 s before the clock ran; both setups fit at the start; the Stratos default 0.53 is recorded as 0.53 (a 32-bit float, 0.52999997). The test fixtures hold 0.53 (Stratos) and 0.5 (Skoda Fabia RS Rally2 on its 0.5 default; the Alfa GTA, Alpine A110, Fulvia and Mini, which have no such setting, record 0.5 too). | `replay.js`: `checkSetup`'s `bias`, the record at the stage's start (`biasStart`) against the setup's value (`frontBias` from `given.js` `replayGiven`): more than half a step apart (`BIAS_FIT`, 0.0025) is another setup. A run saved before the file kept the column, or a car without the setting: no bias check. With only the bias off the page says the first sentence of its warning and greys nothing, as the bias does not change the replay. `tools.js` `checkOf`: run_overview's `check.brakeBiasInStage`, each value in the stage with its stage time. | (in the tests) |
| `localAngularVel` is the body's turning speed in rad/s about its own axes: [0] minus the pitch's change (positive while the nose drops), [1] minus the heading's change (positive turning left), [2] minus the roll's change (positive while the left side rises). | Task 6 (2026-12-16): 26 recorded stretches of 19 cars on tarmac and gravel, above 30 km/h: [1] against the heading's change r −0.97 to −1.00, slope −0.94 to −1.01; [0] against the pitch's change r −0.90 to −0.996; [2] against the roll's change r −0.96 to −0.994. Front, rear and four-wheel drive alike. | `js/analysis/groups/motion.js`: the yaw, pitch and roll rates (the last two turned to the pitch's and the roll's sign). | (none) |
| `accG` in g: sideways positive when the path bends left, along positive speeding up, vertical without gravity (0 standing, −1 in free fall). Record by record it is the change of `velocity` into the record before (from the one two before), over its time, in the car's axes (from `heading`, `pitch` and `roll`): one record late, and not smoothed. | The same stretches (two hold a crash of up to 460 g and are left out): along against the speed's change slope 0.99 to 1.01 on 20 and 0.81 to 1.04 on four more; sideways positive with the line's bend to the left on every one, and the tyres' summed forces give the same newtons per g sideways as along within 4 to 8 %. Sideways it is the path's own acceleration, with no gravity in it: against the forward speed times the yaw rate plus the change of the sideways speed (`localVelocity`, `localAngularVel`) slope 0.995 to 1.002, r 0.999 or more, on 26 runs (2026-12-16, means over 0.1 s above 30 km/h, all four tyres loaded). So the tyres' summed sideways force falls short of the car's mass times it by gravity's pull across the road: with the mass times g times the road's slope across (`road.slopeAcross`, as a sine) taken off, the slope is 0.95 to 1.01 on all 26 runs (0.84 to 0.97 without), r 0.99 or more; added instead of taken off, 0.71 to 0.93. Turning the front tyres' forces by their steering angle changes it by under 0.01; vertical against the change of `velocity`'s y slope 1.00 to 1.09, and 0 standing on every one. 2026-12-17, 35 runs (26 of 20 cars, nine Stratos runs), records 3 ms after the one before, leaving out those over 5 g in `accG` or over 6 g in the change of `velocity` (a crash, and a car the game puts elsewhere, which changes `velocity` without a value in `accG`): r 1.0000 in all three directions on every run, slope 1.0003 to 1.0007; against the change into the record itself r 0.23 to 1.00, under 0.999 on 16, 35 and 29 runs (sideways, vertical, lengthways). `js/setups/hits.js` takes the change of `velocity` itself, which also holds the change across a hole. | `js/analysis/groups/motion.js`. | (none) |
| `slipAngle` is positive when the tyre moves to the right of where it points; `fy` has its sign; `mz` has the sign opposite to `fy`'s, in N·m. | The same stretches: `slipAngle` against minus the angle from the tyre's direction (`tyreContactHeading`, reversed) to its contact point's movement r −0.99 to −0.999, slope −0.99 to −1.03 on 24 (on the Fulvia's and the Delta S4 Evo2's, r −0.997 and −0.998 within 20°). `fy` against `slipAngle` r 0.47 to 0.92. `mz / fy`: median −0.019 to −0.044 m on every one, a few centimetres as a tyre's trail. In the air (`wheelLoad` 0 or less: 56,790 wheel-records of the 26 runs) `fx`, `fy`, `mz`, `slipRatio` and `slipAngle` are all exactly 0, so the analysis gives the slips no value there (by `telemetry.js` `wheelHasLoad`, as the slip the page shows). `slipAngle` stays within 87° on every run: it never goes round. | `js/analysis/groups/tyres.js`. | (none) |
| `fx` is positive pushing the car forwards. | The same stretches, full throttle above 30 km/h: positive on the driven wheels only (the rear on the rear-driven cars, the front on the Peugeot 306 Maxi, 208 Rally4, Mini and Fulvia, all four on the four-wheel-driven ones), about −50 N on the others; braking: negative on all four. The driven wheels are the axles with a differential setting in the car's setups data (Task 9: under full throttle the median `fx` of exactly those wheels is above 0 and of the others under 0 on all 26 stretches; to check it again after a game update: `node tools/check_analysis.mjs <run files> --only C24` on fresh recordings, every run passes). | `js/analysis/groups/tyres.js`; `js/analysis/groups/drivetrain.js` (`drivenWheels`). | (none) |
| `clutch` is 1 engaged and 0 open. | The same stretches: 1 in most records while driving, and 0 at the lowest point of every gear change (the lowest value within 50 records of a change: median 0 on every one). | `js/analysis/groups/driver.js`. | (none) |
| `gas` and `clutch` run from 0 to 1; full throttle is 0.99 or more, the clutch closed 0.999 or more. | 2026-12-16, the 26 runs: both reach exactly 1 on every run. Of the records at 0.99 or more of `gas`, 87 % are exactly 1, 12 % lie from 0.999 to 1 and under 1 % from 0.99 to 0.999 (a floored pedal does not always send 1); of the `clutch` records 83 % are exactly 1 and 515 of 880,260 lie from 0.99 to 0.999. | `js/analysis/shifts.js` (`FULL_THROTTLE`, `CLUTCH_CLOSED`). | (none) |
| **The rev limit is the car data's red line** (`engine.redline`, the game's `currentMaxRpm`). In drive the recorded revs stop there; they pass it only after a downshift, while the clutch closes. At the limiter they bounce: between two touches of the red line they fall to 0.90 to 0.98 of it, so the revs at one record do not tell whether the car was at the limiter. A peak at 99 % of the red line or more is followed by a fall of 0.75 % or less, or of 1 % or more, never in between: a fall of more than 1 % before the lift is the limiter cutting the push; revs that climb to the red line without falling leave the push clean. | 2026-12-16, the 26 runs: in drive (full throttle, the clutch closed, no gear change within 1 s) the highest revs per run are 0.866 to 1.0093 of the red line, at most 0.93 % over it (Xsara 1.0093, Polo 1.0088, Delta S4 1.0065). With the clutch closing after a downshift they reach up to 1.33 of it (Impreza), 1.26 (Xsara), 1.08 (Audi): 12 of 146 downshifts pass it by more than 1 % in the 0.5 s after the clutch closes, none in drive. Between two touches of the red line within 0.3 s at full throttle in one gear the revs fall to 0.9036 to 0.98 of it (median 0.9636, 5th percentile 0.9155). Of the 489 peaks in drive at 0.99 of the red line or more, 153 fall by 0.75 % or less within 0.3 s and 336 by 1 % or more; none by 0.75 to 1 %. Looking back 0.5 or 0.8 s from the lift instead of 0.3 s finds a cut before 4 more upshifts, none of them judged. To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C30,C31` on fresh recordings; C31 fails when the revs in drive pass 1.01 of the red line. | `js/analysis/shifts.js` (`limit_rpm`, `OVER_LIMIT` 1.01, the cut: `AT_LIMIT` 0.99 within `AT_LIMIT_S` 0.3 s before the lift, then a fall of more than `LIMITER_FALL` 1 %); `js/analysis/events.js` (the `limiter` kind's note). | (none) |
| **A turbo car's push comes back late.** The game sends no boost. After the throttle goes fully down, a car whose induction is not `Natural` (`engine.layout.induction`) gives about 80 % of the push its torque curve says in the first 0.3 s, 96 % from 0.3 to 0.6 s and all of it after 0.6 s; after an upshift it is at about 97 % for 0.25 to 0.45 s. A naturally aspirated car gives 99 % from the start. | 2026-12-16, the 26 runs: the driven wheels' summed `fx` times the free radius over the measured ratio (revs over the driven wheels' speed), against the curve at the recorded revs, at full throttle with the clutch closed and the driven wheels' slip under 10 %, by the time since the throttle went fully down. The push after an upshift measured 0.65 to 1.0 s after the drive is back agrees with the curve's prediction within -5.6 to +6.1 % (10th to 90th percentile) on turbo cars; at 0.25 to 0.55 s it is 3 % under (median). | `js/analysis/shifts.js`: a turbo car's push after an upshift is taken 0.65 to 1.0 s after the drive is back (`AFTER_TURBO_S`), and the throttle must be fully down from 0.65 s before the time measured before the lift; too high a gear is not told for turbo cars. | (none) |
| **The push at the wheels against the torque curve leaves out the engine's inertia.** The recorded push just after an upshift, over just before, is above the curve's push at the same revs and gears by a median 9 % after a 1>2 shift, 4 % after 2>3, 3 % after 3>4 and 0 % from 4th gear up. | 2026-12-16, the 35 upshifts with the push measured on both sides of the naturally aspirated cars on tarmac (4 from 1st gear, 11 from 2nd, 12 from 3rd, 8 from 4th and up), push from `fx` against the curve (`engine.curve`) and the setup's gears. | `js/analysis/shifts.js`: the shift at the limiter is told from 2nd gear up only. | (none) |
| **A downshift's clutch closes quickly, and the revs that meet the new gear are those as it begins to close.** In a downshift `clutch` goes from 0.02 to 0.999 in a few hundredths of a second, with almost no time held half closed; the engine is pulled from the first records above 0.02. The new gear can register a few hundredths of a second after the clutch has begun to close, so its start is looked for back through the neutral before it. Who works the clutch, the player or the game, is not recorded. | 2026-12-17, seven Stratos runs (71 downshifts with a start): a median 0.066 s from 0.02 to 0.999 (10th to 90th percentile 0.033 to 0.144 s); the 26 recorded runs (145): 0.045 s (0.033 to 0.075 s). In 3 downshifts of the seven runs and 15 of the 26 the new gear registered with the clutch already at 0.02 to 1.00; in one of them the clutch is not seen open at all. On the 29 downshifts of the seven runs that made the driven wheels slip, the slip starts a median 0.069 s after the clutch begins to close (90th percentile 0.093 s), and the driven wheels' force along over their load falls 0.3 below its value there 0.01 to 0.09 s after it (median 0.04 s), never later than 0.01 s after the clutch is closed; in 23 of the 32 counted before the brake rule the brake pedal was not pressed at all. The revs at the last record under 0.02 differ from those at the first at 0.15 or more by a median 44 rpm (seven runs) and 156 rpm (26 runs). The undriven wheels' change counts only the way the shift pulls: a front wheel coming back from a brake lock as the clutch closes had counted as the driven wheels' slip. A brake pedal rising by 10 points or more from the clutch's start to the worst slip leaves the effect not known (on the 26 runs and r1 to r9: 3 "slipped" with a rise of 29 to 43 points, 5 "unclear"). The check of the downshift's slip (`tools/check_analysis.mjs` C32), on the 26 runs and nine of 2026-12-16/17: at moments without a gear change, braking or lifting, the same test gives "slipped" at 0.6 % of the moments judged on rear-driven cars (167 of 26240), 0.6 % on front-driven (5 of 839) and 0.1 % on four-wheel-driven (2 of 1655); the Fiat 131 run, 6.1 % before (a long front lock under braking), 2 of 186. The driven wheels' force along over their load falls from the clutch's start by a median 0.78 after "slipped" (37) and 0.22 after "no slip" (47), on every run more after "slipped" (from the median before the gear change instead, braking that begins before the clutch closes counts in "no slip": one run failed so). "No slip" says only that the slip changed by under 5 points: the engine can still pull hard on the tyres (one such downshift on dry tarmac: force over load -0.06 to -0.97 at 4.9 points). | `js/analysis/shifts.js`: `CLUTCH_START`, `clutchSlip`, `slipEffect`. | (none) |
| **The throttle revs a free engine, late; without it the engine only falls.** With the clutch open, the throttle at 90 % or more held for 60 ms raises the revs by about 13,000 rpm/s, 30 to 60 ms after the pedal; under 60 % they fall, about 2,600 rpm/s. No rise of the revs shows without the pedal. | 2026-12-16, seven Stratos runs and the 26 recorded runs, the downshifts with the clutch open. The time from the throttle at 60 % to the clutch beginning to close: a median 0.036 s on the seven runs (10th percentile −0.021 s, so sometimes after) and 0.108 s on the 26. | `js/analysis/shifts.js`: `BLIP`, `throttlePeak_pct`, `throttleLead_s`. | (none) |
| `brakeTemp` is each brake disc's temperature in kelvin, in the field's wheel order. | Task 9 (2026-12-16), the 26 stretches: at the first record every disc is at the recorded `airTemp` (within 0.1 K) on 25, and above it on one (309 to 325 K against 296 K); every stretch's discs warm while braking (brake 0.3 or more: 11 to 41 K a second on the mean of the four) and cool otherwise (brake under 0.05: −0.8 to −4.0 K a second). To check it again after a game update: `node tools/check_analysis.mjs <run files> --only C23` on fresh recordings; every run passes. | `js/analysis/groups/brakes.js` (`brakes.discTemperature`, in °C). | (none) |
| `tyreTemp` repeats `tyreCoreTemperature`. | The same stretches: equal in every record of 23; in three, 2 to 4 records differ by at most 0.0004 K. | `js/analysis/groups/tyres.js` reads `tyreCoreTemperature` alone. | (none) |
| `localVelocity`'s second value is the speed along the car's own up axis, not the vertical speed. Its first and third are the speed to the car's left and forwards. | The same stretches: the second against `velocity`'s y r −0.08 to −0.23 (four of them: Stratos, Peugeot 306 Maxi, Audi Quattro, Mini); on those four the first against the line's speed to the left r 0.994 to 0.998, the third against its forward speed r 1.00. 2026-12-17, 35 runs (26 of 20 cars, nine Stratos runs), every record: the second against `velocity` along the car's up axis (from `heading`, `pitch` and `roll`, as `js/setups/hits.js` `carAxes` builds the axes) r 1.0000 and slope 1.0000 on every run. | Nothing reads it yet. | (none) |
| `steerAngle` never passed ±1 in a recording; it reached exactly −1 on two (Peugeot 208 Rally4, Lancia Delta S4 Evo2). Whether ±1 is the full lock is not known. | The same stretches. | `js/analysis/groups/driver.js` gives it in percent of the game's own scale. | (none) |

### The marks, the bump light and the body hits

The replay's timeline marks, the colours of the wheels' tracks and the small lights beside the
suspension bars all come from the rows below. `fit.mjs` checks none of them: look at them on the
page with the recording of the Drive check.

| Assumption (ACR 0.7) | Measured | Code that leans on it | How to check |
|---|---|---|---|
| **A wheel in the air** has `wheelLoad` 0 or less. | The fixture `replay-air.bin` is a real jump of the Stratos: the loads go to 0 and come back. | `marks` in `js/setups/telemetry.js` (kind `air`, when it lasts 0.03 s or longer, `AIR_S`); `buildReplay` in `js/setups/replay.js` (a wheel without load has no squash and does not count for the body's height). | Drive over a crest with the Air box ticked: blue marks where the wheels leave the ground, none on a flat road. Blue marks everywhere, or none on a jump, means the load's zero changed. |
| **A wheel on its bump stop**: the wheel's travel is at or past the travel where the stop first touches (`stopTravels(rod).bump`, with the setup's steering rod, its toe, as the travel bar). The travel is not recorded: it comes from `suspensionTravel` through the car's geometry and the setup selected. On a live axle the stop is read where it sits on the axle, between the two wheels' travels. | The fixture `replay-bump.bin` (Stratos, a landing). The Alfa's and the two Fulvia's recorded runs (checked 2026-12-16) hold real contacts on the live rear axle: 564, 17,567 and 16,288 wheel-records on the stop (the stages' records); before them only standstills were recorded. | `marks` (kind `bump`); `bumpStopTravel` in `replay.js`; `stopOn` in `js/setups/derived.js` (the panel's dim red light, and its bright cyan one for the droop stop: next rows). | Rebuild: the "Touch" columns of the stops table in "The cars, one by one". Drive: red marks at landings with the Stops box ticked. |
| **A bump stop fully pressed in**: the travel is at or past `stopTravels(rod).bumpFull`, 70 % of the rubber's length. | See "The bump stop's 70 % point" below. | `marks` (kind `end`, the pink "Bottoming out" marks, which the timeline snaps to); `bumpFullOn` in `derived.js` (the panel's bump light turns alert red, class `onfull`, colour `--stopfull`). | The same section. The pink mark and the alert-red light use the same number. On an independent suspension they also use the same travel, the wheel's own, so there they must agree at every moment. On a live axle they need not: the mark reads the axle's travel where the stop sits (`bumpStopTravel`), the light the wheel's own travel (the travel bar). The same holds at the first touch for the red marks and the dim light. On the 2026-12-16 recordings the two disagree there on 97 wheel-records of the Alfa's run and on 2,716 and 2,092 of the two Fulvia runs (the stage's records, the same before and after the stops took the toe); no live-axle wheel came within 1.0 mm of the 70 % point, so the pink marks and the alert-red light never disagreed there. |
| **A slack spring, and a wheel on its droop stop.** The spring is slack where the model's spring force is exactly 0 (`springForce` in `derived.js` gives 0 when the spring is not compressed; it never pulls). The wheel is on its droop stop where the travel is at or past `stopTravels().droop`. Neither is recorded: both come from `suspensionTravel` through the car's geometry and the setup selected, so a wrong setup selected moves both. | A Sweden run of the Stratos (2026-12-13): the droop stop reached in 164 samples, the spring slack before the stop in none (with that setup the wheel reaches the droop stop first). The pale state was never seen in a real run. | `updatePanel` in `js/setups/page.js`: the panel's droop light is pale cyan while the spring is slack (class `onslack`, colour `--slack`) and bright cyan on the droop stop (class `ondroop`, colour `--droopfull`; the stop wins when both hold); the details' Spring cell writes "slack" from the same test. | Drive over a crest with the setup driven selected: the bright cyan light where a wheel hangs, the word "slack" in the details whenever the light is pale. A light that is cyan on a flat road means the travel's zero or the springs' data changed (Rebuild: `git diff setups-data/` for the springs and the droop stops). |
| **A hit on the body.** A push on the car from outside that does not come through the tyres. On a run with the tyres' forces (`fx`, `fy`), recorded every 3 ms or so: the car's mass times its acceleration (the change of `velocity` between two records, in the car's axes from `heading`, `pitch` and `roll`) less the four tyres' forces (`wheelLoad` along the contact normal, `fx` along the wheel, `fy` across it); the mass comes from a fit over the run itself, so no number is typed in per car. A push over 0.5 of the car's weight that changes its speed by 0.05 m/s or more is a hit, with its size, and the side it came from when the push is steady. On any other run: the sum of the four `wheelLoad` against the vertical g (`accG`, its second value) and the springs' acceleration, fitted over the run; a push up of 0.25 of the weight or more (`HIT_SHARE`) is a hit, with no direction. | Two runs of the Stratos (2026-12-12): on a Sweden stage five marks, each a snowbank the driver remembers hitting; on a Greece stage one mark at a hit. 2026-12-17, 35 runs (26 of 20 cars, nine Stratos runs): the mass comes out the same on every run of a car in each direction (1064 to 1074 kg on the nine Stratos runs); 29 of the 30 hits inside a stage push the car towards the middle of the road. 2026-12-17, three test runs of the Stratos and the Fabia, with the touches as the driver told them: touches on the left read from 39 to 69 degrees, on the right from −34 to −69, with the nose from −9 to 18, with the tail from 157 to 179 and from −165 to −173, all on the side the driver named; a crest and earlier landings push the body by 0.28 to 0.43 of the weight, under the 0.5 a hit needs. The push holds the friction too: a wall straight at the car's left reads as a push from the left front. | `js/setups/hits.js` (`bodyHits`, `forcePush`, `hitsFromForces`: `FULL_STEP_S` 4.5 ms, `JOIN_SHARE` 0.1, `JOIN_GAP_S` 0.03, `PEAK_SHARE` 0.5, `LEAST_CHANGE` 0.05 m/s, `STEADY` 0.9); `bodyPush`, `hitMarks` in `telemetry.js` for the other runs (`PUSH_SPAN` 3, `PUSH_MEAN` 2, `PUSH_MIN_KMH` 5, `PUSH_MIN_RECORDS` 100, `PUSH_FIT_ROUNDS` 5, `PUSH_FIT_MISS` 6, `HIT_JOIN_S` 0.1, `HIT_PAD_S` 0.02); kind `hit`, the yellow marks and the replay's hit arrow; `js/analysis/events.js`, kind `hit`. | Drive: touch a wall once on purpose with the left side, once with the nose: one yellow mark at each, the arrow from the left and from the front. A clean run of a few minutes has none. Marks all over a clean run, arrows on the wrong side, or none at a hard hit, mean the meaning of `velocity`, `fx`, `fy`, `wheelLoad` or the angles changed; the tests would not see it (they work on made-up runs). |

### What the dashboard shows

These fields are shown as the game sends them. No script prints them; compare with what was
driven.

| Assumption (ACR 0.7) | Code that leans on it | How to check |
|---|---|---|
| `gear`: 0 is reverse, 1 is neutral, 2 is first gear. | `gearText` in `telemetry.js`. | Drive: stand in neutral, pull away in first, reverse once; the replay shows `N`, `1`, `R` at those moments. |
| `rpms` is the engine speed in revolutions a minute. | The dashboard's number. | Drive: at the limiter the number equals the car's rev limit on its gearing page. |
| `speedKmh` is the car's speed in km/h. | The dashboard; every speed threshold of the replay (standstill under 0.5 km/h, moving above 5 km/h, the cut of runs). | Drive: the number agrees with the game's own speedometer. `fit.mjs` uses it for its thresholds only. |
| `gas` and `brake` run from 0 to 1. | The pedal bars; the brake lights (on from 0.02, `BRAKE_MIN` in `js/setups/view3d.js`). | Drive: full pedal fills the bar; the lights come on with the brake. |
| `accG` holds three values in g: the first sideways (positive when the path bends to the left), the second vertical, the third lengthways (positive when accelerating). | `gAt`, `ggPoints` in `telemetry.js` (the G numbers and the map's colours); `bodyPush` (the vertical one). | Drive: a left turn shows `L`, braking shows a negative lengthways value. |
| Read into the run file and used by nothing on the page: `clutch`, `localAngularVel`, `localVelocity`. `steerAngle` is read by `fit.mjs` and a test only. The analysis for AI programs (`js/analysis/`) reads `clutch`, `localAngularVel` and `steerAngle`: their meaning is in the table above. | `FIELDS` in `telemetry.js`, `js/setups/runfile.js`. | Nothing to check until something uses them. |

### How well the model fits (the baseline to compare an update with)

Tyre against ground, loaded wheels, above 5 km/h (`fit.mjs` line 4): half the samples under /
95% under / 99% under.

| Run (ACR 0.7) | Half | 95% | 99% |
|---|---|---|---|
| Stratos, Greece Loutraki, gravel default, gravel hard tyres | 1.1 mm | 3.9 mm | 6.4 mm |
| Stratos, Alsace Obersteigen, tarmac default, default tyres | 1.5 mm | 5.5 mm | 7.8 mm |
| Stratos, the hardest 2.4 s of a gravel run (landings) | 1.7 mm | 6.8 mm | 10.1 mm |
| Skoda Fabia RS Rally2, Greece Loutraki, gravel default, gravel hard tyres | 1.0 mm | 3.7 mm | 5.3 mm |
| Skoda Fabia RS Rally2, an Alsace stage, tarmac default, tarmac hard tyres | 0.8 mm | 2.6 mm | 3.5 mm |
| Fiat 131 Abarth, an Alsace stage, tarmac default, soft tarmac tyres | 1.5 mm | 4.8 mm | 7.4 mm |
| Mini Cooper S, an Alsace stage, tarmac default, soft tarmac tyres | 0.6 mm | 2.6 mm | 4.4 mm |
| Peugeot 306 Maxi, an Alsace stage, tarmac default, soft tarmac tyres (first start) | 1.0 mm | 3.1 mm | 5.0 mm |
| Peugeot 306 Maxi, the same (second start) | 0.9 mm | 3.0 mm | 4.7 mm |
| Peugeot 208 Rally4, an Alsace stage, tarmac default, soft tarmac tyres | 0.7 mm | 2.9 mm | 5.8 mm |
| Lancia 037, an Alsace stage, tarmac default, soft tarmac tyres | 0.7 mm | 3.0 mm | 5.3 mm |
| Fiat 124 Abarth, an Alsace stage, tarmac default, soft tarmac tyres | 0.8 mm | 3.9 mm | 7.3 mm |
| Lancia Delta S4, an Alsace stage, tarmac default, soft tarmac tyres | 1.1 mm | 4.0 mm | 6.5 mm |
| Audi Quattro, an Alsace stage, tarmac default, soft tarmac tyres | 0.6 mm | 2.9 mm | 4.9 mm |
| Lancia Delta Integrale, an Alsace stage, tarmac default, soft tarmac tyres | 1.1 mm | 3.7 mm | 5.9 mm |
| Subaru Impreza, an Alsace stage, tarmac default, soft tarmac tyres | 0.5 mm | 2.4 mm | 4.5 mm |
| Citroën Xsara WRC, an Alsace stage, tarmac default, soft tarmac tyres | 1.1 mm | 3.6 mm | 6.3 mm |
| Lancia Delta S4 Evo2, an Alsace stage, tarmac default, soft tarmac tyres | 1.0 mm | 3.5 mm | 5.2 mm |
| Hyundai i20 Rally2, an Alsace stage, tarmac default, soft tarmac tyres | 0.9 mm | 2.7 mm | 5.7 mm |
| Peugeot 206 WRC, an Alsace stage, tarmac default, soft tarmac tyres | 0.7 mm | 2.3 mm | 4.6 mm |
| VW Polo R5, an Alsace stage, tarmac default, soft tarmac tyres | 1.0 mm | 3.2 mm | 6.0 mm |
| Alfa Romeo GTA, an Alsace stage, tarmac default, soft tarmac tyres | 0.5 mm | 2.1 mm | 4.0 mm |
| Lancia Fulvia, an Alsace stage, tarmac default, soft tarmac tyres (second run) | 0.9 mm | 3.1 mm | 4.5 mm |
| Lancia Fulvia, the same (first run) | 0.9 mm | 3.6 mm | 6.0 mm |
| Alpine A110, an Alsace stage, tarmac default, soft tarmac tyres, with its measured contact track (without it: 2.0 / 6.6 / 12.0 mm) | 1.5 mm | 3.8 mm | 6.2 mm |

At standstill every wheel is within 0.7 mm. The wheel's travel itself is not an estimate: it comes
from the recorded spring compression through the car's geometry, exact to 0.1 mm for the setup that
was driven.

### Known, not explained

- About half of the remaining mismatch goes away if pitch and roll may differ from the recorded
  values by 0.15 to 0.3°. Why the recorded angles are that far from the plane through the wheels
  is not known (tried: the order of the two rotations, a time offset of one or two packets).
- Sideways, the contact point sits 7.5 mm (median) from where the model puts the wheel centre on
  the Stratos. It does not follow the wheel's lean. On other cars the recorded contact points of an
  axle are further apart or closer together than the data's track (median while driving, per
  side): Alpine A110 44 / 59 mm wider (front / rear), Fiat 131 Abarth 31 / 46 mm wider, Fiat 124
  Abarth 8 / 15 mm wider, Mini 5 / 12 mm narrower, Peugeot 208 Rally4 17 / 18 mm narrower, the Alfa
  Romeo GTA, the Lancia Fulvia and the Audi Quattro within 7 mm. It does enter the heights: a wheel
  centre placed that far in or out rises and falls by that much times the body's roll. The Alpine's
  replay puts its wheel centres at the recorded width (`contactTrack`, below). On the other cars
  the data's track stays; with the recorded width their tyre-against-ground fit would be better
  too (Fiat 131 Abarth 1.5 / 4.8 / 7.4 mm to 0.6 / 2.7 / 4.4; Mini 0.6 / 2.6 / 4.4 to 0.6 / 2.3 /
  3.7; Peugeot 208 Rally4 0.7 / 2.9 / 5.8 to 0.5 / 2.0 / 3.7). Nothing found in the game's data
  says where the wheels run.
- The game's data does not say which tyres or which setup are on the car. The page asks the user
  and checks the springs, the rings and the anti-roll bars at the settled end of a standstill (the
  bars count when the car stands leaning); it cannot see dampers, camber or toe.
- The Stratos, the Skoda Fabia RS Rally2, the Fiat 131 Abarth, the Mini Cooper S, the Peugeot 306
  Maxi, the Peugeot 208 Rally4, the Lancia 037, the Fiat 124 Abarth, the Lancia Delta S4, the Audi
  Quattro, the Lancia Delta Integrale, the Subaru Impreza, the Citroën Xsara WRC, the Lancia Delta
  S4 Evo2, the Hyundai i20 Rally2, the Peugeot 206 WRC, the VW Polo R5, the Alfa Romeo GTA, the
  Lancia Fulvia and the Alpine A110 were recorded and pass: all 20 cars. The last three pass with
  numbers measured on their recording (their items below). Before the replay is offered for a new
  car, one recording of that car on a known setup must pass `fit.mjs` (lines 2 to 5 at least).
- The two Delta S4s (1986 and Evo2): the game sends `Lancia Delta S4` as `carModel` for both
  (recorded 2026-12-08), so each of the two pages accepts a run of either car and cannot tell
  them apart. The page's reader finds the same data mass (870.1 kg) and the same `CgLocation`
  (43.0 % front) for both, and for the Lancia 037 as well. The running cars differ: both S4s put
  1,177.0 kg on their tyres, the 1986 car with 44.4 % of its sprung weight in front, the Evo2 with
  47.2 %. Why the Evo2's split differs from the 1986 car's with the same data is not known; each
  page uses its own measured numbers.
- A car needs time to settle after the stage starts: some are at rest within a second, the cars with
  struts front and rear and both Delta S4s within about 4 seconds, the two Peugeots with a
  single-joint rear in about 5, the Alpine A110 in about 10, the Lancia Fulvia to within 0.5 mm in
  about 12 (within 0.1 mm in about 20), while the tyres let go of the sideways and lengthways forces they held at the start (the game's
  per-tyre forces, physics page bytes 608 and 624, fall to about 0 by then). So the setup check
  reads the last 2 seconds of the standstill, and the Alpine and the Fulvia carry `settleSeconds`
  (10 and 12): a standstill shorter than that gets no verdict. Both are read on each axle's mean
  spring compression, averaged over a second: the Fulvia's 12 is when it stays within 0.5 mm of
  its settled rest; the Alpine's 10 is the stricter reading, within 0.1 mm (within 0.5 mm it is
  from about 6). The two Peugeots' rear springs read
  (306: 39.4 / 45.6 mm in the first second, 42.6 / 48.2 mm from the fifth on; 208: 56.3 / 60.5 mm,
  then 60.4 / 63.7 mm). On the 306's second start the car moved a few centimetres 8 seconds in: its
  rear springs read 61 / 67 mm in the second after that and were back at 43 / 48 mm a second later.
  The mean over that whole standstill was why the check read 2.5 mm there against 0.3 mm on the
  first start; at the settled end it reads 0.1 mm and 0.2 mm. On the Delta S4, the Audi Quattro,
  the Delta Integrale, the Impreza and the Xsara WRC the largest move after the first second is
  0.5 mm.
- Holding the standing car with the brake pedal or with the handbrake makes no difference to the
  check (306 Maxi, same place: 44.4 / 41.4 / 42.6 / 48.2 mm with the brake channel at 1.00,
  44.2 / 41.6 / 42.9 / 48.0 mm on the handbrake with the brake at 0).
- Alfa Romeo GTA (solved by a rule from the data): its rear is a live axle, a body flagged `IsAxle`
  in the data (50 kg), counted nowhere on the page before. Half of it now rides on each rear tyre,
  with the hub (`unsprungKg` in `derived.js`); its springs hold the rest. The two springs sit on the
  axle inboard of the wheels (18 % of the way to the other wheel), so the replay takes each wheel's
  travel from both springs, and the setup check holds the two springs' mean against the axle's mean
  load. With its measured weight (246.4 kg, 50.0 % front) the model rests 0.9 mm (front) and 0.4 mm
  (rear) from the recorded springs; `fit.mjs` says fits, 0.9 mm. Its front springs hold about 63 N
  a side less than the weight on them (about half its front arms' weight); under 1 mm, so not
  counted.
- Lancia Fulvia (measured, not explained): its rear is a live axle too (30 kg, counted the same way).
  On its second run (2026-12-08) it stood 35 seconds; its axles came to within 0.5 mm of rest after about 12
  seconds and within 0.1 mm after about 20: its rear
  springs read 47.0 / 56.6 mm in the first second, 78.0 / 80.5 mm in the eighth and 79.8 / 80.8 mm
  from the twentieth on. Settled, it carries 220.5 kg over its data mass and fuel, 64.7 % of the
  weight on the springs in front (its data says 65.4 %). Its springs still hold 47 N a side less
  (front) and 90 N more (rear) than the weight on them; that is a measured number, `springExtraN`,
  in its `running` numbers: the force at the wheel the page's model needs for the recorded mean
  compression, less that weight, over the last 2 seconds before the car moves. The page takes it
  as the same force at every travel, so with the car lifted in press and lift a wheel hangs with
  that much less pull where it is positive and that much more where it is negative: the Alpine's
  rear wheels (367 N against their own weight of 382 N) hang as if they weighed almost nothing.
  With it the model rests within 0.1 mm of the recording; `fit.mjs` says fits, 0.2 mm. Not
  explained: what in the game
  makes that force; and why its rear wheels' loads differ by 130 N while its two springs differ by
  about 20 N (the check uses the axle's mean for that reason). Its first run stood 13.2 seconds:
  with `settleSeconds` 12 the check reads its last 2 seconds and fits by 0.5 mm, a second recording
  that agrees with the numbers measured on the other one.
- Alpine A110 (measured, not explained): settled (after about 10 s), its rear springs (swing axles)
  hold 367 N a side more than the weight on them (5.8 mm more compression than that weight
  explains), measured as on the Fulvia (`springExtraN`); its front fits within 0.2 mm and has none.
  367 N is close to its rear hub's weight (38.9 kg, 382 N), as if the springs carried the hub too;
  not checked. The rear suspensions of the Peugeot 306 Maxi, the Peugeot 208 Rally4 and the Mini
  have a single joint in the data like the Alpine's, and those three fit without such a number. Its
  recorded contact points run 88 mm (front) and 118 mm (rear) wider than its data's track (1.276 and
  1.255 m): the replay puts its wheel centres at the recorded width, 1.364 and 1.373 m
  (`contactTrack`, the median over the run's records with load on both wheels; 1.368 and 1.373
  standing); the rest of the page keeps the data's track. Without it the tyre-against-ground fit is
  2.0 / 6.6 / 12.0 mm; with it 1.5 / 3.8 / 6.2. Not explained: why the springs hold more, and why
  the wheels run wider than the data says. Its measured weight is 243.4 kg, 40.7 % front (its data
  says 37.5 %); at that weight its front rides at 0.999 Hz on its gravel and snow defaults.

## What comes from the game's files and code

The Setups tab's model (the wireframe, ride heights, press and lift, and through them the replay)
was read from the game's files and from `acr.exe`. [`game-files/FINDINGS.md`](game-files/FINDINGS.md)
says how each thing was found, with the formulas and the addresses. This section lists every one
of those findings as an assumption: what the site's code takes for true, where that code is, and
how to check it on a new game version. Nothing in FINDINGS.md is left out here; where a finding
is used by no code, the row says so.

There are three kinds of check. The last column of each table names the one that covers the row.

- **Rebuild**: build the data again from the new install and compare (15 minutes, no reverse
  engineering). The steps are below. It catches a changed file layout and every changed value.
- **Drive**: the session of "The check after a game update" above, with `fit.mjs`. It catches a
  change in what the game *does* with the values, for the things a recording can show.
- **Code**: read the function in `acr.exe` again (`game-files/xref.py`). Hours of work. Needed
  only for the rows marked "Code", and only when Rebuild or Drive disagree with 0.7, or when the
  patch notes name the physics, the suspension or the tyres.

Rows marked **never checked in the running game** were read from the code or the data and
nothing more. They are the weakest: check them first if a number on the page looks wrong.

### Rebuild: the steps

The scripts in `game-files/` carry the paths of the PC they were written on in their first lines
(the game's folder; the readers they import are in this repository's `tools/`). Set them first.

**The order.** Some steps read what an earlier one wrote. Keep this order:

1. The property tables and the schemas (steps 1 and 2 below).
2. The game version file (`tools/GAME_VERSION`) and the car templates (`tools/car-templates/`), both
   from the new install: the three commands under the README's "Updating after a game patch"
   ("The Gearing pages and the power and torque curves" says what the templates hold). Read their diff.
3. `python tools/setup-studio/export_car_data.py --all`: the gearing data. The Setups build reads the
   Peugeot 206's primary gear from `data/<slug>.json`, and `setups-data/replay-cars.json` takes
   the cars' names from `data/index.json`.
4. The Setups data (step 3 below).
5. `python tools/setup-studio/export_car_data.py --engine-layout`, then `--pages`: the gearing page's
   engine line is a copy of the Setups data's `engine`, so after `--all` it is one step behind.
6. The game's texts (step 4), the tests (step 5), the gearing pages' own checks (step 6).

1. `python research/game-files/reflect.py` (in an empty folder; 2 seconds). It reads the property
   tables out of `acr.exe` and writes `reflect.json`. On 0.7 it prints `arrays 24571` and
   `owned structs 19212`. Numbers far from these mean the scanner itself no longer fits the exe.
   Then copy the new `reflect.json` to `research/game-files/reflect.json` (the file is not in
   git): `udecode.py` reads it from there, and `tools/build_setups_data.py` decodes through
   `udecode.py`. With the old file left there, step 3 reads the new install with the old layouts.
2. `python research/game-files/gen_schemas.py reflect.json schemas.json`, then compare with
   `js/game/schemas.json`. On 0.7: `88 schemas`, and the file is identical byte for byte.
   - **It will fail first.** `gen_schemas.py`, `decode_car.py` and `tools/build_setups_data.py`
     name twelve property tables by their address in the 0.7 exe, and a new build moves them. Find
     each again in the new `reflect.json` by its first property names (each is unique in 0.7):

     | Table | 0.7 address | Properties | It starts with |
     |---|---|---|---|
     | Car data: wheels, brakes, gears | `0x149e4c150` | 47 | `DefaultCompound`, `SupportedWheels`, `WheelSets` |
     | Car data: physics | `0x1497b1340` | 24 | `ScreenName`, `MassKG`, `TorsionalRigidity` |
     | Custom suspension | `0x1497a9fb0` | 47 | `WheelCentre`, `HubInertiaBox`, `UseHubInertiaCylinder` |
     | Brake disc asset | `0x1497b4750` | 2 | `BrakeDiscName`, `DiscData` |
     | Bump stop | `0x1497be2c8` | 7 | `Length`, `BaseArea`, `AreaReduction` |
     | Tyre compound asset | `0x1497bbb50` | 1 | `Data`, a struct `TyreCompoundData` |
     | Skeletal mesh component (the body's panels, `SKELETAL_COMPONENT`) | `0x1492962d0` | 76 | `AnimClass`, `AnimScriptInstance`, `OverridePostProcessAnimBP` |
     | Its parent: skinned mesh component | `0x149162390` | 49 | `SkeletalMesh`, `SkinnedAsset`, `LeaderPoseComponent` |
     | Its parent: mesh component | `0x149279aa0` | 7 | `OverrideMaterials`, `OverlayMaterial`, `OverlayMaterialMaxDrawDistance` |
     | Its parent: primitive component | `0x1491ae910` | 121 | `MinDrawDistance`, `LDMaxDrawDistance`, `CachedMaxDrawDistance` |
     | Its parent: scene component | `0x14915b7e0` | 31 | `PhysicsVolume`, `AttachParent`, `AttachSocketName` |
     | Its parent: actor component | `0x149254c00` | 18 | `PrimaryComponentTick`, `ComponentTags`, `AssetUserData` |

   - A difference in a schema: a property was added, removed or moved. The files hold no property
     names, so everything after it in that class would decode into wrong fields **without an
     error**. Ship the new `schemas.json` only together with rebuilt data.
3. `python tools/build_setups_data.py`, then `node tools/build_setups_game.mjs`, then
   `git diff --stat setups-data/` and read the diff. Changed values are the patch (springs, ranges,
   tyres). A missing key, a `null`, or a value of the wrong size (a mass of 1e-38, a track of
   40 m) is a layout that moved. `build_setups_data.py` stops with an assertion if a Blueprint or
   a body mesh is laid out differently.
4. `node tools/build_game_labels.mjs` (a few seconds; `--paks <the Paks folder>` for another
   install). It writes `lang/es.game.json`, the game's own Spanish for the labels the site shows
   from the game, and prints a report: the game's version and cultures, where the game's English
   now differs from the site's (not an error), and, as errors, a key the game no longer has, a
   label of the data with no entry in `tools/game-label-keys.json`, and a "same" mark the game no
   longer agrees with. Then `git diff lang/` and read it: a changed Spanish word is the game's
   own change and ships as it is. See "The game's own texts" below.
5. `npm test` and `npm run test:build` on the PC with the game: the tests that compare the
   shipped data with the install run there (they are skipped elsewhere).
6. The gearing pages have their own checks: "The Gearing pages and the power and torque curves"
   below, and the README's "Updating after a game patch".

Every `0x14…` address in FINDINGS.md and in the code's comments belongs to the 0.7 build. To find
a function again, search for a text it uses and ask which code points at it
(`python xref.py refs <address of the text>`): `[CustSusp] bumpstop up`, `[Car] anti roll`, the
JSON keys `adjusterRing`, `helperK`, `rodLength`, `bumpStop`. The source file names are in the exe
too (`ksPhysicsAC/CustomSuspension.cpp`).

### How the files are read

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| Assets are IoStore containers (`.utoc` / `.ucas`), compressed with Oodle. | `js/game/iostore.js`, `js/game/zen.js`, `vendor/ooz-wasm`; `game-files/extract.py`. | Rebuild step 3 fails at once if this changed. |
| Properties are unversioned: no names in the files. The layouts come from the property tables in `acr.exe`. Order: the class's own properties first, then its parent's. | `js/game/unversioned.js`, `js/game/schemas.json`. | Rebuild steps 1 and 2. |
| A property equal to its class default is not stored. Missing is not zero. | `js/game/gameData.js` fills the defaults in (see "Class defaults" below). | Code. |
| Where things are: the car in `Data/Vehicles/<folder>/DA_<Car>`, its suspension in the two assets it names (`Suspensions.CustomFront` / `CustomRear`), tyres in `Data/Vehicles/Common/Tires`, discs in `Data/Vehicles/Common/Discs`, setup ranges and defaults in `Data/CarSetups/DA_<Car>Presets`, the lists of parts in the `DT_*` tables. | `js/game/gameData.js` (`loadCar`), `tools/build_setups_data.py`. | Rebuild step 3. |
| Three cars use another car's suspension assets (Delta S4 Evo2: Delta S4; Peugeot 206 WRC: Xsara WRC; VW Polo R5: Subaru Impreza). Some asset names carry a suffix (`_Road`, `_Tarmac`, `_Abarth`). One asset per axle, none per surface. | Nothing by name: the reader follows the reference in the car's data. | Rebuild step 3. |
| `TyreModelData.CombinedData` is four floats (the scanner misnames its struct). | `gen_schemas.py` (`SYNTHETIC`). | Rebuild step 3: every tyre must decode to its last byte. |
| A static array (`T X[3]`) is one property per element in the schema, all with the same name. `TyreModelData.SurfaceEntries` is the only one in a schema the reader uses (three elements). The reader keeps the elements apart, in an array with a hole where the file stores none; before 2026-12-16 the last stored element overwrote the others. | `Decoder.struct` in `js/game/unversioned.js`. | Rebuild: every tarmac tyre has `surfaceEfficiency` entries 1 and 2, and they differ (0.75 and 0.8 on the Stratos). |

### The suspension's parts and geometry

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| Hardpoints are in metres, relative to the wheel centre at the design position: x inboard, y up, z forward. | `js/setups/kinematics.js`, `js/setups/view3d.js`. | Drive: `fit.mjs` lines 3 and 4 (a changed frame breaks the travel and the heights). |
| Joint types: 0 disabled, 1 distance (a rod), 2 hinge, 3 fixed, 4 slider, 5 ball. An empty first body is the car, an empty second body the hub. | `kinematics.js` (`Corner`). | Rebuild (the enum's names are in the exe: `ECustomSuspensionJointType`), then `test/setupsAllCars.test.js`: every car's geometry must still solve. |
| A body flagged `IsAxle` is one live axle for both wheels (Alfa GTA rear, Fulvia rear). Its joints marked `IsSymmetrical` exist on both sides, the others once. Half its mass rides on each wheel's tyre, with the hub; its springs hold the rest. | `kinematics.js`; `derived.js` (`unsprungKg`); `replay.js` (each wheel's travel from both springs, the check against the axle's mean). | Drive: `fit.mjs` lines 3 and 4 on the Alfa GTA and the Fulvia (2026-12-08). |
| Pitman steering data (Alfa, Fiat 124, Fulvia fronts) only moves the steering rod's inner end with the steering. | Nothing (the page draws the car straight; the replay takes the wheels' direction from the recording). | Drive: `fit.mjs` line 5 (the front wheels' steering) on the three cars, 2026-12-08. |
| The hubs sit at (± track / 2, `BaseY`, the axle's z) in the body's frame, whose origin is the centre of gravity. | `js/setups/derived.js` (ride height), `view3d.js`, `js/setups/replay.js` (the body's pose; on the Alpine A110 the measured `contactTrack` in place of the track). | Drive: `fit.mjs` line 4. The recorded contact points do not always agree with the track ("Known, not explained"). |
| Bump stop gaps, the rubber's data and how each stop is mounted (`OnDamper`, `OnSpring`, `Custom`; a droop stop with `BpDnRetainer` is a strap). Which cars have custom stops: Alfa GTA, Alpine A110, Fiat 124, Fulvia, Mini. | `derived.js` (the stops), `js/setups/dynamics.js`. | Rebuild for the data. How they work: next table. |

### What the game does with the setup values (read from `acr.exe`)

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| **Spring.** Compression x = (design length − length now) + rod length + adjuster ring. Force = (K + 0.5 × ProgressiveK × x) × x, never a pull. So the free length is the design length + rod length, and the ring is a spring seat. | `derived.js` (`springForce`, `springRate`, `Axle.forces`, `Axle.staticTravel`), `replay.js` (the travel table, `checkSetup`). | **Drive**: `fit.mjs` line 3 on two setups with different rings and springs (gravel and tarmac default): both must say "fits". On 0.7: 0.7 mm and 1.3 mm. This is the best-checked row of the file. |
| No car has a rod length, a helper range or a packer range (all 0 or unset): helper spring and packer are unused. Only the Mini has a `ProgressiveK` (15e6 on 550,000 N/m). | `derived.js` (`springForce`: `ProgressiveK`, and a packer of 500,000 N/m past `PackerRange` as the exe has it, which no car's data switches on; the helper spring is not modelled). | Rebuild: `node research/game-files/all_cars.mjs` lists every car's hub data. |
| **The adjuster ring moves neither the damper nor the stops.** The travel between the stops is the same for every ring; only where the car rests in it changes. | `derived.js` (stops against damper length), `replay.js` (the travel table ends at the stops). | Drive, weakly: `fit.mjs` line 3 says `held 0%` on a run with landings (no recorded compression lies past the stops). Otherwise Code. |
| **Bump stops.** Force for compression x: x′ = min(x, 0.7 L), s = min(L / (L − x′), 3.333), F = 2 (C1 + C2 s)(s − s⁻²) × BaseArea × (1 − AreaReduction / s) × 1e6, plus damping. Past 85% of L a rigid contact. A stop on the damper touches at gap + rod length (+ the rubber's length) from the design damper length. The page's model leaves the stop's own damping out and puts a spring of 2e7 N/m (`HARD_RATE`, the page's own number) in place of the rigid contact. | `derived.js` (`rubberForce`, `FULL_AT = 0.7`, `HARD_AT = 0.85`, `HARD_RATE`, `stopTravels`), `dynamics.js`, `replay.js` (the table's ends). The 70 % point has uses of its own: "The bump stop's 70 % point" below. | Code for the formula. In the running game: only what "The bump stop's 70 % point" says. |
| **Damper.** Slow rate below the knee speed, fast rate above it, for bump and for rebound. Its length is the spring's line when it shares it. The knee speeds are the car's own (`FastThresholdBump`, `FastThresholdRebound` of its hub data; 0.2 m/s where the data has none). Three cars have the knee as a setting (`BumpTransition`, `ReboundTransition`, in m/s: the Fiat 131 Abarth, the Lancia Delta Integrale, the Subaru Impreza): their default setups hold the car data's knee (0.15 m/s on the Fiat and the Delta, 0.1 m/s on the Subaru), and the setup asset gives the setting's unit as m/s. Press and lift and the run analysis's `suspension.fastDamping` take the knee from the setting where the car has it, else from the car's data (one rule: `setupKnees` in `given.js`). | `dynamics.js` (`damperForce`, `AxleSim`); `given.js` (`setupKnees`, `setupFor`); `js/analysis/groups/suspension.js` (`fastDamping`). | Code. Never checked in the running game. The replay does not use it. |
| **Anti-roll bar.** F = K × (difference of the two hubs' heights in the body's frame), at the wheel, no lever ratio. | `dynamics.js` (press and lift), `replay.js` (`checkSetup`). | Code. Its static force was checked in the running game on the Skoda Fabia RS Rally2 standing with roll (2026-12-08: −0.9° on gravel, −0.4° on tarmac). On gravel its rear bar (16,750 N/m) carried 60 to 95 N from one side to the other, 3 to 5 mm of spring. With the bar's force counted, the worst spring difference per standstill went from 3.5 / 5.5 / 5.0 mm to 0.8 / 1.6 / 1.6 mm on gravel and from 1.4 mm to 0.3 mm on tarmac. The replay's setup check uses it. How it works in motion was not checked. |
| **Toe** is a length change of the steering rod: design length + Toe × s, s = −sign(z of the rod's outer end). A positive Toe is toe-in on both axles. Stratos: +0.001 m is 0.49° of toe-in per front wheel, 0.23° per rear wheel. | `derived.js` (`Axle.measure`), `kinematics.js`, `replay.js` (the steering is the wheel's recorded direction less this toe). | Checked once in the running game (2026-11-30: Toe −0.001 on the screen gave toe-out). Again: record a standstill with front Toe at +0.001 and one at −0.001; the two front wheels' `tyreContactHeading` must turn towards each other for the positive value, by about 1° between the two recordings. Not scripted. |
| **Static camber** is the camber at the design position, a rotation of the hub about the car's forward axis; the geometry's camber change adds to it. | `derived.js` (camber at ride height), `view3d.js`. | Code. The game's `camberRAD` is empty in 0.7; if an update fills it, compare. Never checked in the running game. |
| The setup's values reach the physics unchanged (`wheelRate` → K, adjuster ring, camber, toe, dampers). | Everything that reads a setup. | Drive: `fit.mjs` lines 2 and 3 (springs, rings, pressures). |

### The bump stop's 70 % point

The exe's bump stop force (the row above) holds the compression it uses at 70 % of the rubber's
length: from there to the rigid contact at 85 % the rubber pushes back no harder. A wheel that has
pressed its stop in to 70 % has used the stop up; the page calls that bottoming out. The two
shares are typed into the page: `FULL_AT = 0.7` and `HARD_AT = 0.85` in `js/setups/derived.js`.

What leans on the 70 % point:

- `Axle.stopTravels()` in `derived.js`: `bumpFull`, the wheel travel at which the bump stop is
  pressed in by 70 % (beside `bump`, the first touch, `bumpEnd`, the 85 % point, and `droop` and
  `droopEnd` for the droop stop). It comes from the geometry and the setup's steering rod (its
  toe, `stopTravels(rod)`), so a setup's toe moves the stops by up to 5 mm of wheel travel (the
  Delta S4's rear at the end of its toe range); with toe 0 it is the stops table's row. The stops table in "The cars, one by one" lists all of them for each car.
- The replay's pink marks ("Bottoming out") on the timeline and on the wheels' tracks, and the
  timeline's snapping to them (`marks`, kind `end`, in `js/setups/telemetry.js`).
- The main panel's bump light beside each suspension bar: dim red from the first touch, alert red
  from 70 % (`bumpFullOn` in `derived.js`, class `onfull`, colour `--stopfull` in `app.css`).
- `rubberForce` in `derived.js`, so press and lift and the stiffness bars.

What was checked in the running game (0.7, Stratos, 2026-12-12; 70 % is 60.0 mm of wheel travel
in front and 102.6 mm at the rear):

- An Alsace run on a soft tarmac setup, on which the driver felt the car bottom out: 9 pink
  marks, all on the front wheels. A second Alsace run read with the same setup: 16. A Greece
  run: 6. Five other runs: none, the nearest 0.1 mm short of the point.
- With the 85 % point as the rule (67.2 and 112.3 mm), the first run gave one mark of 6 ms, which
  missed what the driver felt: the wheels almost never reach 85 %.
- Not checked: that the game's force really stays the same between 70 % and 85 %. It is read from
  the code.

How to check after an update:

- **Rebuild**: `git diff setups-data/` for `BpUpDef`, `BpDnDef` (the gap and the rubber's
  `Length`, `BaseArea`, `AreaReduction`, `C1Coeff`, `C2Coeff`), `BpUpType`, `BpDnType` and the
  stops' attachment points. Any change moves that car's row of the stops table: work the row out
  again (`new Axle(car, 'front').stopTravels()`; `node research/game-files/car_numbers.mjs --print
  <slug>` prints the room before each stop).
- **Drive**: a soft setup on a rough stage. A pink mark must sit where the car was felt to bottom
  out, and on an independent suspension the panel's bump light must be alert red inside every pink
  mark and nowhere else (on a live axle the two read different travels: see the table above).
- **Code**, when the patch notes name the suspension: the function that uses the text
  `[CustSusp] bumpstop up` holds the 0.7, the 0.85 and the 3.333 (see "Rebuild: the steps" for how
  to find it again).

### The car's weight and where it rests

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| The running car weighs its data mass + its fuel (litres × 0.74 kg/l) + **230.7 kg** more (crew and the rest; measured on the Stratos). The springs hold that less the four hubs, split by `CgLocation`. Stratos: 822.1 + 34.0 + 230.7 − 164.8 = 922 kg on the springs, 41.2% front. The Skoda Fabia RS Rally2 (it stores no fuel) runs at its data mass + **322.8 kg**, with 55.6% of the sprung weight in front (measured; its data says 56.7%): the recorded wheel loads at six standstills on two surfaces (2026-12-08), less the hubs, over the cosine of the slope, give 3,348.7 N on each front spring and 2,677.3 N on each rear one. The Fiat 131 Abarth runs at its data mass + **268.4 kg** with 52.0% in front (its data says 53.7%), the Mini Cooper S at its data mass + **193.8 kg** with 60.3% in front (its data says 62.6%), each from one standstill on an Alsace tarmac stage (2026-12-08). The page's own simulation puts the body's centre of gravity where the measured loads balance, not at the data's `CgLocation`, on a car with a measured split. The other cars in the table "Cars measured in the running game" below were measured the same way. Only the Stratos has no measured numbers of its own: it is taken at 230.7 kg and its data's split. On the Alfa Romeo GTA and the Lancia Fulvia the front share is of the weight on the springs, the hubs and half the live rear axle taken off. Two cars' springs hold a measured force more or less than the weight on them (`springExtraN`: the Fulvia, the Alpine A110; see "Known, not explained"). | `derived.js` (`CREW_KG`, `sprungLoads`); the measured numbers are `car.running` in each car's `setups-data/<slug>.game.json`, from the `RUNNING` table of `tools/build_setups_game.mjs`. | **Drive**: `fit.mjs` line 2. The page's model puts 1,086.8 kg on the Stratos's four tyres; the recorded wheel loads add up to 1,074 kg (1.2% less, not explained). A larger gap after an update means the mass, the fuel or the crew changed. |
| On its default setup the Stratos rests at the design position (springs compressed by exactly the ring). On its Tarmac default the Skoda Fabia RS Rally2 rests within 0.5 mm of the design position (recorded compression 63.2 / 56.2 mm, rings 63 / 56 mm). The Fiat 131 Abarth and the Mini Cooper S do not rest at the design position on their Tarmac default (Fiat: 71.5 / 97.6 mm of spring compression with rings of 17 / 45 mm; Mini: 16.3 / 10.9 mm). The Peugeot 306 Maxi, the Peugeot 208 Rally4, the Lancia 037 and the Fiat 124 Abarth were recorded at rest on their Tarmac default (2026-12-08), spring compression against the rings: 306 42.9 / 45.4 mm, rings 42.5 / 44.5; 208 66.4 / 62.1, rings 66 / 62; 037 43.9 / 67.4, rings 43 / 67; 124 35.1 / 45.9, rings 35 / 45. These four rest within 1 mm of the design position on their Tarmac default, like the Stratos and the Skoda. The Lancia Delta S4, the Audi Quattro, the Lancia Delta Integrale, the Subaru Impreza and the Citroën Xsara WRC were recorded the same way (2026-12-08, Tarmac default), spring compression against the rings: S4 43.2 / 60.8 mm, rings 43 / 60; Audi 71.9 / 48.9, rings 71 / 49; Integrale 55.9 / 48.6, rings 55 / 48; Impreza 62.4 / 51.7, rings 62 / 51; Xsara 76.7 / 57.7, rings 76 / 57. All five rest within 1 mm of the design position on their Tarmac default. The Lancia Delta S4 Evo2, the Hyundai i20 Rally2, the Peugeot 206 WRC and the VW Polo R5 were recorded the same way (2026-12-08, Tarmac default): Evo2 46.0 / 57.7 mm, rings 45 / 57; i20 73.2 / 59.6, rings 72 / 58; 206 61.3 / 61.2, rings 61 / 61; Polo 64.2 / 50.1, rings 63 / 49. These four rest within 1.6 mm of the design position on their Tarmac default. The Alfa Romeo GTA, the Lancia Fulvia and the Alpine A110 were recorded the same way (2026-12-08, Tarmac default; the Fulvia settled, on its second run): Alfa 25.0 / 71.9 mm, rings 23.3 / 71.1; Fulvia 82.4 / 80.4, rings 61 / 52; Alpine 25.4 / 40.0, rings 19 / 25. So of the 20 measured cars, 16 rest within 1.7 mm of the design position on their Tarmac default (13 of them within 1 mm), not the Fiat 131, the Mini, the Fulvia and the Alpine. | The 230.7 kg above was worked out from this. | Drive: `fit.mjs` line 3 on the tarmac default. |
| Each car's hub data holds its Tarmac default's spring and ring, except the Alpine A110 and the Fiat 131 (their Gravel default's). | Nothing directly (the page reads each setup's own values). It explains why those two cars' pictures sit lower. | Rebuild: `all_cars.mjs`. |
| **The page's rest position against the recording, on the last three cars measured** (each on its Tarmac default, 2026-12-08; spring compression at rest, front / rear, the page's model against the recording): Alpine A110 25.6 / 40.0 mm against 25.4 / 40.0 mm; Alfa Romeo GTA 25.9 / 72.3 mm against 25.0 / 71.9 mm; Lancia Fulvia 82.4 / 80.4 mm against 82.4 / 80.4 mm. Before their measured numbers went in (230.7 kg, their data's split, no live axle counted) the model gave 23.0 / 35.3, 27.3 / 75.5 and 87.5 / 77.6 mm. The model now puts the Fulvia 30 / 29 mm of wheel travel below the design position on its Tarmac default, 6 mm clear of its front bump rubbers; the recording agrees that it sits far below it (its springs are compressed 21 / 28 mm more than their rings of 61 / 52 mm). The Mini was recorded: at rest on its Tarmac default its springs are compressed 16.3 mm in front and 10.9 mm at the rear (rings 12 and 10 mm), which the model puts at about 23 mm and about 5 mm of wheel travel past the design position, the front just touching its bump rubbers. | `derived.js`; the pages of those cars. | Drive that car on its default setup and run `fit.mjs` (lines 2 and 3). Recorded on all 20 cars (2026-12-08); all 20 offer the replay and fit. |
| The body is two masses joined by a flex spring; two more masses are added when set and are not in the total. | Nothing (the page's body is rigid). | Code. Could explain the 1.2% above. |
| The body's inertia is the car data's `Inertia`: three values in kg·m², taken as pitch, yaw and roll (Stratos 869, 855, 164). The Lancia 037 and both Delta S4s have the same three values, the same mass and the same weight split in the data. | `js/setups/dynamics.js` (`BodySim`: the first value for pitch, the third for roll, in press and lift; 900 and 250 when a car has none). | Rebuild for the values. Which value is which axis is the code's reading, **never checked in the running game**; it only sets how fast the body moves in press and lift. |

### Cars measured in the running game

The weight of each car over its data mass and its fuel, and the front axle's share of the sprung
weight, against the share its data gives.

| Car | Extra kg | Front share measured | Front share in the data | Measured from |
|---|---|---|---|---|
| Lancia Stratos | 230.7 | 41.2 % | 41.2 % | The car the model was built on; its data's split is used. |
| Skoda Fabia RS Rally2 | 322.8 | 55.6 % | 56.7 % | Six standstills on two surfaces. |
| Fiat 131 Abarth | 268.4 | 52.0 % | 53.7 % | One standstill on an Alsace tarmac stage, 2026-12-08, the untouched Tarmac default. |
| Mini Cooper S | 193.8 | 60.3 % | 62.6 % | The same. |
| Peugeot 306 Maxi | 290.0 | 62.8 % | 63.6 % | The same. |
| Peugeot 208 Rally4 | 254.7 | 54.3 % | 54.7 % | The same. |
| Lancia 037 | 263.8 | 44.5 % | 43.0 % | The same. |
| Fiat 124 Abarth | 203.0 | 57.1 % | 58.6 % | The same. |
| Lancia Delta S4 | 273.8 | 44.4 % | 43.0 % | The same. |
| Audi Quattro | 289.3 | 59.8 % | 60.7 % | The same. |
| Lancia Delta Integrale | 316.1 | 60.2 % | 62.3 % | The same. |
| Subaru Impreza | 295.1 | 58.7 % | 60.0 % | The same. |
| Citroën Xsara WRC | 288.6 | 56.0 % | 57.0 % | The same. |
| Lancia Delta S4 Evo2 | 273.8 | 47.2 % | 43.0 % | The same. |
| Hyundai i20 Rally2 | 316.9 | 55.1 % | 55.8 % | The same. |
| Peugeot 206 WRC | 286.8 | 57.5 % | 58.1 % | The same. |
| VW Polo R5 | 314.1 | 56.9 % | 57.7 % | The same. |
| Alfa Romeo GTA | 246.4 | 50.0 % | 50.2 % | The same. The share is of the weight on the springs, the hubs and half the live rear axle (50 kg) taken off. |
| Lancia Fulvia | 220.5 | 64.7 % | 65.4 % | Its second run: the last 2 seconds of a 35-second standstill, once settled. The share as on the Alfa (live rear axle, 30 kg). Also `springExtraN` and `settleSeconds`. |
| Alpine A110 | 243.4 | 40.7 % | 37.5 % | The last 2 seconds of a 28-second standstill, once settled. Also `springExtraN`, `settleSeconds` and `contactTrack`. |

### Class defaults (written into the site's code by hand)

A value equal to its class default is not in the files, so these numbers were read out of the
constructors in `acr.exe` and typed into the code. **Rebuild does not see a change here**: the
data would come out the same, with the old default filled in.

| Default (ACR 0.7) | Where it is typed in | Check |
|---|---|---|
| Bump stop: Length 0.05, BaseArea 0.0005, AreaReduction 0.25, C1 0.45, C2 0.15, DampingBump 0, DampingRebound 500. | `js/game/gameData.js` (`BUMPSTOP_DEFAULTS`). | Code (constructor at `0x144f853e0` in 0.7). |
| Tyre: Width 0.15, VerticalStiffnessDeflated 50,000, DamperRate0 400. | `gameData.js` (`TYRE_DEFAULTS`). | Code (`0x144f90a00`). Drive, for the damping: `fit.mjs` line 6 on a tyre whose damping is the default (the Stratos's winter and snow tarmac tyres have 400). |
| Suspension data: wheelbase 3.0, tracks 1.6, HelperK 5000, both damper knee speeds 0.2, everything else 0. Only the knee speed is typed into the code: every car's data stores its own wheelbase and tracks, and the helper spring is not modelled. | `gameData.js` (`DAMPER_KNEE_DEFAULT`). | Code (`0x144f907a0`). |
| Brakes: PropValvePressure 2.75, maximum 5.0, step 0.5, minimum 0; CockpitBiasAdjustStep 0.01 (no car on 0.7 leaves it out). | `tools/build_setups_data.py` (`BRAKES_DEFAULTS`). | Code (`0x144f910c0`; the bias step at `0x144f91242`). The setup screen shows the same values for the valve. |
| Fuel: density 0.74, no fuel. `Fuel` in the car's data is what the car starts with (46 l on the Stratos). | `gameData.js` (`fuel`). | Drive: `fit.mjs` line 2 (the weight). |

### The tyres

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| Per compound: `Radius`, `Width`, `VerticalStiffnessDeflated`, `PressureStiffnessGain` (N/m per psi), `DamperRate0` (N·s/m), `PressureIdeal`. | `gameData.js` → `car.compounds` in `setups-data/<slug>.game.json`; `replay.js` (the tyre's squash); `tyreStiffness` and `compute` in `js/setups/page.js` (the stiffness and the loaded radius of the standing car). | Rebuild for the values. **Drive** for what they mean: `fit.mjs` lines 6 and 7 (on 0.7 the recorded run is fitted best by the data's own damping and stiffness). |
| The tyre's vertical stiffness is `VerticalStiffnessDeflated + PressureStiffnessGain × psi`. | `replay.js`, `page.js` (`tyreStiffness`). | Drive: `fit.mjs` line 7. |
| `PressureIdeal`: 28 psi on the Stratos's tarmac tyres, 32 on gravel and snow. What the tyre code does with it was not read. | Shown on the page only. | Code. |
| Per compound, the grip data of the tyre model, renamed and otherwise as the file holds it (`tyre.grip` in `setups-data/<slug>.game.json`): `LoadSensData` `MuX0`, `MuY0` (grip at zero load, along and across), `MuFalloff`, `MuXLoadSensGain`, `MuYLoadSensGain` (`loadGainX`, `loadGainY`: how grip falls with load); `LoadReference` (N); `SShapeData` `FrictionLimitAngle` (`limitAngle`, degrees), `FrictionLimitAngleMultMin`, `FrictionLimitAngleMultMax` (`limitAngleMin`, `limitAngleMax`: multipliers on it), `FrictionLimitRatio` (`limitRatio`), `ForceGammaX`, `ForceGammaY` (the curve's exponents); `SurfaceEntries[i].SurfaceEfficiency` (`surfaceEfficiency`, keyed by the entry's place, 0 to 2). Stratos on 0.7: tarmac soft (Pirelli P7) front 10.27° and 0.109, rear 9.72° and 0.105; gravel hard (Dmack DMG+22) front 31.70° and 0.132, rear 31.37° and 0.131. The Pirelli Scorpion GM (Fiat 131, gravel hard): 31.43° and 0.133. | `tyreGrip` in `js/game/gameData.js`. Read by no page code yet; the run analysis's slide share is built on `limitAngle` and `limitRatio`. | Rebuild for the values (`test/setupsGame.test.js` checks these numbers and that every tyre has both limits). |
| These are the game's names and numbers, not its formula. How the game combines them into a force was **not read** from `acr.exe`. That a tyre is at its limit near a slip of `limitAngle` across and `limitRatio` along is taken from the names and from recorded runs, not from the code. | The run analysis (slide share, grip used). | Code. |
| The limit angle is not fixed: the game moves it between `limitAngle × limitAngleMin` and `limitAngle × limitAngleMax` (on 0.7: gravel and full-snow tyres 0.85 to 1.15; tarmac and wet tyres from 0.8 to 1.4 up to 0.4 to 2.1, the Stratos's 0.6 to 1.9; winter and studded tarmac tyres 0.55 to 2.15) by a rule that is **not known** (load, speed, pressure, temperature or surface are all candidates). The data gives the file's base value only. | The run analysis (why it answers for dry roads only). | Code. |
| A grip value equal to its class default is not in the file, and these class defaults were **not read**. So a missing field stays missing; nothing is filled in. On 0.7 every tyre stores `limitAngle`, `limitRatio`, both multipliers and `LoadReference`. Missing: `surfaceEfficiency` on every gravel tyre; `gammaX`, `gammaY` on the Michelin Classic TB5+ (tarmac) and TB15+ (wet) tyres; `muX0` on the Michelin Pilot Sport R 19/63-17 tarmac soft; `muY0` on the Michelin Pilot Sport R 20/65-18 and Pirelli Pzero RK 235/40R18 tarmac hard. | `tyreGrip`. | Code, to learn the defaults. Rebuild shows a new gap. |
| Which surface each of the three `SurfaceEntries` stands for is **not known**. Tarmac and wet tyres store entries 1 and 2, winter tyres entry 1, snow tyres entries 0 and 1, gravel tyres none. | Nothing reads `surfaceEfficiency` yet. | Code. |

### The body, ride height and the crew (the car's Blueprint)

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| The Blueprint (`BC_<Car>`) is in centimetres, Y forward, Z up. Its class defaults are laid out the same on all 20 cars: three 4-byte values, five object pointers, `graphic_offset`, on eight cars `graphic_pitch_rotation`, then `p_car_data`. | `tools/build_setups_data.py` (`body_from_blueprint`, with an assertion). | Rebuild step 3. |
| `graphic_offset` puts the Blueprint's root under the physics body's origin (Stratos: 48.85 cm below). A component is rotated about the Blueprint's X axis by `graphic_pitch_rotation` degrees, then moved by `graphic_offset`. | `body_from_blueprint` → `body` in `setups-data/<slug>.json`. | Rebuild for the values; Code for the formula. |
| The game measures ride height at `RidePickupPointF/R` (ten cars have them; a car without them is measured at the body's origin). Where along the car the game takes them is not traced. They sit at heights that do not compare between cars, so the page no longer leans on them (drive round 111): `body.pickup` stays in the data, unused; the page measures ride height at the floor from the body mesh (`body.underside`, below). | None on the page (`body_from_blueprint` still writes `body.pickup`). | Code. The game's `rideHeight` is empty in 0.7; if an update fills it, compare. **Never checked in the running game.** |
| The collision boxes (`CentralBox`, `HoodBox`, `BootBox`) are what the game uses for the body hitting things. The game does not rest the car on them, and on some cars they sit well below the body (the Fulvia, the Fabia) or reach below the ground (the Subaru's central box). The page only draws them (drive round 111: neither the floor nor ride height uses them). | `body_from_blueprint`, `view3d.js` (`boxSegs`, the Collision boxes drawing; the brake lights on the rearmost box in a replay). | Rebuild. A drawing only. |
| The driver's eyes are the first-person camera's place; the co-driver is the driver mirrored. The fuel tank is the Blueprint's `FuelTank`. | `body_from_blueprint` (`driverEye`, `coDriverEye`, `fuelTank`), `view3d.js` (`crewSegs`). | Rebuild. A drawing only. |
| The engine and the gearbox are where the game plays their sounds from: the sockets `Socket_Audio_Engine` and `Socket_Audio_Transmission`, exactly one each per car, on a root bone, in the skeletons of the car's vehicle folder (the folder of the skeletal meshes its Blueprint uses; on 18 cars both in the body's skeleton, on the i20 and the 306 Maxi the gearbox in another skeleton of the car), in the Blueprint's frame. The gearbox is drawn only where the body's skeleton (the one with the engine's socket) has its point, 18 of the 20 cars on game 0.7: elsewhere the socket is where the cabin hears the gearbox (the 306's lands mid-cabin), and the car has no `body.gearbox`. The game has no size for either. | `tools/build_setups_data.py` (`vehicle_folder`, `part_sockets`, `build`, placed by `body_from_blueprint`: `engine`, `gearbox`, with assertions), `view3d.js` (`crewSegs`: a 0.5 m box and a 0.3 m box; `partIcons`). | Rebuild. A drawing only. |
| The body's meshes are in the car's vehicle folder (`/Game/Vehicles/<Group>/<Car>/`): exactly one `Deformable/SK_Body` (floor pan, sills, roof, under-chassis), the deformable panels beside it in `Deformable/` (`SK_BumperF`/`R`, `SK_Hood`, `SK_Boot`, `SK_Door*`, `SK_Fender*`, lights, mirrors; a skeleton asset there, the 208's `SK_AuxLights_Skeleton1`, is not a mesh), and `DeformableCollider/SK_ColliderSkin`, a coarse crash hull whose bones the panels hang from. The wheels, tyres and suspension are not part of the body (they hang from `Animated/SK_Suspension`) and the underside leaves them out. | `tools/body_mesh.py` (`is_body_mesh_path`, `body_mesh_path`: a second mesh named `SK_Body…` stops the build), `tools/build_setups_data.py` (`underside_of`) → `body.underside` in `setups-data/<slug>.json`, which the page uses (drive round 111; since drive round 129 on every car the floor is the five lanes, see the `body.underside` row below): `floorLanes` and `floorHull` in `js/setups/derived.js` (the floor), `rideLanes` and `rideRefOfLanes` there (ride height, per lane and axle), `bodyFloor` there (the plane: rake), `view3d.js` (the floor's lines, the ride-height markers and labels), `floorPoints` in `js/setups/page.js` (each lane's hull at that lane's x and its ride points: in press and lift the body stops where the floor reaches the ground, nose and tail included). | Rebuild step 3. |
| How the meshes are placed, from the construction scripts (`SCS_Node`, read with the engine's property indices to its 4-byte trailer): `DeformableCollider` is added by the cars' parent Blueprint `BC_CarAvatar` under the root, with no socket; `SK_Body`'s component hangs from the skin's bone `Root` and each panel's from the skin's bone named as the panel's own root bone (`Root_Boot`, `Root_Hood`, `Root_DoorFL`, ...). A panel's vertices are local to that bone's reference pose; `Root` is the identity, so `SK_Body` is in the Blueprint's frame. Then the conversion every other point of `body` gets (`body_frame` in `tools/body_mesh.py`, which `body_from_blueprint` uses too). A panel whose root bone nothing hangs from under `DeformableCollider` is left out and printed: on 0.7 only the Stratos's bonnet light pod (`SK_AuxLights`, hung off the hood with an offset of its own). No component carries a location, rotation or scale of its own, but seven on 0.7: the Fiat 131's lights (front left 0.7 mm sideways, rear 12.8 mm back) and left mirror (0.5 mm), the Mini's front left light (0.7 mm), the Peugeot 206's doors (turned by up to 3.2°). They are left out of the placement; applied, none of them moves a number of the underside by 0.1 mm. Any other, or one of these changed, stops the build. | `tools/build_setups_data.py` (`underside_of`, `scs_nodes`, `skeletal_component`); `tools/body_mesh.py` (`read_scs_node`, `check_held`: a template that lists a skeletal mesh but does not decode as one stops the build, `assert_unmoved`, `KNOWN_COMPONENT_OFFSETS`, `check_known_seen`), tested in `tools/setup-studio/tests/test_body_mesh.py`; through `body.underside`, the page's `floorLanes`, `rideLanes` and `bodyFloor`, `view3d.js` (the floor) and `floorPoints` (the lanes' hulls and ride points). | Rebuild step 3 (the assertions). |
| The SkeletalMesh export is read by pattern, not field by field: `ImportedBounds` (7 doubles right after the properties, the object's int32 0 and the strip flags `05 00`; byte 181 of the export on most meshes, up to 357 on 0.7), the reference skeleton after it (bone names and parents, then one transform per bone), and LOD 0's positions (the first `FPositionVertexBuffer` after the skeleton: stride 12, the count, size 12, the same count, then the vertices as float32), and, since drive round 128, LOD 0's triangles: the index buffer ends exactly where the position buffer starts (the index size, one byte; the bulk array's element size and count, int32 each; then the indices, three per triangle), found as the header, 2 or 4 bytes per element, whose count of elements ends there (on 0.7: 4 bytes on all 352 meshes the build reads, and every vertex used). Assertions stop the build, naming the mesh: the bounds' box equals LOD 0's vertex box within 0.5 mm; the first parent is −1 and every other below its own index; every quaternion has length 1 within 1e-3; the vertex buffer that follows counts the same vertices; the index buffer's index size is 2 or 4 and equals its element size, its count is a multiple of 3, every index is under the vertex count, and exactly one such header ends at the position buffer; a bone a panel hangs from, and its parents, has scale 1. | `tools/body_mesh.py` (`read_mesh`, `read_indices`, `bone_transform`); `tools/setup-studio/tests/test_body_mesh.py`; through `body.underside`, the page's `floorLanes`, `rideLanes` and `bodyFloor`, `view3d.js` (the floor) and `floorPoints` (the lanes' hulls and ride points). | Rebuild step 3; `npm run test:build`. |
| `body.underside`: the rear-most and front-most vertex of the body with its panels (`zRear`, `zFront`), the largest \|x\| of `SK_Body` alone (`halfWidth`), and every 0.1 m of z the lowest corner point (vertex) over the full width and on the centre strip \|x\| < 0.3 m (`null` where nothing is there), and since drive round 126 a fourth value: the lowest y under a board held across the car, \|x\| <= `boardHalfWidth` (`null` where nothing is under it; until drive round 128 \|x\| < `boardHalfWidth`, from the corner points). The board is as wide as the room between the left and the right wheels at the narrower axle: half the track less half the widest tyre any of the car's tyre types fits on that axle, so up to the tyres' inner faces, no margin, 4 decimals (on 0.7 from 0.53 m, Alpine A110, to 0.7395 m, VW Polo R5). It is what would hit something under the car first, without the mud flaps and other parts that hang outside the wheels. The track (`TrackFront`, `TrackRear` of the car's physics asset) and the tyre widths (the `Width` of the tyre compound asset each tyre of the car's wheels set names for the tyre type in `DT_Tires`' `PhysicsData`, else its first; 0.15 m, the class default, where none is stored) are read by the same build step, the values `setups-data/<slug>.game.json` holds (built after it; the build reads no file built after it). Only the tyre asset's path down to `Width` is decoded. Since drive round 127 the board is cut into `lanes` = 5 lanes of equal width, and each row has a fifth value, the lowest y in each lane from lane 0 (the car's right, x < 0) to lane 4 (its left), `null` where nothing reaches a lane: lane k spans −b + k·2b/5 to −b + (k + 1)·2b/5 across, b = `boardHalfWidth` (the edges are taken to 6 decimals: with b at 4 decimals they are exact, so a point on an edge, x at 5 decimals, compares equal to it; round 127 read corner points with x on an edge in the lane above it and x = ±b in none). The least of a row's lanes is its board value, and the build stops if it is not. Since drive round 128 the board and the lanes are read from the meshes' surfaces, not their corner points: each triangle (LOD 0's index buffer, see the SkeletalMesh row above) is clipped in plan to every lane cell it reaches, and the clipped piece's lowest corner is its lowest point there. A cell is closed: its station's span along the car, both bounds included, by its lane's span across, both edges included, so a surface on a shared edge counts for both cells and the board includes x = ±b. Null only where no triangle reaches the cell (on 0.7 only at the nose and the tail, where the body is narrower than the board). A surface crossing a station with no corner in it can make the board lower than every corner point of its row, so `yBoard` may be under `yAll`; never over `yCentre`. On 0.7 no lane cell between the axles is more than 0.39 m above its row's board: the cells over 0.15 m above it are the wheel arches next to the axles (lanes 0 and 4) and a raised middle on five cars; round 127's cells that saw up to the roof are gone. A placed vertex's z is rounded to 5 decimals before its station is chosen, and a point on a station's edge goes to the station above: against the research's unrounded reading this moved two vertices on the Lancia 037's front-most station (3.7 mm there), and changed nothing else. Reference pose, LOD 0, undamaged: the game deforms the panels on impact. The build stops on a car 3.0 to 4.7 m long, 0.65 to 1.0 m wide each side, or with its lowest centre-strip y between z −1 and +1 m outside −0.50 to −0.30 m (on 0.7: −0.459 to −0.337); on a board narrower than the centre strip or wider than `halfWidth`; on a row whose board y is over its centre-strip y or missing where the centre strip has one; and on a row whose least lane value is not its board y, or that does not have five lanes. On 0.7 the centre strip between the axles clears the ground at the design position by 77 mm (306 Maxi) to 171 mm (Audi Quattro). Since drive round 129 the page's floor is, on all 20 cars, the five lanes: each lane a line along the car at its centre across, (k − 2) · 0.4 · b, through its values as they are (a null gives no point; nothing smoothed). It is drawn (a line per lane and lines across), stopped on in press and lift (each lane's lower hull at that lane's x, nose and tail included, and since its fix 1 one ride point per lane and axle, below) and turned red per lane where it touches the ground; a ride-height label turns red while a touching point of its side's lanes near its axle is on the ground, the middle lane counting for both sides. Ride height (round 129 fix 1) is per lane and axle: the lane's own values, each the least of its row and the rows next to it (on a car with a live rear axle the floor rises right over the axle line and is low again 0.1 m away; this reads the low part), on the line between the two rows around the axle; the table's is the least of the lanes, so the lowest lane within one station of the axle. Each label reads the lanes of its own side and the middle lane at their own heights, and the body also stops on those points, so a label never reads under 0 mm while the floor is in the contact. The ground's stiffness per point is shared as over twice the largest lane's points, as the two rails of rounds 124 to 128. The board's value (the fourth) is no longer read by the page; the build still checks it. Unticking the page's Floor checkbox leaves the floor out of press and lift. Round 129 before its fix 1 read the board's profile at each axle, flat across the car. A replay draws the floor with the car and never works out its contact with the road. The plane (tilted by `body.floorSlope`) that touches the lowest centre-strip y between the axles stays for the rake, the body's tilt between the axles (0 = level): the rake still reads the middle strip. The brake lights of a replay sit at the body's rear end, `zRear`, and take their width from `halfWidth`. (Drive rounds 111 to 123 drew the plane as a rectangle from `zRear` to `zFront`, measured ride height on it and, from round 113, stopped the body on it at the two axles only. Rounds 124 to 128 took the centre strip's values, the least of each row and its neighbours', as one profile flat across the width at ± `halfWidth`: drawn as two rails, stopped on at both sides and measured on for ride height.) | `body_mesh.py` (`underside`, `surface_cells`, `cell_bounds`, `check_underside`, `board_half_width`, `tyre_widths`, `lane_edges`), `build_setups_data.py` (`board_of`, `tyre_asset_width`); `floorLanes`, `floorHull` in `js/setups/derived.js` (the floor), `rideLanes`, `rideRefOfLanes` there (ride height), `bodyFloor` there (the plane: rake), `view3d.js` (the floor's lines, the ride-height markers and labels), `prepareCar` in `js/setups/given.js`, which `useGame` in `js/setups/page.js` calls (the lanes and ride values each car gets), `floorPoints` and `floorContact` in `js/setups/page.js` (where the body stops in press and lift; which lane and label turn red), `floorShareCount` in `js/setups/dynamics.js`; `test/setupsAllCars.test.js` (drive rounds 110 to 129). | Rebuild. |
| On the Skoda Fabia RS Rally2 and the Peugeot 208 Rally4 the mesh's own modelled wheels (the tyre bones of `SK_Suspension`) sit about 9 and 7 cm below the physics hubs (the other 18 cars within 2.3 cm), so those two bodies are drawn lower against their wheels than they were modelled. No extra transform was found in either Blueprint. The page follows the game's placement. | `body.underside` of the two cars, so their floor (`floorLanes`, `rideLanes`, `bodyFloor`, `view3d.js`, `floorPoints`) and their ride heights. | **Never checked in the running game.** |
| The engine's type, size and induction are `DT_Cars`' `EngineType`, `Displacement` and `Induction` (row struct `DBCar`): the type and the induction as the game spells them (`Inline3`, `Inline4`, `Inline5`, `V4`, `V6`, `Boxer4`; `Natural`, `Turbo`, `Volumetric&Turbo`), the displacement in cm³ (the Stratos 2419). The table's one map, `CarPerspectiveTextureMap`, has an enum key, which a map stores as its name (8 bytes). The engine's place is front, mid or rear by the data, not by the table's own `EnginePosition` (it says `Front` for the Alpine A110, whose engine is behind its rear axle): `front` when the engine (the row above) is ahead of the driver's eye, otherwise `rear` when it is behind the rear axle (`Wheelbase` × `CgLocation` behind the centre of gravity), otherwise `mid`. On 0.7: rear for the Alpine A110 alone (0.045 m behind its rear axle), mid for the Stratos, the 037 and both Delta S4, front for the other 15. | `tools/build_setups_data.py` (`engine_of`, `engine_place`: it stops on an engine within 0.02 m of a boundary it is compared against) → `engine` in `setups-data/<slug>.json`; `research/game-files/udecode.py` (the enum in a map); `tools/setup-studio/export_car_data.py` (`engine_layout`, `--engine-layout`) → `engine.layout` in `data/<slug>.json`, the Gearing page's second line under the name. | Rebuild (it stops if `DT_Cars` does not decode to its last byte), then `python tools/setup-studio/export_car_data.py --engine-layout`, and compare the 20 lines (`git diff setups-data/ data/`). |

### Setup data and the save file's contents

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| A surface can narrow or move a range (`surface_variants`): Spring Stiffness on gravel on six cars. | `build_setups_data.py`, `js/setups/model.js`. | Rebuild. |
| The brake bias (Front Bias) steps by the car's own `BrakesData.CockpitBiasAdjustStep`: 0.005 on every car on 0.7; 0.01, that field's class default (`0x144f91242` in the car data's constructor), for a car whose data leaves it out (none on 0.7). The car's setup asset (`DA_<Car>Presets`) may store a step for `Brakes.BrakesMain.FrontBias` beside no bounds (0.005 on five cars, nothing on eight), but the setup screen does not follow it: the Lancia 037's says 0.001 while its screen moves by 0.005 (checked in the game). The range stays the setting definition's 0.25 to 0.75, which every car's `MinBias`/`MaxBias` equal. Proportioning Ratio, the other setting without bounds of its own, keeps the fixed 0.01 (its setup asset says the same). | `inherited_range` in `tools/build_setups_data.py` → `step` of the setting in `setups-data/<slug>.json`; `js/setups/model.js` (shown decimals, `-`/`+`, a typed value's rounding, "Not on the step grid"). | Rebuild: the steps in `setups-data/` must not move. **In the game:** on a car's setup screen, press the bias arrow once: it must move 0.5 % (0.005); if it moves otherwise, see whether the car's `CockpitBiasAdjustStep` or its setup asset's step now says so. |
| A default setup holds only what it changes. The rest: discs, calipers and pads from the wheel fitted for the surface (`DT_Wheels`), the master cylinders from `DefaultMasterCylindersSet`, the proportioning valve from the brake data. | `build_setups_data.py`. | Rebuild, then compare one default setup with the game's setup screen. |
| The game writes every setting that has a range into a saved setup, also four the page does not edit (ABS, TCS, lights, FFB); three cars also have an engine map and a throttle map. | `js/setups/savefile.js`, `js/setups/page.js` (what a saved setup holds). | Save a setup in the new game version and load the file on the page (`node tools/devserver.mjs`, `?dev`): every key must be known. |
| The game may write a saved setup with no surface (an empty list); the page then takes the first surface of the setup's stage, and the stages' surface lists come from the game's data (`setups-data/<slug>.game.json`). A surface the save names is used as it is. | `setupSurface` in `js/setups/savefile.js`, `useSave` in `js/setups/page.js`. | Save setups in the new game version, some on a stage with two surfaces, and open the file on the page (`?dev`): the setups without a surface show their stage's first surface. |
| A run file saved before that rule may hold a setup whose surface is the empty text (the page had no surface for it), with the tyres the page picked without one. The page finds the surface: the first same-named setup in its list that has one; else the first surface of the one stage whose name is in the run's track text; else the surface of the car's first default setup. The tyres are then that surface's own. A file that names a surface is read as it is, its tyres included. | `runSetupSurface` in `js/setups/runsetup.js`, `loadedRunChoice` in `js/setups/page.js`. | Open a run file whose setup has the empty text as surface (hand-made, `?dev`): the setup is on screen with a surface. |
| The save file is a GVAS save with the layout written at the top of `js/setups/savefile.js`; it holds no checksum; values are text (`-2.800000`). Reading and writing back gives the same bytes. | `savefile.js`. | `test/savefile.test.js` on a save from the new version (it runs on the local save where there is one). |
| The game lists a car's setups in the order of that car's list in the save file, not by date and not by name (seen 2026-12-17 on 0.7: a setup with a newer date, fourth in the file, is fourth in the game's list). | `ownInOrder` and `moveInGame` in `js/setups/page.js` (the list shows the file's order; a move writes it), `moveSetup` and `addSetup` in `js/setups/savefile.js`. | With the game closed, move a setup on the page (through the app), then start the game: its setup list must show the same order as the page. |
| The game version in `setups-data/` (`gameVersion`, which the pages name and compare saved setups with) is **not read from the install**: it comes from the `tools/GAME_VERSION` file. The gearing pages do read theirs from the install (`ProjectVersion`). | `build_setups_data.py` (`gameVersion`), `page.js`. | `python tools/car-catalog/write_game_version.py` writes that file from the install: do it before the rebuild ("The order", step 2). `test/setupsGame.test.js` checks that both data files of a car name the same version. |
| The game's name box takes 15 characters at most (the longest names in a player's save are exactly 15); the page writes no longer name. A name of more than 15 characters already in the file is listed and shown as it is. | `SAVE_NAME_MAX` in `js/setups/page.js` (the dialog's name box, `fitSaveName`, `defaultSaveName`). | In the game, type a long name in the save box of a setup and see where it stops; after an update, change `SAVE_NAME_MAX` if it moved. |
| Known oddities in the game's data, kept as they are (the README's "Known oddities" lists them). | The data. | Rebuild: see whether an update fixed them. |

### The game's own texts

The Spanish pages show the labels that come from the game (the setup screen's settings, sections
and options, the tyre compounds, the surfaces, the default setups' names, the stages and their
locations) in the game's own Spanish. `tools/build_game_labels.mjs` copies them out of the install
(Rebuild step 4); the data and everything the pages store stay in English.

| Assumption (ACR 0.7) | Code that leans on it | Check |
|---|---|---|
| The game's texts are in `pakchunk0-Windows.pak`, a classic pak (not IoStore) of version 11 with an unencrypted index and a full directory index, its blocks compressed with Oodle. | `tools/game_strings.mjs` (`openPak`), `vendor/ooz-wasm`. | Rebuild step 4: the tool stops with the reason when no pak holds the texts or one cannot be read. |
| Each culture's texts are one string table at `acr/Content/Localization/Game/<culture>/Game.locres`, of format version 3 (a 16-byte magic, then a version byte; the strings in one array at the end). The keys are in the empty namespace. | `tools/game_strings.mjs` (`parseLocres`). | Rebuild step 4. |
| The cultures are `de`, `en`, `es`, `fr`, `it` and `zh-Hans`: no Japanese. A language of the site that the game ships has `game: true` in `LANGS`. | `js/i18n.js` (`LANGS`, `boot` loads `lang/<code>.game.json` only for such a language). | Rebuild step 4 fails when the game's list and `LANGS` disagree. |
| The keys of the labels: the setup screen's rows (`CARSETUP_*`), the panel heads a row stands under (`SETUP_FRONT`, `SETUP_REAR`, `SETUP_CENTER`), the brake pads' options (`SETUP_PADS_*`), the compounds (`COMPOUND_*`), the surfaces (`SURFACE_*`), the default setups' presets (`CARSETUP_BALANCED`, `CARSETUP_AGGRESSIVE`), the stages (`TRACK_STAGE_*`; the Ice Track is `TRACK_TEST_LIVIGNO_TRACK01`) and the locations (`TRACK_LOCATION_*`; Greece's is `TRACK_LOCATION_GRECE`). Each label's key is fixed by hand in `tools/game-label-keys.json`; two are spelt oddly in the game (`CARSETUP_CENTERATIOTOFRONT`, `TRACK_LOCATION_GRECE`) and one is named for another tab (`CARSETUP_GEARBOXFINALRATIO` is the centre differential's ratio). | `tools/game-label-keys.json`, `tools/build_game_labels.mjs`. | Rebuild step 4 names a missing key. |
| The game shows a setting under its panel head (`Frontal`, `Trasero`, `Centro`), never the two on one line. The site writes them as one label: the row, then the head in lower case in brackets (`Rigidez de los muelles (frontal)`). | `PANEL_FORM` in `tools/build_game_labels.mjs`. | None: the site's own form. |
| A stage's location name is the text its `DT_TracksLocations` row names. `js/game/schemas.json` gives that row's `SurfaceTypesData` an element of one text (`DBNamedValue`), but the file holds a surface reference and a float in each; the reader decodes the row with that element. | `js/game/gameData.js` (`loadStages`, `SCHEMA_FIXES`); `tools/build_setups_game.mjs` writes the locations into `setups-data/<slug>.game.json` (no file changed with this). | Rebuild step 3: `test/setupsGame.test.js` compares the stages with the install. |

### Found, and used by no code

Worth knowing when something above has to be checked the hard way:

- The physics is Kunos' `ksPhysicsAC` (the first Assetto Corsa's engine) on ODE. The hub data has
  the fields of that game's `suspensions.ini`.
- The shipping exe still registers console commands `dm.physics.*`: `dumpCarState`,
  `dumpCarConfig` (JSON), `startRecord` / `stopRecord` / `startReplay`, `teleport`, `holdCar`,
  `applyForceToHub`, `applyForceToCar`. Whether a player can reach the console was not tried. If
  one can, `dumpCarConfig` would check most of this section directly.
- On 2026-11-30 the running game's memory was read once (the car's total mass at `+0x2ed8` of the
  car object: 1036.9 kg; `toeOut` in both front configs). The reader was not kept; the recorded
  wheel loads now answer the weight question without it.
- A stage's road surface for the physics is in `Environments/<Stage>/DataAssets/DA_<Stage>BakedData`
  (a triangle mesh in world coordinates, metres, Y up). The surface materials add ripples of 2 to
  5 mm. The replay does not need either: the game records the ground under each tyre.

## The Gearing pages and the power and torque curves

Each car's Gearing page (gear ratios, speed in each gear, final drive, the power and torque
chart) is built from `data/<slug>.json`, written by `python tools/setup-studio/export_car_data.py
--all`. The README's "Updating after a game patch" has the commands and "How the numbers are
made" the reasoning. This section lists what that export takes for true.

### Where the numbers come from: three sources, not one

1. **The game's files**, read at export time: gear sets, the drivetrain's ratios, the rev limit,
   the steering lock, the tyres, the game version.
2. **The car templates** (one `tools/car-templates/<slug>.yaml` per car): the **torque curve**, the car's name, its drivetrain code and the steps of
   every ratio the setup screen can change. They were read from the game's files earlier, by the
   commands under the README's "Updating after a game patch" (version, catalog, engine curves). **The export does not read the curve from the game** (one car excepted, below). An
   export after a game update with the templates not refreshed publishes the old curves and the
   old ratio steps, with no error. Refresh the templates first (Rebuild → "The order", step 2).
3. **This repository's `setups-data/<slug>.json`**: the engine line under the car's name
   (`engine.layout`, a copy of that file's `engine`).

Also read: `tools/gearing-charts/calibration.json` (the speed runs, the fit, per car the rev
limit of the files and the one measured from telemetry), and `tools/setup-studio/drivetrain_notes.json`
(the drivetrain pages' prose; those pages are built and not linked).

### What each value is

| Value | Where it is read | What the code assumes | Lands in `data/<slug>.json` |
|---|---|---|---|
| Gear ratios of each gear set | The assets `DA_<car>_GearSet_N` (numbered from 0), found by their name's start. | The asset holds no numbers, only names that spell tooth counts (`42//15`; `*` for two stages). The names with `//` come in the order: the forward gears, the primary, reverse. A set's number on the page is its place in the names' sort order. | `gear_sets[i].gears`, `gear_sets[i].primary` (a primary for each set) |
| The ratios below the gearbox | The car asset `DA_<car>`: the five names after each `Gears` name, in the order centre differential, centre to front, centre to rear, front differential, rear differential. | Exactly five. On a car driven at one axle only that axle's branch counts. | `final_drive.rest`, `final_drive.stock_option`, or `fixed_final_drive` |
| Which ratio the setup screen changes, and its steps | The template's adjustments (`Primary Gear`, `Center Differential Ratio`, `Differential Ratio`, `Center Ratio to Rear`). | A candidate counts only when one of its steps equals a ratio on the driven path; the largest wins. | `final_drive.options`, `final_drive.primaries`, `final_drive.adjustment` |
| Cars driven through a centre differential (Delta Integrale, Peugeot 206 WRC, Impreza, Xsara WRC, Audi Quattro) | The same chain, the template's adjustments, the list `AVERAGED_AXLE_CARS` in `export_car_data.py`. | The speed follows the mean of the front and the rear branch. The files give no formula: it was measured with speed runs. The Audi has no centre differential and was not measured (`NO_CENTRE_DIFFERENTIAL`). | `final_drive.settings`, `.formula`, `.rows` |
| Rev limit | The car asset: found by shape, not by name. A float 3000.0 marks the shift-light stages (three or more rising floats between 3000 and 20000); the limiter is a whole number just before them. | The shape stays. A limiter that cannot be read falls back to the telemetry reading or to the last stage + 100, with a `!!` line and exit code 0; the tests then fail because the source is not `game`. | `engine.redline`, `engine.redline_source` |
| Torque curve | `FC_<Car>_Torque` in the car's vehicle folder, read by `tools/torque-curves` into the template: found by shape (a count of 4 to 300, then that many keys of 27 bytes with rising rpm between 0 and 20000 and torque between −2000 and 5000 Nm; the longest such run wins; one curve per vehicle folder). | The curve is the engine's final output: boost and air density (`FC_<Car>_Density`) are left out on purpose, and an engine map (three cars have that setting) is not looked at. Torque in Nm, speed in rpm. | `engine.curve` as `[rpm, Nm, kW]`, `engine.curve_source` |
| The Peugeot 206 WRC's curve | Its template has none: the export follows the curve path in `DA_Peugeot206WRC`, which points at the Xsara WRC's. | Only this car borrows a curve. The page says so (`engine.curve_from`). | the same, and `engine.curve_from` |
| Power | Worked out: kW = Nm × rpm / 9549; hp = kW × 1.35962 in the browser. | Nothing from the game. | third number of each curve point |
| Tyre radius | `DT_Wheels` (the row for the car, the surface and the driven axle names a tyre), then the tyre's asset: three floats in a row that look like width, radius and one more value. | The free radius in metres. A tyre that no longer resolves drops that surface from the car without an error; only a car with no tyre at all stops. | `tyres[surface].free_radius` |
| Speed in each gear | Worked out in the browser: km/h = rpm × 2π × free radius × factor × 0.06 / (gear × primary × the ratios below). | The factor is **0.9812**, fitted to 15 speed runs on 8 cars. It is typed in three places that the tests hold together: `tools/gearing-charts/gearing.py`, `js/gearing.js` (`DEFAULT_FACTOR`) and `calibration.json`. | `defaults.loaded_radius_factor` |
| Steering lock | The car asset: the float right after the one float 0.04, doubled. | Exactly one 0.04 in the asset, else the line leaves the page. | `steering_lock` |
| Car name, drivetrain code | The template (`car:` typed by hand from the game's car screen, `drivetrain:` from `DT_Cars`). | The names in the lists of `tools/` and the template agree. | `name`, `axle` |
| Engine line (type, size, induction, place) | `DT_Cars` and the Blueprint, through `tools/build_setups_data.py` (the row on the engine in "The body, ride height and the crew"). | That build ran before `--engine-layout`. | `engine.layout` |
| Game version | `ProjectVersion` in `acr/Config/DefaultGame.ini` inside the paks. | An unreadable version stops the export before anything is written. | `data/index.json` → `game_version` |

### What can go wrong without an error

- **Old templates** (above): the curve, the ratio steps and the car's name stay as they were.
- **A field found by shape** (rev limit, steering lock, tyre radius, the curve's keys): a property
  added to the asset can make the reader take another number that still passes its range check.
- **A gear set with ten or more files**: the sets are sorted as text, so `_10` would come before
  `_2` (the Peugeot 306 Maxi has ten today, `_0` to `_9`).
- **One more `//` name in a gear set asset**: the primary and reverse are taken by position from
  the end, so they would shift.
- **A reordered drivetrain chain**: the five ratios are taken by position.
- **Another car borrowing a curve**: the page names the lender only when the curve's folder name
  is in the export's list by the same spelling, and several cars' folder and asset spellings
  differ (the Audi, the i20, the Impreza, the Alfa). Today only the 206 borrows.
- **A curve that changes with the engine map**: the page shows one curve per car.
- **A changed tyre model**: the factor 0.9812 would be wrong and every speed with it.
- Three of the reader's failures are not caught car by car and stop the whole export with a
  traceback after earlier cars were written: a chain that is not five ratios, a gear set with
  fewer than three ratios, a ratio name that is not `a//b`.

### Checks after the export

1. Read the export's output: every `!!` line. A rev limit that moved also fails the test
   `tools/setup-studio/tests/test_calibration.py` until `game_rpm` in `calibration.json` is brought in line.
2. `git diff --stat data/ car-changelogs.json`, then `git diff data/index.json` and each changed
   car: `gear_sets`, `final_drive`, `tyres`, `engine.redline`, `engine.curve`, `steering_lock`.
   `car-changelogs.json` gets one entry per car on the first export of a new game version, saying
   the same in words; it is written once, so if that first export was wrong, restore `data/` and
   that file from git before exporting again.
3. No car lost a tyre surface: the README's script under "Updating after a game patch".
4. **Each changed curve against the game's own car screen**: the peak power and torque the screen
   shows against the page's (a test compares the page's peak power with the template's noted
   figure).
5. **One top speed in the game**: the Stratos, gear set 1, top gear, stock final drive, dry tarmac
   reads 214 km/h at its 8500 rev limit. A drift with unchanged ratios is the tyre: fit the factor
   again as the README says, and change it in all three places.
6. A car whose ratios changed: the speed runs stored in `calibration.json` carry their own gear
   spellings, so `tools/setup-studio/tests/test_calibration_vs_site.py` fails until those runs are
   driven again or taken out.
7. The tests with fixed numbers must be read, not just made green: 214 km/h and the Fabia's five
   gear speeds in `test/gearing.test.js`, "exactly 20 cars" there and in `test/sitemap.test.js`,
   "exactly five cars with settings" in `test/ratios.test.js`. A failure there after a patch is
   the patch; change the number only after seeing it in the game.

## The cars, one by one

What each car's page is built from, as the data of game 0.7 has it. All four tables are worked
out from `setups-data/<slug>.json` and `setups-data/<slug>.game.json` (and, for the stops'
travels, from the page's own geometry, `Axle.stopTravels()` in `js/setups/derived.js`), so after a
rebuild `git diff setups-data/` shows which rows moved. A car whose row moved is a car to look at
on the page and, for the first table, to record again.

### Identity and weight

The page takes a run only when the game's `carModel` is the one in the second column
(`REPLAY` in `tools/build_setups_game.mjs`, typed in by hand). "Extra kg measured" is the weight
of the running car over its data mass and fuel (`RUNNING` there, typed in by hand from a
standstill recording); the measured front shares are in "Cars measured in the running game".

| Page | `carModel` the game sends | Car asset | Data mass kg | Fuel l | Front share in the data % | Extra kg measured | Default setups | Rules of its own |
|---|---|---|---|---|---|---|---|---|
| alfa-romeo-gta-1300-junior-1972 | Alfa_Romeo_GTA | DA_AlfaRomeoGiuliaGTAJunior1300 | 676.5 | 20 | 50.2 | 246.4 | Tarmac, Gravel |  |
| alpine-a110-1-8-1973 | Alpine_A110 | DA_AlpineA110 | 604.2 | 20 | 37.5 | 243.4 | Tarmac, Gravel, Snow | `springExtraN` rear +367 N; `settleSeconds` 10; `contactTrack` 1.364 / 1.373 m |
| audi-quattro-gr4-1981 | Audi Quattro Gr4 | DA_AudiQuattroGr4 | 1065.3 | 20 | 60.7 | 289.3 | Tarmac, Gravel |  |
| citroen-xsara-wrc-2003 | Citroen Xsara WRC | DA_CitroenXsaraWRC | 1128.5 | 0 | 57.0 | 288.6 | Tarmac, Gravel |  |
| fiat-124-abarth-rally-16v-1974 | FIAT Abarth 124 Rally | DA_Fiat124Abarth | 860.6 | 20 | 58.6 | 203 | Tarmac, Gravel |  |
| fiat-131-abarth-1976 | FIAT 131 Abarth | DA_Fiat131Abarth | 875.1 | 46 | 53.7 | 268.4 | Tarmac, Gravel, Snow |  |
| hyundai-i20-rally2-2021 | Hyundai i20N Rally2 | DA_Hyundaii20NRally2 | 1100.3 | 0 | 55.8 | 316.9 | Tarmac, Gravel |  |
| lancia-037-evoluzione-2-1984 | Lancia 037 | DA_LanciaRally037Evo2 | 870.1 | 46 | 43.0 | 263.8 | Tarmac, Gravel |  |
| lancia-delta-integrale-evoluzione-1992 | Lancia Delta Integrale Evo | DA_LanciaDeltaHFIntegraleEvo | 1054.7 | 0 | 62.3 | 316.1 | Tarmac, Tarmac Aggressive, Gravel |  |
| lancia-delta-s4-1986 | Lancia Delta S4 | DA_LanciaDeltaS4GroupB | 870.1 | 46 | 43.0 | 273.8 | Tarmac, Gravel | shares its `carModel` with the other Delta S4 |
| lancia-delta-s4-evo2-italtecnica-2021 | Lancia Delta S4 | DA_LanciaDeltaS4Evo2GroupS | 870.1 | 46 | 43.0 | 273.8 | Tarmac, Gravel | shares its `carModel` with the other Delta S4 |
| lancia-fulvia-coupe-hf-1970 | Lancia Fulvia Coupé HF 1.6 | DA_LanciaFulviaCoupeHF | 771.6 | 20 | 65.4 | 220.5 | Tarmac, Gravel | `springExtraN` front -47 N, rear +90 N; `settleSeconds` 12 |
| lancia-stratos | Lancia Stratos HF | DA_LanciaStratosHF | 822.1 | 46 | 41.2 | 230.7 | Tarmac, Gravel | no measured numbers: 230.7 kg and its data's split |
| mini-cooper-s-1964 | Mini Cooper S 1275 | DA_MiniCooperS1275 | 588.0 | 20 | 62.6 | 193.8 | Tarmac, Gravel |  |
| peugeot-206-wrc-1999 | Peugeot 206 WRC | DA_Peugeot206WRC | 1108.0 | 20 | 58.1 | 286.8 | Tarmac, Gravel |  |
| peugeot-208-rally4 | Peugeot 208 Rally4 | DA_Peugeot208Rally4 | 984.6 | 20 | 54.7 | 254.7 | Tarmac, Tarmac Aggressive, Gravel |  |
| peugeot-306-ii-maxi-1997 | Peugeot 306 II Maxi Kit | DA_Peugeot306IIMaxi | 833.9 | 20 | 63.6 | 290 | Tarmac, Gravel |  |
| skoda-fabia-rs-rally2-2022 | Skoda Fabia RS Rally2 | DA_SkodaFabiaRSRally2 | 1097.4 | 0 | 56.7 | 322.8 | Tarmac, Gravel |  |
| subaru-impreza-555-s3-1993 | Subaru Impreza S3 | DA_SubaruImprezaS3 | 1097.7 | 20 | 60.0 | 295.1 | Tarmac, Gravel |  |
| volkswagen-polo-gti-r5-2018 | VW Polo GTI R5 | DA_VWPoloGTIR5 | 1080.7 | 20 | 57.7 | 314.1 | Tarmac, Gravel |  |

When a row's mass, fuel or front share changes in a rebuild, the measured numbers of that car are
no longer known to be right: record the car standing on its untouched Tarmac default (35 seconds
for a car with `settleSeconds`) and run `fit.mjs`; lines 2 and 3 say whether the old numbers still
fit, and the standstill gives the new ones.

### Suspension: which assets and what kind

The asset names are without `DA_` and `_Suspension`. The kind is read from the asset's bodies and
joints, not stored in it. Three cars use another car's assets, so a change to the lender's
suspension changes both.

| Page | Front asset | Front kind | Rear asset | Rear kind | `ProgressiveK` |
|---|---|---|---|---|---|
| alfa-romeo-gta-1300-junior-1972 | `AlfaRomeoGiuliaGTAJunior1300_Front_Road` | two wishbones | `AlfaRomeoGiuliaGTAJunior1300_Rear_Road` | live axle |  |
| alpine-a110-1-8-1973 | `AlpineA110_Front` | two wishbones | `AlpineA110_Rear` | one joint (swing axle) |  |
| audi-quattro-gr4-1981 | `AudiQuattroGr4_Front` | strut | `AudiQuattroGr4_Rear` | strut |  |
| citroen-xsara-wrc-2003 | `CitroenXsaraWRC_Front` (also peugeot-206-wrc-1999) | strut | `CitroenXsaraWRC_Rear` (also peugeot-206-wrc-1999) | strut |  |
| fiat-124-abarth-rally-16v-1974 | `Fiat124Abarth_Front_Abarth` | lower arm, two upper rods | `Fiat124Abarth_Rear_Abarth` | strut, lower arm, reaction rod |  |
| fiat-131-abarth-1976 | `Fiat131Abarth_Front` | strut | `Fiat131Abarth_Rear` | strut |  |
| hyundai-i20-rally2-2021 | `Hyundaii20NRally2_Front` | strut | `Hyundaii20NRally2_Rear` | strut |  |
| lancia-037-evoluzione-2-1984 | `LanciaRally037Evo2_Front` | lower arm, two upper rods | `LanciaRally037Evo2_Rear` | five rods |  |
| lancia-delta-integrale-evoluzione-1992 | `LanciaDeltaHFIntegraleEvo_Front` | strut | `LanciaDeltaHFIntegraleEvo_Rear` | strut |  |
| lancia-delta-s4-1986 | `LanciaDeltaS4GroupB_Front` (also lancia-delta-s4-evo2-italtecnica-2021) | lower arm, two upper rods | `LanciaDeltaS4GroupB_Rear` (also lancia-delta-s4-evo2-italtecnica-2021) | five rods |  |
| lancia-delta-s4-evo2-italtecnica-2021 | `LanciaDeltaS4GroupB_Front` (also lancia-delta-s4-1986) | lower arm, two upper rods | `LanciaDeltaS4GroupB_Rear` (also lancia-delta-s4-1986) | five rods |  |
| lancia-fulvia-coupe-hf-1970 | `LanciaFulviaCoupeHF_Front` | two wishbones | `LanciaFulviaCoupeHF_Rear` | live axle |  |
| lancia-stratos | `LanciaStratosHF_Front` | lower arm, two upper rods | `LanciaStratosHF_Rear` | strut |  |
| mini-cooper-s-1964 | `MiniCooperS1275_Front` | upper arm, two lower rods | `MiniCooperS1275_Rear` | one joint (trailing arm) | yes |
| peugeot-206-wrc-1999 | `CitroenXsaraWRC_Front` (also citroen-xsara-wrc-2003) | strut | `CitroenXsaraWRC_Rear` (also citroen-xsara-wrc-2003) | strut |  |
| peugeot-208-rally4 | `Peugeot208Rally4_Front` | strut | `Peugeot208Rally4_Rear` | one joint (trailing arm) |  |
| peugeot-306-ii-maxi-1997 | `Peugeot306IIMaxi_Front` | strut | `Peugeot306IIMaxi_Rear` | one joint (trailing arm) |  |
| skoda-fabia-rs-rally2-2022 | `SkodaFabiaRSRally2_Front_Tarmac` | strut | `SkodaFabiaRSRally2_Rear_Tarmac` | strut |  |
| subaru-impreza-555-s3-1993 | `SubaruImprezaS3_Front` (also volkswagen-polo-gti-r5-2018) | strut | `SubaruImprezaS3_Rear` (also volkswagen-polo-gti-r5-2018) | strut, reaction rod |  |
| volkswagen-polo-gti-r5-2018 | `SubaruImprezaS3_Front` (also subaru-impreza-555-s3-1993) | strut | `SubaruImprezaS3_Rear` (also subaru-impreza-555-s3-1993) | strut, reaction rod |  |

Both live axles (a body flagged `IsAxle`) are rear axles: half the axle's mass rides on each tyre
and each wheel's travel comes from both springs. Any new `IsAxle` body, a joint type outside 0 to
5, or a front live axle is a case the page has never had: `test/setupsAllCars.test.js` must still
solve every car's geometry after a rebuild.

### Bump stops and droop stops

How each stop is mounted, which rubber it uses (the `DA_Bumpstop_` number and its length), the gap
for a stop on the damper or a strap, and the wheel travel in mm (bump positive, from the design
position) at which it touches, is pressed in to 70 % (`bumpFull`: the pink marks and the alert-red
bump light) and to 85 % (`bumpEnd`, `droopEnd`: the ends of the travel bar and of the replay's
travel table). A stop with points of its own does not use a gap. No car has a stop on the spring.

The free travel to a stop that the Setups page shows (and the setup tool's `bumpStopFree_mm` and
`droopStopFree_mm`) is the wheel travel from rest to where the stop starts to touch, solved along the
geometry (`Axle.stopTravels`) with the setup's steering rod (its toe), the same places the travel bar
is drawn from. Over the toe range the rod moves the stops by up to 5.1 mm (the Delta S4's rear), and
by under 0.7 mm on 10 of the 20 cars; the table below is at the design length of the rod.

| Page | Axle | Bump stop | Touch mm | 70 % mm | 85 % mm | Droop stop | Touch mm | 85 % mm |
|---|---|---|---|---|---|---|---|---|
| alfa-romeo-gta-1300-junior-1972 | front | own points, no. 03, 50 mm | 86.1 | 130.6 | 140.1 | own points, no. 04, 25 mm | -35.7 | -63.1 |
| alfa-romeo-gta-1300-junior-1972 | rear | own points, no. 05, 70 mm | 80.0 | 129.0 | 139.5 | a strap, no. 06, 10 mm, gap 150 mm | -49.7 | -58.1 |
| alpine-a110-1-8-1973 | front | own points, no. 21, 75 mm | 54.0 | 138.3 | 157.0 | own points, no. 22, 35 mm | -7.3 | -46.1 |
| alpine-a110-1-8-1973 | rear | on the damper, no. 23, 40 mm, gap 40 mm | 63.7 | 107.6 | 117.0 | a strap, no. 06, 10 mm, gap 110 mm | -23.8 | -44.0 |
| audi-quattro-gr4-1981 | front | on the damper, no. 10, 60 mm, gap 65 mm | 66.0 | 106.2 | 114.5 | on the damper, no. 08, 10 mm, gap 120 mm | -131.9 | -141.7 |
| audi-quattro-gr4-1981 | rear | on the damper, no. 09, 65 mm, gap 65 mm | 67.7 | 113.3 | 122.8 | on the damper, no. 08, 10 mm, gap 100 mm | -109.5 | -119.1 |
| citroen-xsara-wrc-2003 | front | on the damper, no. 11, 50 mm, gap 40 mm | 42.8 | 79.1 | 86.7 | on the damper, no. 08, 10 mm, gap 120 mm | -135.4 | -145.4 |
| citroen-xsara-wrc-2003 | rear | on the damper, no. 11, 50 mm, gap 50 mm | 53.6 | 89.5 | 97.1 | on the damper, no. 08, 10 mm, gap 110 mm | -126.3 | -136.5 |
| fiat-124-abarth-rally-16v-1974 | front | own points, no. 19, 60 mm | 25.7 | 87.4 | 104.0 | on the damper, no. 08, 10 mm, gap 27 mm | -49.1 | -65.5 |
| fiat-124-abarth-rally-16v-1974 | rear | on the damper, no. 20, 55 mm, gap 40 mm | 45.0 | 86.9 | 95.7 | on the damper, no. 08, 10 mm, gap 55 mm | -63.9 | -73.9 |
| fiat-131-abarth-1976 | front | on the damper, no. 10, 60 mm, gap 70 mm | 74.0 | 114.2 | 122.4 | on the damper, no. 08, 10 mm, gap 55 mm | -63.8 | -74.1 |
| fiat-131-abarth-1976 | rear | on the damper, no. 09, 65 mm, gap 80 mm | 88.2 | 135.3 | 145.0 | on the damper, no. 08, 10 mm, gap 65 mm | -75.7 | -85.8 |
| hyundai-i20-rally2-2021 | front | on the damper, no. 12, 55 mm, gap 32 mm | 35.0 | 75.5 | 83.9 | on the damper, no. 08, 10 mm, gap 126 mm | -148.2 | -158.7 |
| hyundai-i20-rally2-2021 | rear | on the damper, no. 13, 65 mm, gap 43 mm | 46.8 | 94.1 | 103.9 | on the damper, no. 08, 10 mm, gap 112 mm | -129.8 | -140.0 |
| lancia-037-evoluzione-2-1984 | front | on the damper, no. 14, 30 mm, gap 80 mm | 124.8 | 157.4 | 164.4 | on the damper, no. 15, 15 mm, gap 60 mm | -93.6 | -113.5 |
| lancia-037-evoluzione-2-1984 | rear | on the damper, no. 16, 50 mm, gap 90 mm | 101.9 | 141.7 | 150.3 | on the damper, no. 15, 15 mm, gap 100 mm | -114.1 | -128.9 |
| lancia-delta-integrale-evoluzione-1992 | front | on the damper, no. 11, 50 mm, gap 60 mm | 61.1 | 94.9 | 102.0 | on the damper, no. 08, 10 mm, gap 120 mm | -131.9 | -141.7 |
| lancia-delta-integrale-evoluzione-1992 | rear | on the damper, no. 11, 50 mm, gap 55 mm | 57.5 | 93.0 | 100.4 | on the damper, no. 08, 10 mm, gap 100 mm | -109.5 | -119.1 |
| lancia-delta-s4-1986 | front | on the damper, no. 14, 30 mm, gap 60 mm | 93.7 | 126.4 | 133.4 | on the damper, no. 15, 15 mm, gap 60 mm | -93.6 | -113.5 |
| lancia-delta-s4-1986 | rear | on the damper, no. 16, 50 mm, gap 90 mm | 101.9 | 141.7 | 150.3 | on the damper, no. 15, 15 mm, gap 100 mm | -114.1 | -128.9 |
| lancia-delta-s4-evo2-italtecnica-2021 | front | on the damper, no. 14, 30 mm, gap 60 mm | 93.7 | 126.4 | 133.4 | on the damper, no. 15, 15 mm, gap 60 mm | -93.6 | -113.5 |
| lancia-delta-s4-evo2-italtecnica-2021 | rear | on the damper, no. 16, 50 mm, gap 90 mm | 101.9 | 141.7 | 150.3 | on the damper, no. 15, 15 mm, gap 100 mm | -114.1 | -128.9 |
| lancia-fulvia-coupe-hf-1970 | front | own points, no. 24, 85 mm | 36.7 | 102.4 | 117.2 | on the damper, no. 06, 10 mm, gap 56 mm | -89.1 | -101.8 |
| lancia-fulvia-coupe-hf-1970 | rear | own points, no. 25, 95 mm | 60.3 | 127.7 | 142.2 | a strap, no. 06, 10 mm, gap 455 mm | -83.3 | -104.7 |
| lancia-stratos | front | on the damper, no. 17, 30 mm, gap 15 mm | 25.6 | 60.0 | 67.2 | on the damper, no. 08, 10 mm, gap 50 mm | -93.3 | -110.9 |
| lancia-stratos | rear | on the damper, no. 18, 70 mm, gap 55 mm | 55.8 | 102.6 | 112.3 | on the damper, no. 08, 10 mm, gap 80 mm | -86.3 | -95.7 |
| mini-cooper-s-1964 | front | own points, no. 00, 44 mm | 22.2 | 64.7 | 73.8 | own points, no. 01, 10 mm | -51.2 | -94.3 |
| mini-cooper-s-1964 | rear | own points, no. 00, 44 mm | 52.0 | 113.7 | 126.9 | on the damper, no. 02, 10 mm, gap 55 mm | -55.0 | -63.5 |
| peugeot-206-wrc-1999 | front | on the damper, no. 11, 50 mm, gap 40 mm | 42.8 | 79.1 | 86.7 | on the damper, no. 08, 10 mm, gap 120 mm | -135.4 | -145.4 |
| peugeot-206-wrc-1999 | rear | on the damper, no. 11, 50 mm, gap 50 mm | 53.6 | 89.5 | 97.1 | on the damper, no. 08, 10 mm, gap 110 mm | -126.3 | -136.5 |
| peugeot-208-rally4 | front | on the damper, no. 12, 55 mm, gap 110 mm | 109.2 | 144.0 | 151.3 | on the damper, no. 08, 10 mm, gap 95 mm | -103.4 | -113.0 |
| peugeot-208-rally4 | rear | on the damper, no. 13, 65 mm, gap 120 mm | 128.9 | 178.0 | 188.5 | on the damper, no. 08, 10 mm, gap 85 mm | -90.9 | -100.0 |
| peugeot-306-ii-maxi-1997 | front | on the damper, no. 12, 55 mm, gap 110 mm | 109.2 | 144.0 | 151.3 | on the damper, no. 08, 10 mm, gap 95 mm | -103.4 | -113.0 |
| peugeot-306-ii-maxi-1997 | rear | on the damper, no. 13, 65 mm, gap 120 mm | 128.9 | 178.0 | 188.5 | on the damper, no. 08, 10 mm, gap 85 mm | -90.9 | -100.0 |
| skoda-fabia-rs-rally2-2022 | front | on the damper, no. 12, 55 mm, gap 35 mm | 36.0 | 74.2 | 82.1 | on the damper, no. 08, 10 mm, gap 156 mm | -174.2 | -184.2 |
| skoda-fabia-rs-rally2-2022 | rear | on the damper, no. 13, 65 mm, gap 45 mm | 46.6 | 91.8 | 101.2 | on the damper, no. 08, 10 mm, gap 142 mm | -157.2 | -167.0 |
| subaru-impreza-555-s3-1993 | front | on the damper, no. 11, 50 mm, gap 60 mm | 61.2 | 94.3 | 101.1 | on the damper, no. 08, 10 mm, gap 120 mm | -136.7 | -147.0 |
| subaru-impreza-555-s3-1993 | rear | on the damper, no. 21, 75 mm, gap 70 mm | 70.5 | 119.2 | 129.1 | on the damper, no. 20, 55 mm, gap 90 mm | -97.7 | -150.7 |
| volkswagen-polo-gti-r5-2018 | front | on the damper, no. 11, 50 mm, gap 60 mm | 61.2 | 94.3 | 101.1 | on the damper, no. 08, 10 mm, gap 120 mm | -136.7 | -147.0 |
| volkswagen-polo-gti-r5-2018 | rear | on the damper, no. 21, 75 mm, gap 70 mm | 70.5 | 119.2 | 129.1 | on the damper, no. 20, 55 mm, gap 90 mm | -97.7 | -150.7 |

### Body

The Blueprint's pitch turn (`graphic_pitch_rotation`, 0 where the Blueprint has none), whether the
Blueprint has ride pickup points (kept in the data, unused), whether the gearbox is drawn, the
engine's place, and the body mesh's ends, half width and board half width (m, in the body's
frame). The floor's five lanes are in each car's `body.underside.profile`; `git diff` on that
block after a rebuild is the check that no body mesh or placement changed.

| Page | Graphic pitch ° | Ride pickup points | Gearbox point | Engine place | Rear end / front end m | Half width m | Board half width m |
|---|---|---|---|---|---|---|---|
| alfa-romeo-gta-1300-junior-1972 | 0 | yes | yes | front | -2.111 / 1.9263 | 0.846 | 0.553 |
| alpine-a110-1-8-1973 | -0.15 | yes | yes | rear | -1.6925 / 2.1523 | 0.7892 | 0.53 |
| audi-quattro-gr4-1981 | 0.1 | no | yes | front | -2.488 / 2.0018 | 0.8608 | 0.626 |
| citroen-xsara-wrc-2003 | 0 | yes | yes | front | -2.2346 / 1.9657 | 0.887 | 0.725 |
| fiat-124-abarth-rally-16v-1974 | -0.35 | no | yes | front | -2.2584 / 1.7428 | 0.8628 | 0.6245 |
| fiat-131-abarth-1976 | 0 | yes | yes | front | -2.3676 / 1.8169 | 0.9019 | 0.554 |
| hyundai-i20-rally2-2021 | 0 | no | no | front | -2.0752 / 1.9653 | 0.9068 | 0.7175 |
| lancia-037-evoluzione-2-1984 | 0 | no | yes | mid | -1.6684 / 2.4166 | 0.9298 | 0.612 |
| lancia-delta-integrale-evoluzione-1992 | 0 | no | yes | front | -2.2058 / 1.8379 | 0.8768 | 0.682 |
| lancia-delta-s4-1986 | 1 | no | yes | mid | -1.8415 / 2.2495 | 0.904 | 0.603 |
| lancia-delta-s4-evo2-italtecnica-2021 | 1 | no | yes | mid | -1.8843 / 2.2495 | 0.904 | 0.603 |
| lancia-fulvia-coupe-hf-1970 | -0.25 | no | yes | front | -2.3185 / 1.626 | 0.7903 | 0.5925 |
| lancia-stratos | 0 | yes | yes | mid | -1.6528 / 2.202 | 0.9396 | 0.566 |
| mini-cooper-s-1964 | 0 | no | yes | front | -1.8129 / 1.3494 | 0.7043 | 0.549 |
| peugeot-206-wrc-1999 | 0.05 | yes | yes | front | -2.0999 / 1.9157 | 0.8906 | 0.6895 |
| peugeot-208-rally4 | 0 | yes | yes | front | -2.121 / 2.0595 | 0.8624 | 0.68 |
| peugeot-306-ii-maxi-1997 | 0 | yes | no | front | -2.3018 / 1.7258 | 0.8965 | 0.7255 |
| skoda-fabia-rs-rally2-2022 | 0 | yes | yes | front | -2.1876 / 1.9207 | 0.9088 | 0.7125 |
| subaru-impreza-555-s3-1993 | 0 | no | yes | front | -2.4722 / 1.9203 | 0.8586 | 0.6325 |
| volkswagen-polo-gti-r5-2018 | 0.05 | yes | yes | front | -2.1649 / 1.9016 | 0.9162 | 0.7395 |

## Typed in by hand

Everything below was read or measured once and typed into the code. A rebuild does not refresh
it, and the tests pass with the old value. Go through every row after a game update.

### The site

| What | Where | It is wrong when | How to check |
|---|---|---|---|
| The class defaults of the exe (bump stop, tyre, damper knee, brakes, fuel density) | `js/game/gameData.js` (`BUMPSTOP_DEFAULTS`, `TYRE_DEFAULTS`, `DAMPER_KNEE_DEFAULT`), `tools/build_setups_data.py` (`BRAKES_DEFAULTS`), `tools/body_mesh.py` (`TYRE_WIDTH_DEFAULT`, a second copy of the tyre's width) | a constructor in the exe changes | "Class defaults" above |
| The bump stop's shares 0.7 and 0.85, the 2e7 N/m in place of the rigid contact, the packer's 500,000 N/m | `js/setups/derived.js` (`FULL_AT`, `HARD_AT`, `HARD_RATE`, `springForce`) | the suspension code changes | "The bump stop's 70 % point" |
| The running weight: 230.7 kg, and for 19 cars the measured extra weight, front share, `springExtraN`, `settleSeconds`, `contactTrack` | `derived.js` (`CREW_KG`); `tools/build_setups_game.mjs` (`RUNNING`) | a car's mass, fuel, crew or weight split changes | "The cars, one by one" → "Identity and weight"; Drive, `fit.mjs` lines 2 and 3 on the car |
| The `carModel` each page accepts | `tools/build_setups_game.mjs` (`REPLAY`) → `setups-data/replay-cars.json` | the game renames a car in its live data | `session.py` prints `carModel`; on the page a run of that car is refused as another car's |
| The offsets of the live data: 22 physics fields, 800 bytes, the names at bytes 68 and 134 of the static page, the clock at byte 12 of the graphics page | `js/setups/telemetry.js` (`FIELDS`, `PACKET_BYTES`, `staticNames`, `GRAPHICS_CLOCK_AT`) and the app's `internal/telemetry` | the game's memory layout changes | Drive: `session.py`, `fit.mjs` |
| What the recorded numbers mean, as thresholds: air 0.03 s, a hit 0.25 of the weight, a cut at 5 m, a clock step within 0.25 s, a final time held 1 s, a standstill under 0.5 km/h read over its last 2 s, gear 0 = reverse | `telemetry.js` (`AIR_S`, `HIT_SHARE`, `JOIN_M`, `STAGE_HOLD_S`, `STAGE_DONE_S`, `gearText`), `js/setups/replay.js` (`STILL_KMH`, `SETTLED_S`) | the game changes a unit, a sign, a rate or what it sends in a pause | Drive; "The marks, the bump light and the body hits"; "What the dashboard shows" |
| Twelve property tables by their address in the exe | `research/game-files/gen_schemas.py`, `decode_car.py`, `tools/build_setups_data.py` (`SKELETAL_COMPONENT`) | every new build of the exe | Rebuild step 2 (it fails first, by design) |
| Two layouts corrected by hand | `gen_schemas.py` (`SYNTHETIC`: the tyre's `CombinedData`), `gameData.js` (`SCHEMA_FIXES`: the location's surfaces) | the game fixes or changes those structs | Rebuild step 3: every tyre and `DT_TracksLocations` decode to their last byte |
| Property numbers of the engine's own classes | `tools/build_setups_data.py` (`RELATIVE` 235 to 237, checked against the schema by the build), `tools/body_mesh.py` (`SCS_NODE`, and `SKELETAL_MESH_PROPS` 69 and 70, **not** checked against `reflect.json`) | the engine version of the game changes | Rebuild step 3; if the body meshes stop decoding, compare these numbers with the new `reflect.json` first |
| Seven components with an offset of their own, allowed by name | `tools/body_mesh.py` (`KNOWN_COMPONENT_OFFSETS`) | a car's Blueprint changes | Rebuild step 3 stops on any other, or on one of these changed |
| The build's sanity ranges: a car 3.0 to 4.7 m long and 0.65 to 1.0 m wide each side, the floor's height, a track of 0.9 to 2.2 m, tyres 0.08 to 0.4 m wide, an engine of 500 to 5000 cm³, the driver's eyes, the collision boxes | `tools/body_mesh.py` (`check_underside`), `tools/build_setups_data.py` | a new car is outside them | The build stops and names the value. Look at the car before widening a range |
| The tyre and setup lists: ten compounds and their labels, the default compound of each surface, the brake pads' three grades, camber's step 0.1, the order of the sections | `tools/build_setups_data.py` (`COMPOUND_LABELS`, `DEFAULT_COMPOUND`, `PADS`, `STEP_FALLBACK`, `SECTION_ORDER`) | the game adds a compound, a surface or a section | "When an update adds or removes something" |
| The save file: its path and name, the name's 15 characters, the four settings the page does not edit and their values | `js/setups/page.js` (`SAVES_PATH`, `SAVE_FILE`, `SAVE_NAME_MAX`), `js/setups/savefile.js` (`UNEDITED`) | the save's layout or the setup screen changes | "Setup data and the save file's contents"; "In the game, by hand" |
| The keys of the game's own texts | `tools/game-label-keys.json` | the game renames a text key or adds a label | Rebuild step 4 names it |
| Fallbacks for data that is missing: tyre pressure 25 psi, tyre damping 450 N·s/m, the body's inertia 900 and 250 kg·m², a hub of 30 kg | `js/setups/page.js`, `js/setups/replay.js`, `js/setups/dynamics.js` | never wrong, but they hide a hole: with them a car with missing data still draws | After a rebuild every car's `.game.json` must have `inertia`, hub masses and, for each compound, stiffness, damping and an ideal pressure |
| The share-link keys of the settings | `js/setups/sharelink.js` | a setting is added: it has no key | "When an update adds or removes something" |
| The test fixtures: recordings of 0.7 | `test/fixtures/replay-*.bin` | the game's packets change; the tests still pass on the old packets | Drive first; cut new fixtures only then (`tools/make_replay_fixture.mjs`) |

### The readers and templates in `tools/` (read by the builds)

| What | It feeds | It is wrong when |
|---|---|---|
| The lists of cars: the car's save id, its catalog entry, its gearing assets (gear set name, `DT_Wheels` row, car asset), its torque curve folder | Every build here: `tools/build_setups_data.py` takes its cars, asset names and Blueprint names from them (one Blueprint name is corrected here, the i20's: `CAR_BLUEPRINTS`) | a car is added, or an asset is renamed |
| The car templates: torque curve, car name, drivetrain code, ratio steps | The gearing export | the templates were not refreshed after the update |
| The `GAME_VERSION` file | `gameVersion` in `setups-data/` | it was not written again from the new install |
| The setting's units (`N/m`, `Ns/m`, `m`, `°`, `psi`, `Nm`, `MPa`, `mm`, `m/s`), typed by hand | The unit beside each setting on the Setups tab; the page converts nothing | the game changes a setting's unit, or adds a setting |
| `calibration.json`: the speed runs, the fit, each car's rev limit of the files | The rolling factor 0.9812; the tests that hold the page to the runs | a car's gearing or rev limit changes |
| The averaged-axle cars, the order of the five drivetrain ratios, the five surfaces (typed in four files), the rolling factor (three files) | The gearing export and page | see "The Gearing pages and the power and torque curves" |

### The companion app's own numbers

| What | Where | It is wrong when |
|---|---|---|
| `acr.exe`; the three memory names; 800, 200 and 42 bytes; an empty packet is bytes 4 to 799 all zero; 334 records a second for the ring's size | `internal/game`, `internal/telemetry/recorder.go` | the game's live data changes |
| The save's folder and name; a save starts with `GVAS` and holds the text `CarSetupsSaveGameData`; at most 16 MiB | `internal/game`, `internal/bridge/store.go` | the save file changes |
| The stand-in game for the app's tests: pages of 4096 bytes, the names at bytes 68 and 134, the clock at byte 12, 3 ms a packet, and its two recordings of 0.7 | `tools/fakegame` | with any of the above: the app's tests keep passing on the old layout |

## When an update adds or removes something

### A new car

1. **The readers in `tools/` first.** Add the car to their four lists (the save ids, the catalog's car
   map, the gearing assets, the torque curves' car map), make its template (the car's name is
   typed from the game's car screen), then run the three commands under the README's "Updating after a game patch". Without the lists no build here
   sees the car, and none of them reports a car it does not know.
2. **The gearing export** (`export_car_data.py --all`): the car must appear in `data/index.json`
   and get its folder. It needs an entry in `tools/setup-studio/drivetrain_notes.json` (a test holds
   the notes to exactly the list of cars). A car driven through a centre differential needs speed
   runs before its speeds can be trusted (`AVERAGED_AXLE_CARS`).
3. **The Setups data** (`tools/build_setups_data.py`, then `tools/build_setups_game.mjs`). Expect
   the build to stop: a Blueprint not named `BC_<car asset>` (`CAR_BLUEPRINTS`), a Blueprint laid
   out another way, a body mesh or a component placed in a new way, a size outside the sanity
   ranges. Each stop names what it found. Read `FINDINGS.md` on that part before changing a rule.
4. **The suspension.** `test/setupsAllCars.test.js` must solve the new car's geometry. Look for
   what no car had on 0.7: a new joint type, a front live axle, a stop on the spring, a helper
   spring or a packer in use, a rod length.
5. **Its texts**: Rebuild step 4 names every label without a key.
6. **The replay stays off for the car** until one recording of it passes: the untouched Tarmac
   default, 35 seconds standing at the start, then a run; `fit.mjs` lines 2 to 5. Then type in
   its `carModel` (`REPLAY`) and its measured weight and front share (`RUNNING`), run
   `node tools/build_setups_game.mjs`, and cut its standstill fixture
   (`tools/make_replay_fixture.mjs`).
7. **The fixed counts in the tests** (20 cars in `test/gearing.test.js` and
   `test/sitemap.test.js`) and a row in each table of "The cars, one by one" and of "Cars measured
   in the running game".

### A new stage, location or surface

- The stages and their surfaces come from the game's tables with the Setups rebuild
  (`setups-data/<slug>.game.json`, the same list in every car's file).
- The stage's and the location's names need keys in `tools/game-label-keys.json` (Rebuild step 4
  names them).
- Drive the stage once and load the run: the page finds the stage by its name in the `track`
  text the game sends, which is the game's own name for the road and not always the menu's title.
  A run with no stage, or a setup with no surface, means that text no longer holds the name.
- A new surface also needs: a default compound (`DEFAULT_COMPOUND`), the gearing pages' list of
  surfaces (typed in four files) and a tyre for it in `DT_Wheels`.

### A new tyre compound

`COMPOUND_LABELS` in `tools/build_setups_data.py`, its `COMPOUND_*` text key, and its tyre data
(`car.compounds` must have its radius, width, stiffness, pressure gain and damping, and `grip.limitAngle` and `grip.limitRatio`). Then
`fit.mjs` lines 6 and 7 on a run with that tyre.

### A new setting on the setup screen

- It reaches `setups-data/<slug>.json` by itself when the car's setup asset gives it a range.
- It needs by hand: its unit (`tools/car-catalog/mapping.py`), its text key, a share-link key
  (`js/setups/sharelink.js`), and a place among the sections.
- Save a setup in the game and open the file on the page (`?dev`): every key must be known
  (`js/setups/savefile.js`).
- If it changes what the model works out (a spring, a stop, a damper, a weight), the model does
  not use it until someone builds that in. On 0.7 the dampers' knee speed (`BumpTransition`,
  `ReboundTransition`) on the Fiat 131 Abarth, the Lancia Delta Integrale and the Subaru Impreza
  was such a setting; it is built in now (`setupKnees` in `js/setups/given.js`).

### The demo runs after an update

The site can ship demo runs (`demo-runs/`, kept with `tools/demo_runs.mjs`; the README's
"Demo runs" section has the commands). A demo is a run recorded on the game version of its
day, and it is replayed with the car data of today. After an update:

- `node tools/demo_runs.mjs check` (also run by `npm test`): every file still opens and its car
  model is still one the site replays. A car model the update renamed fails here.
- Open each demo on the page. The stage's name must show (the `track` text of the file must still
  be a stage the game data knows), and the marks must still sit where they sat: a changed spring,
  stop or geometry of that car moves the marks of an old run, and the run then shows a car
  the game no longer has.
- When the car's data changed, record the demo again on the new version and replace it
  (`add` with the same id keeps its place in the list).

### Something removed

- A car that fails in the gearing export is left out and its files are deleted, so a commit with
  `git add -A` takes it off the site. Read the export's last lines before committing.
- A text key the game no longer has: Rebuild step 4 reports it as an error.

## In the game, by hand

Ten minutes, with the new version, after the rebuild:

1. On a car's setup screen press the brake bias arrow once: it moves by 0.5 %.
2. Type a long name in the save box of a setup: it stops at 15 characters.
3. Save a setup, on a stage with two surfaces if possible. Close the game. Open the save file on
   the page (`node tools/devserver.mjs`, `?dev`): every key is known, the setup has a surface.
4. Compare one default setup with its setup screen, value by value (the Stratos's Gravel default).
5. With the game closed, save a setup from the page through the app, start the game: the setup is
   in the game's list. With the game running, the app refuses to save.
6. The Stratos on gear set 1, top gear, stock final drive, dry tarmac: 214 km/h.
7. The car screen of every car whose curve changed: peak power and torque against the page.
8. Only when the patch notes name the suspension: front Toe at +0.001 and at −0.001 on a
   standstill each; the front wheels turn towards each other for the positive value.

## The companion app

### The save file

Measured on 0.7; the app's saving leans on each line:

- The player's setups are in `%LOCALAPPDATA%\acr\Saved\SaveGames\CarSetupsDataSaveSlot.sav`,
  whatever folder the game is installed in.
- The game reads the file only when it starts. It does not lock it and does not write it on exit.
- When a setup is saved inside the game, the game writes its whole in-memory list over the file,
  so a setup added to the file while the game runs is lost. That is why the app refuses to save
  while `acr.exe` runs.

To check after an update: with the game closed, save a setup from the page through the app, start
the game, and see the setup in the list; then, with the game running, confirm that the app refuses.

### What else the app takes for true (app 0.3.0)

- **Finding the game**: a process named `acr.exe` (any letter case), asked every 2 seconds. The
  app reads neither the install folder nor the game's version.
- **The memory**: the physics and the static page must both open, or nothing is recorded (it tries
  again every 2 seconds). The graphics page may be missing: the records then carry no stage clock.
  It maps 800, 200 and 42 bytes and never more.
- **A record** is the time on the app's own clock (microseconds), then the 800 bytes; the 42
  graphics bytes follow when the page asks for them.
- **A new stretch** starts when the packet number does not go up, after an empty packet, after one
  second without a packet, and when the memory was opened again.
- **The static page** is copied at each record until the copy is not all zero, then kept. If an
  update wrote some other byte of those 200 before the names, the names would be kept empty.
- **The ring** is sized at 334 records a second: 25 minutes by default, 15 to 60 by the setting.
  Its length in time holds only while the game sends about 333 packets a second.
- **The save**: the file is accepted when it starts with `GVAS`, holds the text
  `CarSetupsSaveGameData` and is at most 16 MiB. The app does not read it further: the page
  builds it. Before each write the app keeps a copy in its own backups folder.

### What to check, in order

1. **The game is found.** Start the game; the app's tray menu says "Game: running" within a few
   seconds. If not, the process has another name.
2. **The memory opens.** Start a stage and drive 10 seconds, then read the app's log (the tray
   menu opens it): `the game's data appeared`. `could not open the game's data` means a name
   changed; `recording without it` about the graphics page means only the stage clock is lost.
3. **The packets are counted.** On the Setups tab, connect and open the list of runs: a
   20-second run is one run of about 6,600 records. Far from 333 a second means the rate
   changed.
4. **Pause, restart, menu.** Drive, pause 10 seconds, drive on; restart the stage; leave to the
   menu; start another stage. The list has one run for each start and the pause is inside one
   run. Many tiny runs mean an empty packet is no longer all zero. The result screen and the
   game's own replay add no records.
5. **The names.** Each run in the list shows its stage and its car.
6. **The stage clock.** Finish a short stage: the run's stage time is the game's result time.
7. **Saving**: step 5 of "In the game, by hand".

If any of 1 to 6 fails, the app's own tests will not show it: they run against a stand-in for the
game that was written from 0.7 (`tools/fakegame`). Change the stand-in together with the app.

## Where the checks are thin

Known holes in the tools, so that a clean run is not read as more than it is:

- `fit.mjs` checks the springs, the weight, the heights, the angles, the steering and the tyre.
  It prints nothing about `accG`, `gear`, `rpms`, the pedals, the marks, the body hits, the stage
  clock or the cutting of runs. Those are looked at on the page.
- `session.py` prints the stage clock only on a line where the car, the track or the graphics
  status changes, so it does not show the clock running or holding.
- The tests for the marks, the body hits, the stage clock and the cutting of runs work on
  made-up records, and the fixtures hold no graphics bytes. They hold the page to its own rules,
  not to the game.
- The standstill recordings of 18 cars are of one surface (their Tarmac default); only the Stratos
  and the Skoda were recorded on two.
- No script checks that the torque curve, the rev limit, the steering lock or the tyre radius are
  still read from the right place: they are found by shape. The checks are the game's car screen
  and one top speed.
- The research scripts in `game-files/` carry the folders of the PC they were written on. The
  build tools look for the game in the default Steam folder and take `--paks` for another.
- Nothing compares the templates' game version with the installed game before the gearing export.

## Version log

| Game version | Date | Who checked what |
|---|---|---|
| 0.7 | 2026-11-28 to 2026-12-07 | Everything in this file. Files and code: read between 2026-11-28 and 2026-12-01; the rebuild steps run again on 2026-12-07 (schemas identical). Running game: two recordings of the Stratos on 2026-12-06 and 2026-12-07 (gravel default on Greece Loutraki; the session with pause, restart, menu, a finished tarmac stage and the game's replay). |
| 0.7 | 2026-12-08 | One recording of five cars on their Tarmac default (an Alsace stage): the Fiat 131 Abarth and the Mini Cooper S pass `fit.mjs` lines 2 to 5 (fits by 2 mm and 1.7 mm) and get their running weight and front share; the Alpine A110, the Alfa Romeo GTA and the Lancia Fulvia do not pass yet (they pass since the last row). |
| 0.7 | 2026-12-08 | One more recording: four cars on their Tarmac default (an Alsace stage), the Peugeot 306 Maxi (two starts), the Peugeot 208 Rally4, the Lancia 037 and the Fiat 124 Abarth. It checked `fit.mjs` lines 2 to 5 for them (the setup check fits by 0.3 mm and 2.5 mm, 0.4 mm, 0.6 mm and 0.7 mm), each car's running weight and front share, and its rest at the design position on the Tarmac default. |
| 0.7 | 2026-12-08 | The same recording continued: five more cars on their Tarmac default (an Alsace stage), the Lancia Delta S4, the Audi Quattro, the Lancia Delta Integrale, the Subaru Impreza and the Citroën Xsara WRC. It checked `fit.mjs` lines 2 to 5 for them (the setup check fits by 1.1 mm, 0.2 mm, 0.5 mm, 0.2 mm and 0.8 mm), each car's running weight and front share, and its rest at the design position on the Tarmac default. |
| 0.7 | 2026-12-08 | The same recording continued: the last four cars on their Tarmac default (an Alsace stage), the Lancia Delta S4 Evo2, the Hyundai i20 Rally2, the Peugeot 206 WRC and the VW Polo R5, and the Lancia Fulvia a second time. It checked `fit.mjs` lines 2 to 5 for the four (the setup check fits by 1.2 mm, 0.4 mm, 0.2 mm and 0.4 mm), each car's running weight and front share, its rest at the design position on the Tarmac default, and that the game sends the same `carModel` for both Delta S4s. The Fulvia, standing 35 seconds, came to rest after about 20 and still does not pass (off by 7.4 mm; it passes since the last row). |
| 0.7 | 2026-12-08 | One recording of the Skoda Fabia RS Rally2: gravel default on Greece Loutraki, tarmac default on an Alsace stage. It checked `fit.mjs` lines 2 to 5 for that car (the setup check fits by 0.8 mm on gravel and 0.3 mm on tarmac once the anti-roll bars are counted), the anti-roll bar's static force, the car's running weight and front share, and its rest at the design position on the Tarmac default. |
| 0.7 | 2026-12-08 | No new recording: the recordings of 2026-12-08 read again for the Alfa Romeo GTA, the Lancia Fulvia (second run) and the Alpine A110. The setup check now reads the settled end of a standstill (`fit.mjs` line 3 on 15 of the 17 other cars, the ones recorded on that day, stays "fits" and gets worse on one car only, by 0.1 mm; line 4 does not move; the Stratos and the Skoda Fabia RS Rally2 are held by their test fixtures, whose numbers stay). A live axle's own body is counted; measured numbers for the three cars (running weight, `springExtraN`, `settleSeconds`, the Alpine's `contactTrack`). All three pass `fit.mjs` lines 2 to 5 and offer the replay: all 20 cars do. |
| 0.7 | 2026-12-10 | The game's own texts, from the install of version 0.7.0.109370: the pak and the string tables read, every key of `tools/game-label-keys.json` found in English and in Spanish, `lang/es.game.json` written; the locations read from `DT_TracksLocations` give the same stages as before. |
| 0.7 | 2026-12-13 | No new measurement. This file read against the code of the site and of the companion app 0.3.0. Added: the order of work, the Gearing pages and the power and torque curves, the cars one by one, everything typed in by hand, what to do when an update adds something, the checks done in the game by hand, the app's own rules and checks, where the checks are thin; the bump stop's 70 % point, the marks, the body hits and the dashboard's fields. Corrected: the app's ring, the cutting of runs, what `session.py` shows of the stage clock, the packer, the bump stop's row, where the tyre's code is, the game version file, the order of the rebuild. |
