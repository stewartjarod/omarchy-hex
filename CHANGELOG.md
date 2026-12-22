# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin follows
[Semantic Versioning](https://semver.org/). `manifest.json` holds the current version.

## [Unreleased]

### Changed
- Without a runtime directory you own (`$XDG_RUNTIME_DIR`), `hex-fx press` keeps no hold marker: a hold
  acts like a tap and the next press stops. It used to fall back to a file in `/tmp`.

### Removed
- The `useHex` IPC function. The ring always follows `hex` from your `PATH`.

### Fixed
- `hex status` is read up to 64 KiB, and one that hangs and ignores the first signal is killed, so a
  misbehaving Hex hides the ring instead of holding up the shell.

## [0.1.0] - 2026-12-04

### Added
- dot-wave state machine, envelope and ring geometry
- braille dot-wave fragment shader
- service drives the ring from hex status, mic peaks and focus
- dot-wave ring overlay on the focused window
- hex-fx signals the dot-wave ring
- EQ of braille dots growing inward from the window edges
- bars fade from the edge to a solid tip, stronger on peaks
- smooth per-column dot heights instead of braille blocks
- press/release hold-or-tap binds, dev-build status schema

### Fixed
- find the focused window after a shell restart
- premultiplied colours, hung status poll, maximized and hidden windows

[Unreleased]: https://github.com/stewartjarod/omarchy-hex/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/stewartjarod/omarchy-hex/releases/tag/v0.1.0
