# Plotted

A browser geography-guessing game. Each round drops you somewhere on Earth; you pin where you think you are.

Run: `python3 -m http.server 8765 --bind 127.0.0.1`, then open http://localhost:8765.
Bind to localhost: the folder holds `config.local.js` with API keys.

Start at login (macOS): copy `launchd/com.plotted.server.plist` to `~/Library/LaunchAgents/`, then
`launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.plotted.server.plist`.
Stop it with `launchctl bootout gui/$(id -u)/com.plotted.server`.

## Imagery sources

| Source | Key | Notes |
|---|---|---|
| Wikimedia photos | none | Geotagged Commons photos, filtered to outdoor scenes. Flat photos. |
| Panoramax | none | Open-source street imagery, many 360° panoramas. Densest in Europe. |
| Google Street View | Maps JavaScript API key | Best coverage. Billing account required; 5 000 free panorama loads/month. |
| Mapillary | free client token | Crowd-sourced street imagery, worldwide. |

Add keys with **API keys** on the setup screen. They stay in the browser's local storage.
Or put defaults in a git-ignored `config.local.js`: `export default { keys: { google: "…", mapillary: "…" } };`
Pick several sources to mix them: each round uses one at random, and a failing source drops out.

To add a source, write a module in `js/sources/` (the interface is documented in `js/sources/index.js`) and add it to `SOURCES`.

## Game setup

The setup screen sets sources, region, rounds, time per round and movement (Moving, No move, NMPZ).
The last setup is remembered. **Copy setup link** makes a URL like
`?sources=panoramax,wikimedia&region=europe&rounds=5&time=60&move=nmpz` that opens with that setup.

Keys: `Space`/`Enter` guess or next, `+`/`-`/`0` zoom and reset, `S` skip, `M` keep the map open.
