# Campaign visual checks

Build both maps and run Vite. These scripts use Playwright against the local development client. Set `IRONFRONTS_BROWSER` to an installed Chromium binary if needed. No game login is required for these fixtures.

```sh
export IRONFRONTS_ORIGIN=http://127.0.0.1:5173
node scripts/qa/campaign/capture.mjs artifacts/shots world high region street sunset
IRONFRONTS_CANVAS=1 node scripts/qa/campaign/capture.mjs artifacts/flat europe low city coast
node scripts/qa/campaign/catalogue.mjs
node scripts/qa/campaign/controls.mjs
npm run check:flight-clearance
npm run check:harbor-clearance
```

To compare a fresh build with the same campaign before visual changes, run
`node scripts/qa/campaign/verify-world.mjs /path/to/old/public`. The script checks
all campaign files at the root of each map package, including the movement
graph, and compares diagnostic reports without their build timers. Only
presentation assets under `hydrology/` should change.

## Movement

Use `IRONFRONTS_REEL=1` to send a sequence of disclosed snapshots to the game presenter. Each take uses one session, a camera path and a continuous clock. The presenter receives updates ten times per second. Between updates the actual game interpolates the actors, attachment poses, shadows, wakes, camera and effects. The inputs describe illustrative client projections. They do not measure server performance or constitute a recorded match.

```sh
export IRONFRONTS_REEL=1 IRONFRONTS_WIDTH=1024
# Sample once per second. Omit the take names to run all ten.
IRONFRONTS_STRIDE=24 node scripts/qa/campaign/capture.mjs artifacts/check world high bridge embark unload
# Record a full run. Each take goes into its own directory.
node scripts/qa/campaign/capture.mjs artifacts/motion world high
ffmpeg -framerate 24 -i artifacts/motion/embark/%05d.jpg -c:v libx264 -crf 19 -pix_fmt yuv420p -movflags +faststart artifacts/embark.mp4
```

The [take list](timeline.mjs) covers a continuous zoom to a bridge, an urban column, boarding, a loaded convoy, unloading, takeoff, an exchange, retreat, landing and a turn at sea. `IRONFRONTS_FPS` defaults to 24. A larger `IRONFRONTS_STRIDE` skips drawing intermediate frames but still advances their camera and presentation state. `shots.json` includes the camera coordinates, design IDs, draw times, triangle totals and errors. Frame output is deterministic in game time even when software rendering takes seconds per frame. Use a separate real-time benchmark for frame rates.
