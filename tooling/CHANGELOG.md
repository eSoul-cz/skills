# Changelog

Release notes of the documentation tool (`docs/documentation`, the renderer image and the installer). Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Jenkins publishes the section of a tag's version as the release notes; how to release is in [MAINTAINERS.md](MAINTAINERS.md). The configuration schema is stated where it changes.

## Unreleased

## 0.6.12 - 2027-01-01

Configuration schema remains 1.

### Fixed

- A strikethrough that contains a link no longer stops the PDF build ("Argument of \hyper@n@rmalise has an extra }"): the link keeps its target and its text is struck with the rest.
- A struck word no longer loses its last letter when that letter lies outside Latin-1, as many Czech letters do (U+017E, U+016F and others).

### Changed

- The renderer draws a strikethrough itself (a rule over each word and each space) instead of using the LaTeX package `soul`. Lines still break between words, but a struck word is no longer hyphenated.

## 0.6.11 - 2027-01-01

Configuration schema remains 1.

### Fixed

- A strikethrough (`~~text~~`) in a guide no longer stops the PDF build with "soul.sty not found": the renderer image carries the LaTeX package `soul` (one 24 kB file), and its smoke test renders a strikethrough.

## 0.6.10 - 2026-12-23

Publishes the fixes of 0.6.9, which was tagged but never released. Configuration schema remains 1.

### Fixed

- Files in the renderer and installer images are readable by any user, so `install.sh` and `build` no longer fail with "permission denied" on `/opt/documentation-tools` under the host user's UID.
- Under rootless Docker, `install.sh` and the wrapper commands run the containers as the invoking user and can read and write the project.

### Changed

- Release artifacts are signed with a new Cosign key: verify 0.6.10 and later with the `cosign.pub` of this release, not that of 0.6.8 or earlier.

## 0.6.9 - 2026-12-22

### Fixed

- Files in the renderer and installer images are readable by any user (`0644`, directories and executables `0755`), so `install.sh` and `build` work with the host user's UID on Linux instead of failing with "permission denied" on `/opt/documentation-tools`. Configuration schema remains 1.
- With rootless Docker, `install.sh`, `build`, `validate` and the other wrapper commands run the containers as the container's root, which rootless Docker maps to the invoking user, so they can read and write the project; before, the container user was a subordinate ID and failed with "permission denied".

## 0.6.8 - 2026-11-24

### Added

- `language` on a `[[guides]]` block overrides `primary_language` for that guide (PDF `lang` metadata, Czech cover labels); it must be a language tag such as `cs` or `en-GB`. Configuration schema remains 1.
- `validate` reports math with a command outside the render filter allow list, a `^^` escape or another control sequence as an error naming the source file, instead of a late `build` failure.

### Changed

- `commit_pdf_outputs` defaults to `false`; `true` only prints a `NOTICE` and still skips the "PDF output directory is not ignored" check.
- The installer's closing reminder says to keep the PDF output directory ignored by Git; flag help and the upgrade-plan error say "release-resolved" and "release" instead of "catalog".

## 0.6.7 - 2026-10-20

### Changed

- Code is typeset with fvextra instead of listings, so Czech letters, arrows and box drawing in inline code and code blocks render in order; DejaVu fallbacks cover missing symbols and inline code wraps after underscores. Code blocks no longer show line numbers. The upgrade replaces the managed `header.tex`. Configuration schema remains 1.
