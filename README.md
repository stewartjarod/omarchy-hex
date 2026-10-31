# Hex dot wave

While [Hex](https://github.com/anomalyco/hex) is dictating, the window it will type into gets a ring of
Braille-grid dots that waves with your voice, so you always know where the text will land. The ring
follows focus, fades into a soft pulse while Hex transcribes, and disappears once the text is pasted.

Requires Omarchy 4.0.4 or newer (`OMARCHY_MIN_VERSION`).

## Requirements

- [Hex](https://anoma.ly/hex/) for Linux, with `hex` on your `PATH`.
- `bin/hex-fx` from this repo, bound to your dictation keys in place of `hex dictation …`: it runs
  the Hex command and tells this plugin to show or hide the ring.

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
| Plugin state | `~/.local/state/hex/` | Created mode 0700, files 0600. Nothing is stored in the plugin directory. |

## Privacy

State what the plugin reads, what leaves the machine and where it goes, and that credentials are never
written to files, command lines or logs. (The marketplace reviews this; keep it accurate.)

## Development

```sh
tests/run-all.sh        # lint, theme + token checks, unit tests (no desktop needed)
tests/smoke.sh          # live check against the running shell
scripts/release.sh      # cut a release from Conventional Commits
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## Before you publish (delete this list when done)

- [x] Replace the example widget, setting and `ExampleModel.js`
- [ ] Add a `preview.png` screenshot (use sample data; it shows your desktop otherwise)
- [ ] Check it under a light AND a dark theme, and a square and a rounded one
- [ ] Fill `barWidget.category` and `description` in `manifest.json`
- [ ] `tests/fetch-marketplace.sh`, then `tests/run-all.sh`: aim for marketplace outcome `passed` (see AGENTS.md)
- [ ] List dependencies in a Requirements section (the marketplace checklist asks for it)
- [ ] `git remote add origin ...`, push, then `scripts/release.sh` for 0.1.0
