// NWGrabio - Electron main process
// Grab Anything, From Anywhere.
// Developed by Nethum Welikada
// Master of Engineering in Internetworking, Dalhousie University, Halifax, Nova Scotia, Canada

const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, session, nativeTheme } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn, exec } = require("child_process");
const Store = require("electron-store");
const converter = require("./converter");

const APP_NAME = "NWGrabio";
const APP_TAGLINE = "Grab Anything, From Anywhere.";
const APP_VERSION = require("../package.json").version;
const GITHUB_REPO = "NethumWelikada/NWGrabio";
const WEBSITE_URL = "https://nethumwelikada.github.io/NWGrabio/";

const store = new Store({
  defaults: {
    quality: "best",
    outputDir: path.join(os.homedir(), "Downloads"),
    playlist: false,
    subtitles: false,
    convertFormat: "mp4",
    convertVideoQuality: "balanced",
    convertResolution: "original",
    convertAudioBitrate: "192",
    convertSameFolder: true,
    convertOutputDir: path.join(os.homedir(), "Downloads"),
    videoQuality: "best",
    autoUpdate: true,
    history: [],
  },
});

// electron-updater is only loaded when the app is installed (packaged);
// in development there is no app-update.yml and nothing to update.
let autoUpdater = null;
let updateState = { status: "idle", version: null, percent: 0, error: null };

let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeDownloadProcess = null;
let cancelRequested = false;
let activeConvertProcess = null;
let convertCancelRequested = false;

// Kills a child process and everything it spawned. A plain .kill() on
// Windows often leaves the process (or its ffmpeg child) running.
function killProcessTree(proc) {
  if (!proc) return;
  if (process.platform === "win32") {
    exec(`taskkill /pid ${proc.pid} /T /F`, () => {});
  } else {
    try {
      proc.kill("SIGKILL");
    } catch (e) {
      /* ignore */
    }
  }
}

// ---------- binary resolution ----------
// In development, yt-dlp.exe / ffmpeg.exe are expected in ./bin.
// In a packaged build, electron-builder copies extraResources into the
// app's resources/bin folder alongside the installed exe.

function getBinPath(name) {
  const fromResources = app.isPackaged
    ? path.join(process.resourcesPath, "bin", name)
    : path.join(__dirname, "..", "bin", name);
  return fromResources;
}

function getYtDlpPath() {
  return getBinPath(process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
}

function getFfmpegPath() {
  return getBinPath(process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
}

// ---------- window ----------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: "#17181A",
    // Windows 11 paints the window border in the user's accent colour
    // (e.g. gold) when "Show accent colour on title bars and window borders"
    // is on. Turn that off so the dark app keeps a neutral dark border.
    accentColor: false,
    icon: path.join(__dirname, "..", "assets", "icon.png"),
    title: `${APP_NAME} | ${APP_TAGLINE}`,
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#121314",
      symbolColor: "#C9CCD1",
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  // The Search player embeds YouTube / SoundCloud. Any link or popup they
  // open goes to the user's browser; the app window itself never navigates.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (tray) {
        tray.displayBalloon &&
          tray.displayBalloon({
            title: APP_NAME,
            content: "NWGrabio is still running in the system tray.",
          });
      }
    }
  });
}

function createTray() {
  const trayImage = nativeImage.createFromPath(path.join(__dirname, "..", "assets", "tray-icon.png"));
  tray = new Tray(trayImage);
  tray.setToolTip(APP_NAME);

  const menu = Menu.buildFromTemplate([
    {
      label: "Show NWGrabio",
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      },
    },
    { type: "separator" },
    {
      label: "Exit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on("click", () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

function notify(title, body) {
  if (tray && tray.displayBalloon) {
    try {
      tray.displayBalloon({ title, content: body });
    } catch (e) {
      // ignore, non-Windows platforms don't support balloons
    }
  }
}

app.whenReady().then(() => {
  // No native File/Edit/View/Window menu bar: it renders with the OS's
  // default white styling regardless of our CSS, since it's outside the
  // web page entirely. The app's own dark custom title bar replaces it.
  Menu.setApplicationMenu(null);
  // The app is dark-only: tell Windows so the window frame, border and
  // native dialogs/menus are drawn dark too.
  nativeTheme.themeSource = "dark";

  // YouTube's embedded player refuses to load without a Referer, and pages
  // loaded from file:// don't send one. Identify the embed as coming from
  // NWGrabio's own website.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ["https://www.youtube-nocookie.com/embed/*", "https://www.youtube.com/embed/*"] },
    (details, callback) => {
      details.requestHeaders["Referer"] = WEBSITE_URL;
      callback({ requestHeaders: details.requestHeaders });
    }
  );

  createWindow();
  createTray();
  setupAutoUpdater();
});

// ---------- silent auto-update (GitHub Releases via electron-updater) ----------

function sendUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("update:state", updateState);
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    updateState = { status: "dev", version: null, percent: 0, error: null };
    return;
  }
  try {
    autoUpdater = require("electron-updater").autoUpdater;
  } catch (e) {
    updateState = { status: "error", error: "Updater unavailable" };
    return;
  }
  autoUpdater.autoDownload = store.get("autoUpdate") !== false;
  // If the user chose "Later", the update installs silently when they quit.
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on("checking-for-update", () => sendUpdateState({ status: "checking", error: null }));
  autoUpdater.on("update-not-available", () =>
    sendUpdateState({ status: "uptodate", version: null, percent: 0, lastChecked: Date.now() })
  );
  autoUpdater.on("update-available", (info) =>
    sendUpdateState({
      status: autoUpdater.autoDownload ? "downloading" : "available",
      version: info.version,
      percent: 0,
      lastChecked: Date.now(),
    })
  );
  autoUpdater.on("download-progress", (p) =>
    sendUpdateState({ status: "downloading", percent: Math.round(p.percent || 0) })
  );
  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateState({ status: "ready", version: info.version, percent: 100 });
    notify(APP_NAME, `Version ${info.version} is ready. Restart NWGrabio to finish updating.`);
  });
  autoUpdater.on("error", (err) => {
    // Network hiccups shouldn't alarm the user; the next check retries.
    sendUpdateState({ status: "error", error: (err && err.message) || String(err), lastChecked: Date.now() });
  });
  autoUpdater.on("before-quit-for-update", () => {
    isQuitting = true;
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

ipcMain.handle("update:getState", () => ({ ...updateState, current: APP_VERSION }));

ipcMain.handle("update:check", async () => {
  if (!autoUpdater) return { ...updateState, current: APP_VERSION };
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    sendUpdateState({ status: "error", error: e.message });
  }
  return { ...updateState, current: APP_VERSION };
});

ipcMain.handle("update:download", async () => {
  if (!autoUpdater) return false;
  sendUpdateState({ status: "downloading", percent: 0 });
  try {
    await autoUpdater.downloadUpdate();
    return true;
  } catch (e) {
    sendUpdateState({ status: "error", error: e.message });
    return false;
  }
});

ipcMain.handle("update:install", () => {
  if (!autoUpdater || updateState.status !== "ready") return false;
  isQuitting = true;
  killProcessTree(activeDownloadProcess);
  killProcessTree(activeConvertProcess);
  // isSilent = true: no installer wizard, it reuses the existing install
  // folder. isForceRunAfter = true: NWGrabio reopens when it's done.
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
});

ipcMain.handle("update:setAuto", (event, enabled) => {
  store.set("autoUpdate", !!enabled);
  if (autoUpdater) autoUpdater.autoDownload = !!enabled;
  return !!enabled;
});

// ---------- history (recent downloads & conversions) ----------

ipcMain.handle("history:get", () => {
  const items = store.get("history") || [];
  // Flag files that were moved or deleted since, so the UI can grey them out.
  return items.map((h) => ({ ...h, exists: !!(h.path && fs.existsSync(h.path)) }));
});

ipcMain.handle("history:add", (event, item) => {
  if (!item || typeof item.name !== "string") return;
  const entry = {
    name: item.name.slice(0, 300),
    path: typeof item.path === "string" ? item.path : null,
    kind: item.kind === "convert" ? "convert" : "download",
    detail: typeof item.detail === "string" ? item.detail.slice(0, 200) : "",
    at: Date.now(),
  };
  const items = [entry, ...(store.get("history") || [])].slice(0, 100);
  store.set("history", items);
});

ipcMain.handle("history:clear", () => {
  store.set("history", []);
});

app.on("window-all-closed", () => {
  // Intentionally do nothing: the app lives in the tray until Exit is
  // chosen explicitly, matching the desktop app's existing behavior.
});

app.on("before-quit", () => {
  isQuitting = true;
  // Don't leave an orphaned yt-dlp/ffmpeg process running in the
  // background if the app is closed while a download/conversion is running.
  killProcessTree(activeDownloadProcess);
  killProcessTree(activeConvertProcess);
  killProcessTree(activeSearchProcess);
});

// ---------- IPC: settings ----------

ipcMain.handle("settings:get", () => {
  return store.store;
});

ipcMain.handle("settings:set", (event, partial) => {
  for (const [key, value] of Object.entries(partial)) {
    store.set(key, value);
  }
  return store.store;
});

ipcMain.handle("dialog:chooseFolder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: store.get("outputDir"),
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const folder = result.filePaths[0];
  store.set("outputDir", folder);
  return folder;
});

ipcMain.handle("shell:openFolder", (event, filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
  } else {
    const dir = store.get("outputDir");
    if (dir && fs.existsSync(dir)) shell.openPath(dir);
  }
});

ipcMain.handle("shell:openExternal", (event, url) => {
  // Only ever open web links, never file:// or other protocol handlers.
  if (typeof url === "string" && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle("app:getVersion", () => APP_VERSION);

ipcMain.handle("app:notify", (event, { title, body }) => {
  // Only show a tray balloon when the window isn't in front, so the user
  // still hears about finished work while NWGrabio sits in the tray.
  if (!mainWindow || !mainWindow.isVisible() || !mainWindow.isFocused()) {
    notify(String(title || APP_NAME), String(body || ""));
  }
});

// ---------- IPC: clipboard read is done in renderer via navigator.clipboard ----------

// ---------- yt-dlp: fetch info ----------

ipcMain.handle("ytdlp:fetchInfo", async (event, url) => {
  return new Promise((resolve, reject) => {
    const ytDlpPath = getYtDlpPath();
    if (!fs.existsSync(ytDlpPath)) {
      reject(new Error("The download engine is missing from this build. Please reinstall NWGrabio."));
      return;
    }

    // "--" stops yt-dlp from treating a pasted value that starts with "-" as an option.
    const args = ["-j", "--no-warnings", "--skip-download", "--no-playlist", "--", url];
    const proc = spawn(ytDlpPath, args);
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));

    proc.on("close", (code) => {
      if (code !== 0 || !stdout.trim()) {
        reject(new Error(stderr.trim() || "Could not load video information."));
        return;
      }
      try {
        const info = JSON.parse(stdout.trim().split("\n")[0]);
        resolve({
          title: info.title || "Unknown title",
          uploader: info.uploader || "Unknown source",
          duration: info.duration || null,
          thumbnail: info.thumbnail || null,
        });
      } catch (e) {
        reject(new Error("Could not parse video information."));
      }
    });

    proc.on("error", (err) => reject(err));
  });
});

// ---------- yt-dlp: search ----------

const SEARCH_PREFIX = { youtube: "ytsearch", youtube_new: "ytsearchdate", soundcloud: "scsearch" };
let activeSearchProcess = null;

function pickThumbnail(entry) {
  if (Array.isArray(entry.thumbnails) && entry.thumbnails.length) {
    // Smallest one that's still at least 320px wide keeps the grid light.
    const sized = entry.thumbnails.filter((t) => t && t.url && /^https?:/i.test(t.url));
    const good = sized.filter((t) => (t.width || 0) >= 320).sort((a, b) => (a.width || 0) - (b.width || 0));
    if (good.length) return good[0].url;
    if (sized.length) return sized[sized.length - 1].url;
  }
  if (entry.thumbnail && /^https?:/i.test(entry.thumbnail)) return entry.thumbnail;
  return null;
}

function normalizeResult(entry, source) {
  if (!entry || typeof entry !== "object") return null;
  const isYouTube = source !== "soundcloud";
  let url = entry.webpage_url || entry.original_url || entry.url;
  if (isYouTube && entry.id && (!url || !/^https?:/i.test(url))) url = `https://www.youtube.com/watch?v=${entry.id}`;
  if (!url || !/^https?:\/\//i.test(url)) return null;
  // Skip channels/playlists that YouTube search sometimes mixes in.
  if (isYouTube && /\/(channel|c|user|playlist|@)/i.test(url) && !/watch\?v=|shorts\//i.test(url)) return null;
  let thumb = pickThumbnail(entry);
  if (!thumb && isYouTube && entry.id) thumb = `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg`;
  let embed = null;
  if (isYouTube && entry.id && /^[\w-]{6,20}$/.test(entry.id)) {
    embed = `https://www.youtube-nocookie.com/embed/${entry.id}?autoplay=1&rel=0&modestbranding=1`;
  } else if (!isYouTube) {
    embed = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=true&visual=true&hide_related=true&show_comments=false`;
  }
  return {
    id: String(entry.id || url),
    url,
    title: entry.title || entry.fulltitle || "Untitled",
    channel: entry.channel || entry.uploader || entry.creator || "",
    duration: typeof entry.duration === "number" ? entry.duration : null,
    views: typeof entry.view_count === "number" ? entry.view_count : null,
    live: entry.live_status === "is_live" || entry.is_live === true,
    thumbnail: thumb,
    embed,
    source: isYouTube ? "youtube" : "soundcloud",
  };
}

ipcMain.handle("search:run", async (event, { query, source, start, count, searchId }) => {
  const ytDlpPath = getYtDlpPath();
  if (!fs.existsSync(ytDlpPath)) {
    return { ok: false, error: "The download engine is missing from this build. Please reinstall NWGrabio." };
  }
  const q = String(query || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  if (!q) return { ok: false, error: "Type something to search for." };
  const prefix = SEARCH_PREFIX[source] || SEARCH_PREFIX.youtube;
  const first = Math.max(1, parseInt(start, 10) || 1);
  const n = Math.min(30, Math.max(1, parseInt(count, 10) || 20));
  const last = first + n - 1;

  // A new search replaces any search still running.
  killProcessTree(activeSearchProcess);

  const args = ["-j", "--no-warnings", "--ignore-errors", "--playlist-items", `${first}-${last}`];
  // YouTube's flat listing already has titles, channels and thumbnails, and
  // is much faster. SoundCloud's doesn't, so its tracks are resolved fully.
  if (source !== "soundcloud") args.push("--flat-playlist");
  args.push("--", `${prefix}${last}:${q}`);

  return new Promise((resolve) => {
    const proc = spawn(ytDlpPath, args, { windowsHide: true });
    activeSearchProcess = proc;
    const results = [];
    let buf = "";
    let stderr = "";
    const timer = setTimeout(() => killProcessTree(proc), 60000);

    proc.stdout.on("data", (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const r = normalizeResult(JSON.parse(line), source);
          if (r) {
            results.push(r);
            event.sender.send("search:result", { searchId, result: r });
          }
        } catch (e) {
          /* ignore a malformed line */
        }
      }
    });
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (activeSearchProcess === proc) activeSearchProcess = null;
      if (buf.trim()) {
        try {
          const r = normalizeResult(JSON.parse(buf), source);
          if (r) results.push(r);
        } catch (e) {}
      }
      if (results.length || code === 0) {
        resolve({ ok: true, results, hasMore: results.length >= n });
      } else if (code === null) {
        resolve({ ok: false, cancelled: true });
      } else {
        const msg = stderr.split(/\r?\n/).filter((l) => /error/i.test(l)).pop() || "Search failed.";
        resolve({ ok: false, error: msg.replace(/^ERROR:\s*/i, "") });
      }
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message });
    });
  });
});

// ---------- yt-dlp: download (single item, called in a loop by renderer for batches) ----------

const QUALITY_FORMATS = {
  best: "bestvideo+bestaudio/best",
  "8k": "bestvideo[height<=4320]+bestaudio/best",
  "4k": "bestvideo[height<=2160]+bestaudio/best",
  "2k": "bestvideo[height<=1440]+bestaudio/best",
  "1080p": "bestvideo[height<=1080]+bestaudio/best",
  "720p": "bestvideo[height<=720]+bestaudio/best",
  "480p": "bestvideo[height<=480]+bestaudio/best",
  "360p": "bestvideo[height<=360]+bestaudio/best",
  audio: "bestaudio/best",
};

ipcMain.handle("ytdlp:cancel", () => {
  cancelRequested = true;
  // yt-dlp spawns ffmpeg during merging, so the whole tree must go.
  killProcessTree(activeDownloadProcess);
  return true;
});

ipcMain.handle("ytdlp:download", async (event, { url, quality, outputDir, playlist, subtitles, wantsAudioOnly }) => {
  cancelRequested = false;
  const ytDlpPath = getYtDlpPath();
  const ffmpegPath = getFfmpegPath();

  if (!fs.existsSync(ytDlpPath)) {
    return { ok: false, error: "The download engine is missing from this build. Please reinstall NWGrabio." };
  }

  const format = QUALITY_FORMATS[quality] || QUALITY_FORMATS.best;
  const outTemplate = path.join(outputDir, "%(title)s.%(ext)s");

  function buildArgs({ includeSubtitles, restrictedClient }) {
    const a = ["--newline", "--no-warnings", "-f", format, "-o", outTemplate, "--continue"];
    if (restrictedClient) {
      // Fallback only: YouTube's web client occasionally requires extra
      // auth tokens for the actual video stream, causing HTTP 403. The
      // android/ios clients avoid that, but they do not expose resolutions
      // above 1080p at all, so this is only used after a real 403, not by
      // default, to avoid capping everyone's max quality unnecessarily.
      a.push("--extractor-args", "youtube:player_client=android,ios");
    }
    if (fs.existsSync(ffmpegPath)) a.push("--ffmpeg-location", ffmpegPath);
    if (!wantsAudioOnly) {
      a.push("--merge-output-format", "mp4");
    } else {
      a.push("-x", "--audio-format", "mp3", "--audio-quality", "192K");
    }
    if (!playlist) a.push("--no-playlist");
    if (includeSubtitles && subtitles) {
      a.push("--write-sub", "--write-auto-sub", "--sub-lang", "en", "--sub-format", "srt", "--sleep-subtitles", "1");
    }
    a.push("--", url);
    return a;
  }

  return new Promise((resolve) => {
    const runOnce = (args, { allowSubtitleFallback, allow403Fallback }) => {
      const proc = spawn(ytDlpPath, args);
      activeDownloadProcess = proc;
      let lastFile = null;
      let stderrBuf = "";

      proc.stdout.on("data", (data) => {
        const text = data.toString();
        text.split("\n").forEach((line) => {
          line = line.trim();
          if (!line) return;

          const pctMatch = line.match(/\[download\]\s+([\d.]+)%/);
          if (pctMatch) {
            const speedMatch = line.match(/at\s+([\d.]+\w+\/s)/);
            const etaMatch = line.match(/ETA\s+([\d:]+)/);
            event.sender.send("ytdlp:progress", {
              percent: parseFloat(pctMatch[1]),
              speed: speedMatch ? speedMatch[1] : null,
              eta: etaMatch ? etaMatch[1] : null,
            });
          } else if (line.includes("Destination:")) {
            lastFile = line.split("Destination:")[1].trim();
          } else if (line.startsWith("[Merger]") || line.startsWith("[ExtractAudio]")) {
            const m = line.match(/Merging formats into "(.+)"/) || line.match(/Destination:\s*(.+)/);
            if (m) lastFile = m[1].trim().replace(/^"|"$/g, "");
            event.sender.send("ytdlp:status", "Processing / merging streams...");
          }
        });
      });

      proc.stderr.on("data", (data) => {
        stderrBuf += data.toString();
      });

      proc.on("close", (code) => {
        activeDownloadProcess = null;
        if (cancelRequested) {
          resolve({ ok: false, cancelled: true });
          return;
        }
        if (code === 0) {
          resolve({ ok: true, file: lastFile });
          return;
        }
        if (allowSubtitleFallback && subtitles && /subtitle/i.test(stderrBuf)) {
          event.sender.send("ytdlp:status", "Subtitles unavailable right now, downloading video without them...");
          runOnce(buildArgs({ includeSubtitles: false, restrictedClient: false }), {
            allowSubtitleFallback: false,
            allow403Fallback,
          });
          return;
        }
        if (allow403Fallback && /403/.test(stderrBuf)) {
          event.sender.send(
            "ytdlp:status",
            "This video blocked the standard request, retrying with a compatible mode (may limit max quality for this video)..."
          );
          runOnce(buildArgs({ includeSubtitles: subtitles, restrictedClient: true }), {
            allowSubtitleFallback: subtitles,
            allow403Fallback: false,
          });
          return;
        }
        resolve({ ok: false, error: stderrBuf.trim() || `yt-dlp exited with code ${code}` });
      });

      proc.on("error", (err) => {
        activeDownloadProcess = null;
        resolve({ ok: false, error: err.message });
      });
    };

    runOnce(buildArgs({ includeSubtitles: true, restrictedClient: false }), {
      allowSubtitleFallback: true,
      allow403Fallback: true,
    });
  });
});

// ---------- local file converter (ffmpeg) ----------

ipcMain.handle("dialog:chooseMediaFiles", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose video or audio files to convert",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Video and audio files", extensions: converter.MEDIA_EXTENSIONS },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (result.canceled) return [];
  return result.filePaths;
});

ipcMain.handle("dialog:chooseConvertFolder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: store.get("convertOutputDir"),
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const folder = result.filePaths[0];
  store.set("convertOutputDir", folder);
  return folder;
});

ipcMain.handle("convert:probe", async (event, filePaths) => {
  const ffmpegPath = getFfmpegPath();
  if (!Array.isArray(filePaths)) return [];
  if (!fs.existsSync(ffmpegPath)) {
    return filePaths.map((p) => ({ path: p, name: path.basename(String(p)), error: "The converter engine (ffmpeg) is missing from this build. Please reinstall NWGrabio." }));
  }
  const results = [];
  for (const p of filePaths) {
    if (typeof p !== "string" || !p) continue;
    results.push(await converter.probeFile(ffmpegPath, p));
  }
  return results;
});

ipcMain.handle("convert:cancel", () => {
  convertCancelRequested = true;
  killProcessTree(activeConvertProcess);
  return true;
});

ipcMain.handle("convert:run", async (event, opts) => {
  convertCancelRequested = false;
  const ffmpegPath = getFfmpegPath();
  const { input, format, videoQuality, resolution, audioBitrate, sameFolder, outputDir } = opts || {};

  if (!fs.existsSync(ffmpegPath)) {
    return { ok: false, error: "The converter engine (ffmpeg) is missing from this build. Please reinstall NWGrabio." };
  }
  if (typeof input !== "string" || !fs.existsSync(input) || !fs.statSync(input).isFile()) {
    return { ok: false, error: "The original file could not be found. It may have been moved or deleted." };
  }
  if (!converter.isAudioFormat(format) && !converter.isVideoFormat(format)) {
    return { ok: false, error: `Unknown output format "${format}".` };
  }

  const probe = await converter.probeFile(ffmpegPath, input);
  if (probe.error) return { ok: false, error: probe.error };
  if (converter.isAudioFormat(format) && !probe.hasAudio) {
    return { ok: false, error: "This file has no audio track to convert." };
  }
  if (converter.isVideoFormat(format) && !probe.hasVideo) {
    return { ok: false, error: "This is an audio-only file. Choose an audio format (MP3, M4A, WAV...) to convert it." };
  }

  const targetDir = sameFolder ? path.dirname(input) : typeof outputDir === "string" && outputDir ? outputDir : path.dirname(input);
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    fs.accessSync(targetDir, fs.constants.W_OK);
  } catch (e) {
    return { ok: false, error: `Can't save to "${targetDir}". Choose a different output folder.` };
  }

  const ext = (converter.VIDEO_FORMATS[format] || converter.AUDIO_FORMATS[format]).ext;
  const baseName = path.basename(input, path.extname(input));
  const output = converter.uniqueOutputPath(targetDir, baseName, ext, input);
  const args = converter.buildConvertArgs({ input, output, format, videoQuality, resolution, audioBitrate, probe });

  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    activeConvertProcess = proc;
    let stderrBuf = "";
    let stdoutBuf = "";
    let lastSent = 0;

    const removePartial = () => {
      try {
        if (fs.existsSync(output)) fs.unlinkSync(output);
      } catch (e) {
        /* file may still be locked for a moment on Windows; harmless */
      }
    };

    proc.stdout.on("data", (data) => {
      stdoutBuf += data.toString();
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop();
      let outTime = null;
      let speed = null;
      for (const line of lines) {
        const [k, v] = line.split("=");
        if ((k === "out_time_us" || k === "out_time_ms") && /^\d+$/.test(v)) outTime = Number(v) / 1e6;
        else if (k === "speed" && v && v !== "N/A") speed = v.trim();
      }
      const now = Date.now();
      if (outTime !== null && now - lastSent > 150) {
        lastSent = now;
        const percent = probe.duration ? Math.min(99.9, (outTime / probe.duration) * 100) : null;
        event.sender.send("convert:progress", { percent, seconds: outTime, duration: probe.duration, speed });
      }
    });

    proc.stderr.on("data", (d) => {
      stderrBuf += d.toString();
      if (stderrBuf.length > 200000) stderrBuf = stderrBuf.slice(-100000);
    });

    proc.on("close", (code) => {
      activeConvertProcess = null;
      if (convertCancelRequested) {
        // Give Windows a moment to release the file handle before deleting.
        setTimeout(removePartial, 400);
        resolve({ ok: false, cancelled: true });
        return;
      }
      if (code === 0 && fs.existsSync(output)) {
        resolve({ ok: true, file: output, size: fs.statSync(output).size });
        return;
      }
      removePartial();
      resolve({ ok: false, error: converter.summarizeFfmpegError(stderrBuf) });
    });

    proc.on("error", (err) => {
      activeConvertProcess = null;
      removePartial();
      resolve({ ok: false, error: err.message });
    });
  });
});
