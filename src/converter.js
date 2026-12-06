// NWGrabio - local file converter (video & audio) built on the bundled ffmpeg.
// Pure helpers live here so they can be tested without Electron.

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

// ---------- formats ----------

const VIDEO_FORMATS = {
  mp4: { label: "MP4 (H.264 + AAC)", ext: "mp4" },
  mkv: { label: "MKV (H.264 + AAC)", ext: "mkv" },
  mov: { label: "MOV (H.264 + AAC)", ext: "mov" },
  webm: { label: "WEBM (VP9 + Opus)", ext: "webm" },
  avi: { label: "AVI (Xvid + MP3)", ext: "avi" },
  gif: { label: "GIF (animated, no sound)", ext: "gif" },
};

const AUDIO_FORMATS = {
  mp3: { label: "MP3", ext: "mp3" },
  m4a: { label: "M4A (AAC)", ext: "m4a" },
  wav: { label: "WAV (lossless, uncompressed)", ext: "wav" },
  flac: { label: "FLAC (lossless)", ext: "flac" },
  ogg: { label: "OGG (Vorbis)", ext: "ogg" },
  opus: { label: "OPUS", ext: "opus" },
};

const VIDEO_QUALITY = {
  high: { x264: 18, vp9: 30, mpeg4: 2 },
  balanced: { x264: 23, vp9: 34, mpeg4: 4 },
  small: { x264: 28, vp9: 40, mpeg4: 7 },
};

const RESOLUTIONS = { original: null, "2160": 2160, "1440": 1440, "1080": 1080, "720": 720, "480": 480, "360": 360 };
const AUDIO_BITRATES = ["320", "256", "192", "128", "96"];

const MEDIA_EXTENSIONS = [
  "mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v", "mpg", "mpeg", "3gp", "ts", "mts", "m2ts", "vob", "ogv", "gif",
  "mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "wma", "aiff", "aif", "amr", "ac3", "mka",
];

function isAudioFormat(fmt) {
  return Object.prototype.hasOwnProperty.call(AUDIO_FORMATS, fmt);
}
function isVideoFormat(fmt) {
  return Object.prototype.hasOwnProperty.call(VIDEO_FORMATS, fmt);
}

// ---------- probing ----------

// Parses the stream summary that `ffmpeg -i <file>` prints to stderr.
// (Only ffmpeg is bundled, not ffprobe, so this avoids a second binary.)
function parseProbeOutput(stderr) {
  const info = { duration: null, hasVideo: false, hasAudio: false, width: null, height: null };

  const d = stderr.match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (d) info.duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + parseFloat(d[3]);

  const lines = stderr.split(/\r?\n/);
  let firstVideoIdx = -1;
  lines.forEach((line, idx) => {
    if (!/^\s*Stream #\d+:\d+/.test(line)) return;
    if (/:\s*Video:/.test(line)) {
      // Cover art inside audio files shows up as an "attached pic" video
      // stream, which doesn't make the file a video.
      if (/\(attached pic\)/.test(line)) return;
      if (!info.hasVideo) {
        info.hasVideo = true;
        firstVideoIdx = idx;
        const dims = line.match(/,\s*(\d{2,5})x(\d{2,5})[\s,\[]/);
        if (dims) {
          info.width = Number(dims[1]);
          info.height = Number(dims[2]);
        }
      }
    } else if (/:\s*Audio:/.test(line)) {
      info.hasAudio = true;
    }
  });

  // Phone videos are often stored sideways with a rotation flag. ffmpeg
  // auto-rotates on output, so swap dimensions to match what we'll produce.
  if (firstVideoIdx >= 0 && info.width && info.height) {
    for (let i = firstVideoIdx + 1; i < lines.length && i < firstVideoIdx + 12; i++) {
      if (/^\s*Stream #/.test(lines[i])) break;
      const rot = lines[i].match(/rotation of (-?\d+(?:\.\d+)?) degrees/) || lines[i].match(/^\s*rotate\s*:\s*(-?\d+)/);
      if (rot) {
        const r = Math.abs(Math.round(parseFloat(rot[1]))) % 180;
        if (r === 90) [info.width, info.height] = [info.height, info.width];
        break;
      }
    }
  }
  return info;
}

function probeFile(ffmpegPath, filePath) {
  return new Promise((resolve) => {
    const base = { path: filePath, name: path.basename(filePath), size: null };
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (e) {
      resolve({ ...base, error: "File not found." });
      return;
    }
    if (!stat.isFile()) {
      resolve({ ...base, error: "Not a file." });
      return;
    }
    base.size = stat.size;

    const proc = spawn(ffmpegPath, ["-hide_banner", "-nostdin", "-i", filePath], { windowsHide: true });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", (err) => resolve({ ...base, error: err.message }));
    proc.on("close", () => {
      // ffmpeg always exits non-zero here (no output file given); that's expected.
      const info = parseProbeOutput(stderr);
      if (!info.hasVideo && !info.hasAudio) {
        resolve({ ...base, error: "Not a supported video or audio file." });
        return;
      }
      resolve({ ...base, ...info });
    });
  });
}

// ---------- output naming ----------

// Never overwrite anything: "clip.mp4" -> "clip.mp3", or "clip (1).mp3" if taken.
function uniqueOutputPath(dir, baseName, ext, inputPath) {
  const sameAsInput = (p) => inputPath && path.resolve(p).toLowerCase() === path.resolve(inputPath).toLowerCase();
  let candidate = path.join(dir, `${baseName}.${ext}`);
  let n = 1;
  while (fs.existsSync(candidate) || sameAsInput(candidate)) {
    candidate = path.join(dir, `${baseName} (${n}).${ext}`);
    n++;
  }
  return candidate;
}

// ---------- scaling ----------

// Caps the *shorter* side at the chosen resolution, so "1080p" means the
// same thing for landscape and portrait videos. Never upscales.
function computeScale(width, height, target) {
  if (!target || !width || !height) return null;
  const shorter = Math.min(width, height);
  if (shorter <= target) return null;
  const factor = target / shorter;
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(width * factor), height: even(height * factor) };
}

// ---------- ffmpeg arguments ----------

function buildConvertArgs({ input, output, format, videoQuality, resolution, audioBitrate, probe }) {
  const q = VIDEO_QUALITY[videoQuality] || VIDEO_QUALITY.balanced;
  const br = AUDIO_BITRATES.includes(String(audioBitrate)) ? String(audioBitrate) : "192";
  const args = ["-hide_banner", "-nostdin", "-y", "-i", input, "-map_metadata", "0"];

  if (isAudioFormat(format)) {
    args.push("-map", "0:a:0", "-vn", "-sn", "-dn");
    switch (format) {
      case "mp3":
        args.push("-c:a", "libmp3lame", "-b:a", `${br}k`, "-id3v2_version", "3");
        break;
      case "m4a":
        args.push("-c:a", "aac", "-b:a", `${br}k`, "-movflags", "+faststart");
        break;
      case "wav":
        args.push("-c:a", "pcm_s16le");
        break;
      case "flac":
        args.push("-c:a", "flac");
        break;
      case "ogg":
        args.push("-c:a", "libvorbis", "-b:a", `${br}k`);
        break;
      case "opus":
        // Opus tops out at 256k per channel; 320k stereo is still valid.
        args.push("-c:a", "libopus", "-b:a", `${br}k`);
        break;
    }
  } else {
    const scale = computeScale(probe && probe.width, probe && probe.height, RESOLUTIONS[resolution]);

    if (format === "gif") {
      // Two-pass palette in a single filter graph gives far better GIF colours.
      const w = scale ? scale.width : probe && probe.width ? Math.min(probe.width, 640) : 480;
      args.push(
        "-map", "0:v:0", "-an", "-sn", "-dn",
        "-vf", `fps=12,scale=${w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        "-loop", "0"
      );
    } else {
      args.push("-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn");
      const filters = [];
      if (scale) filters.push(`scale=${scale.width}:${scale.height}:flags=lanczos`);

      if (format === "webm") {
        args.push("-c:v", "libvpx-vp9", "-crf", String(q.vp9), "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4");
        args.push("-c:a", "libopus", "-b:a", "128k");
      } else if (format === "avi") {
        args.push("-c:v", "mpeg4", "-vtag", "xvid", "-q:v", String(q.mpeg4));
        args.push("-c:a", "libmp3lame", "-b:a", "192k");
      } else {
        // mp4 / mkv / mov
        args.push("-c:v", "libx264", "-preset", "medium", "-crf", String(q.x264));
        // yuv420p plays everywhere (Windows Photos, phones, browsers).
        filters.push("format=yuv420p");
        args.push("-c:a", "aac", "-b:a", "192k");
        if (format === "mp4" || format === "mov") args.push("-movflags", "+faststart");
      }
      if (filters.length) args.push("-vf", filters.join(","));
    }
  }

  args.push("-progress", "pipe:1", "-nostats", output);
  return args;
}

// Turns raw ffmpeg stderr into one readable line for the activity log.
function summarizeFfmpegError(stderr) {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const useful = lines.filter((l) => /error|invalid|not supported|no such|denied|could not|unable|failed/i.test(l));
  const pick = useful.length ? useful[useful.length - 1] : lines[lines.length - 1];
  return pick || "ffmpeg could not convert this file.";
}

module.exports = {
  VIDEO_FORMATS,
  AUDIO_FORMATS,
  VIDEO_QUALITY,
  RESOLUTIONS,
  AUDIO_BITRATES,
  MEDIA_EXTENSIONS,
  isAudioFormat,
  isVideoFormat,
  parseProbeOutput,
  probeFile,
  uniqueOutputPath,
  computeScale,
  buildConvertArgs,
  summarizeFfmpegError,
};
