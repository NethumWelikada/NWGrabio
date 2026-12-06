# Changelog

All notable changes to NWGrabio are documented here.

## 1.5.0

### Added
- **Convert files**: a new tab that converts video and audio files on your computer. Nothing is downloaded and no internet connection is needed.
  - Video formats: MP4, MKV, MOV, WEBM, AVI and animated GIF.
  - Audio formats: MP3, M4A (AAC), WAV, FLAC, OGG and OPUS. Picking an audio format for a video file extracts its sound.
  - Pick the quality (High, Balanced, Small file) and resolution (keep original, or 4K down to 360p) for video, and the bitrate (96 to 320 kbps) for audio.
  - Add files by dragging them onto the window or browsing for them, and convert many files in one batch.
  - Every file shows whether it's video or audio, plus its resolution, length and size. Files that can't be converted to the chosen format are marked and skipped.
  - Converted files are saved next to the original or in a folder you choose. Originals are never changed or overwritten: if a file with the same name exists, the new file is named "name (1)".
  - Shows live progress and conversion speed. Cancel removes the unfinished file.
  - Portrait and rotated phone videos keep the right orientation. Lowering the resolution never stretches the video or makes it bigger.
- Converter settings are remembered between sessions.
- Notifications when a download or conversion finishes are now actually shown while the window is in the tray.

### Fixed
- Progress updates no longer pile up duplicate listeners after several downloads.
- File names and links containing characters like `<` or `&` now display correctly in the queue and recent files list.

### Security
- Links starting with "-" can no longer be read by yt-dlp as command options.
- The app only opens http and https links in your browser.

## 1.3.0

### Fixed
- Subtitle downloads no longer fail the whole download if the subtitle request gets rate limited (HTTP 429). NWGrabio now waits briefly before requesting subtitles, and automatically retries without subtitles if they still can't be fetched, so the video downloads either way.
- Removed a visual glitch where clicking buttons or checkboxes showed a dashed keyboard-focus outline around them.

## 1.2.0

### Added
- System tray support: closing the window now minimizes to the tray instead of quitting. Right click the tray icon to reopen or exit fully.
- Notifications when a download or batch finishes, even if the window is minimized to the tray.
- The download queue is now visible on screen, not just a count. Each queued link can be removed individually, or cleared all at once.
- Favicon added to the website.

### Changed
- Page and window titles now use a pipe separator ("NWGrabio | Grab Anything, From Anywhere.") instead of a hyphen.
- Window height increased slightly again to fit the queue list without any scrollbars.

## 1.1.0

### Added
- Batch downloads: click "+ Queue" to add multiple links before starting, they download one after another automatically.
- Subtitle download: check "Also save subtitles (.srt)" to save captions alongside the video.
- Resume support: if a download is cancelled or interrupted partway through, downloading the same link again continues from where it left off instead of restarting.
- The app now remembers your last-used quality setting between sessions.
- "Check for Updates" now available under the Help menu, in addition to the automatic check on launch.

### Changed
- Window height increased slightly to fit the new subtitle option without any scrollbars.

## 1.0.0

First public release.

- Download from YouTube, Facebook, TikTok, Instagram, Twitter/X, Vimeo, Reddit, and over 1000 other sites via the yt-dlp engine.
- Paste a link and details load automatically, no extra clicks.
- Quality selection up to 8K, 4K, 2K, Full HD, HD, SD, Low, or audio-only MP3.
- Playlist download support.
- Clean, brand colored interface with a Select2 style searchable quality dropdown.
- Recent downloads panel and Open Folder shortcut after a download finishes.
- Compact single page layout, no scrollbars, fits comfortably on any Windows display.
- Built-in "About & Help" reference and automatic update checking.
- MIT licensed, built on the open source yt-dlp and ffmpeg projects.
