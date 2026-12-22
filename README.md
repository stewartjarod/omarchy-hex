# Hex dot wave

![The dot wave ringing a window while Hex dictates, then the transcript landing](docs/dot-wave.gif)

While [Hex](https://github.com/anomalyco/hex) is dictating, the window it will type into gets a ring of
Braille-grid dots that waves with your voice, so you always know where the text will land. The ring
follows focus, fades into a soft pulse while Hex transcribes, and disappears once the text is pasted.

Requires Omarchy 4.0.4 or newer (`OMARCHY_MIN_VERSION`).

## Requirements

- [Hex](https://anoma.ly/hex/) for Linux, with `hex` on your `PATH`.
- `bin/hex-fx` (in the plugin folder), bound to your dictation keys in place of `hex dictation …`: it
  runs the Hex command and tells this plugin to show or hide the ring. `jq` is used to read `hex status`.
- Hyprland (the ring finds the focused window through it).

## Bind your dictation keys

After enabling the plugin, point your binds at the wrapper, for example in `~/.config/hypr/bindings.lua`:

```lua
local fx = os.getenv("HOME") .. "/.config/omarchy/plugins/stewartjarod.hex/bin/hex-fx"
o.bind("F9", "Start dictation", fx .. " start")
o.bind("F9", "Stop dictation", fx .. " stop", { release = true })
o.bind("SUPER + CTRL + X", "Toggle dictation", fx .. " toggle")
```

`hex-fx press` and `hex-fx release` give a hold-to-talk key that a quick tap turns into a toggle.
Dictation never depends on the plugin: if the shell is not running, Hex still dictates.

## Install

```sh
omarchy plugin add https://github.com/stewartjarod/omarchy-hex.git --enable
```


## Remove

```sh
omarchy plugin remove stewartjarod.hex
```


## Where things are stored

| What | Where | Notes |
|---|---|---|
| Hold-or-tap marker | `$XDG_RUNTIME_DIR/hex-fx.press` | Written by `hex-fx press`, removed on release; gone at logout. |

If `$XDG_RUNTIME_DIR` is unset, missing or not owned by you, no marker is written anywhere. Dictation still
works, but a hold acts like a tap: releasing the key does not stop it, the next press does.

## Privacy

The plugin reads `hex status` (whether Hex is dictating), the default microphone's level from PipeWire
(to move the dots) and the focused window's position from Hyprland (to place the ring). Nothing is
recorded, stored or sent anywhere, and the plugin makes no network requests. It keeps no credentials
and writes only the marker file listed above.

## Development

```sh
tests/run-all.sh        # lint, theme + token checks, unit tests (no desktop needed)
tests/smoke.sh          # live check against the running shell
scripts/release.sh      # cut a release from Conventional Commits
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).
