# Assets for Paseo

A [Paseo](https://paseo.sh) plugin that keeps a versioned library of the files your agents produce: images, video, audio, docs and code, grouped by thread of work.

- Agents get `save_asset` and `list_assets` tools. Each save snapshots the file as a new version.
- An **Assets** tab in the workspace's right-hand panel shows a card grid with search, type filters and workspace, project or everything scopes.
- Clicking a card opens a viewer with a preview, playback for video and audio, and the full version history.

## Install

From the [Paseo plugin registry](https://paseo.sh/plugins):

```bash
paseo plugin add tomyang1993/assets
```

Or straight from GitHub:

```bash
paseo plugin add git:TomYang1993/paseo-assets
```

Plugins must be enabled on the daemon (Settings > Plugins). Requires Paseo 0.20.3 or later. Optional: `ffmpeg` on the daemon path for video thumbnails.

## Data

Copies are stored in `~/.paseo/plugin-data/assets/` (or `$PASEO_HOME/plugin-data/assets/`). Nothing is uploaded anywhere by the plugin.

## Develop

```bash
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"
paseo plugin reload assets
```

## License

MIT
