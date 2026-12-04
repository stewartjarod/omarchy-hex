# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin follows
[Semantic Versioning](https://semver.org/). `manifest.json` holds the current version.

## [Unreleased]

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
