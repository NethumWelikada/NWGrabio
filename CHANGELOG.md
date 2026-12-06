# Changelog

All notable changes to NWGrabio are documented here.

## 1.7.0

### Added
- **Search.** A new Search tab finds videos on YouTube (most relevant or newest first) and tracks on SoundCloud without opening a browser. Results show the thumbnail, title, channel, length and views, more load with one click, and recent searches are remembered.
- **Built-in player.** Click any result to play it inside NWGrabio and check it's the right one, then download it as video (at your chosen quality) or as MP3, or add it to the queue. Some YouTube videos only play on YouTube; those get an "Open in browser" link.
- Developer and university credit in a footer at the bottom of the app.
- **New app icon and logo**: a blue play button with a download badge. Inside the app and on the website it shows on a transparent background; the Windows app icon, taskbar, tray, installer and favicon use it on a dark tile.
- The NWGrabio name, logo and tagline now sit at the top of the sidebar, so they show on every page.

### Changed
- Each queued download keeps the Video or Audio choice it was added with, so a song added as MP3 stays MP3.
- Pasting a link into Search sends it straight to the Download screen.
- The window border no longer takes on the Windows accent colour (for example gold); it stays dark to match the app.
- Website: real screenshots of the app replace the drawn mockup, a new "See it in action" section, an updated features list, and the correct Windows version (10 and 11).

## 1.6.0

### Added
- **Automatic updates.** NWGrabio now updates itself. New versions download quietly in the background (progress shows in the sidebar, no popups), then a small card offers "Restart now" or "Later". Choosing Later installs the update the next time you close the app. It never restarts in the middle of a download or conversion: it waits until your work is done. You can turn this off in Settings › Updates. (This update has to be installed from the website one last time; every version after it installs itself.)
- **History** screen listing everything you've downloaded or converted, with a button to show each file in its folder. Kept between sessions.
- **Settings** screen for download and converted file folders, updates, and app info.
- Drop video or audio files anywhere in the window to convert them.

### Changed
- **New look.** A sidebar takes you between Download, Convert files, History and Settings.
- Download: bigger link box with a video preview (thumbnail, title, channel, length). Pick the quality with one click (Best, 4K, 1080p, 720p, or More for 8K, 2K, 480p, 360p) and switch between Video and Audio only.
- The download queue shows every link with its own progress bar, speed and time left. Failed items show why, and can be retried with one click. You can add links while a download is running.
- Convert: file list on the left, and formats as one-click buttons on the right with a single "Convert N files" button.
- Messages appear as small notices in the corner instead of pop-up dialogs.
- The website now uses a dark theme that matches the app.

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
