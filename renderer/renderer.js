const QUALITY_OPTIONS = [
  { key: "best", label: "Best Available (Auto, up to 8K)" },
  { key: "8k", label: "8K (4320p)" },
  { key: "4k", label: "4K (2160p)" },
  { key: "2k", label: "2K (1440p)" },
  { key: "1080p", label: "Full HD (1080p)" },
  { key: "720p", label: "HD (720p)" },
  { key: "480p", label: "SD (480p)" },
  { key: "360p", label: "Low (360p)" },
  { key: "audio", label: "Audio Only (MP3)" },
];

let state = {
  quality: "best",
  outputDir: "",
  playlist: false,
  subtitles: false,
  queue: [],
  recent: [],
  lastDownloadedPath: null,
  downloading: false,
};

const $ = (id) => document.getElementById(id);

// ---------- init ----------

async function init() {
  const settings = await window.nwgrabio.getSettings();
  state.quality = settings.quality || "best";
  state.outputDir = settings.outputDir || "";
  state.playlist = !!settings.playlist;
  state.subtitles = !!settings.subtitles;

  $("folder-input").value = state.outputDir;
  $("playlist-check").checked = state.playlist;
  $("subtitles-check").checked = state.subtitles;
  setQualityDisplay(state.quality);

  const version = await window.nwgrabio.getVersion();
  $("about-version").textContent = version;

  log("Ready. Paste a link to download, or switch to Convert files for local videos and audio.", "success");

  // Registered once here; registering inside startDownload stacked a new
  // listener on every download.
  window.nwgrabio.onProgress((data) => {
    setProgress(data.percent);
    let text = `Downloading  ${data.percent.toFixed(1)}%`;
    if (data.speed) text += `  |  ${data.speed}`;
    if (data.eta) text += `  |  ETA ${data.eta}`;
    $("status-text").textContent = text;
  });
  window.nwgrabio.onStatus((text) => {
    $("status-text").textContent = text;
    if (text.toLowerCase().includes("processing") || text.toLowerCase().includes("merging")) {
      setIndeterminate(true);
    }
  });

  initConverter(settings);
  wireEvents();
  checkClipboard();
  setTimeout(checkForUpdates, 2000);
}

// ---------- logging & toast ----------

function log(text, cls) {
  const box = $("log-box");
  const line = document.createElement("div");
  line.className = "log-line" + (cls ? " " + cls : "");
  line.textContent = text;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

function showToast(text, cls) {
  const toast = $("toast");
  toast.textContent = text;
  toast.className = "toast " + cls;
  toast.hidden = false;
  setTimeout(() => (toast.hidden = true), 4000);
}

// ---------- quality select2 ----------

function setQualityDisplay(key) {
  const opt = QUALITY_OPTIONS.find((o) => o.key === key) || QUALITY_OPTIONS[0];
  $("quality-value").textContent = opt.label;
}

function openQualityPopup() {
  closeQualityPopup();
  const container = $("quality-select");
  const popup = document.createElement("div");
  popup.className = "select2-popup";
  popup.id = "quality-popup";

  const search = document.createElement("input");
  search.className = "select2-search";
  search.placeholder = "Search quality...";
  popup.appendChild(search);

  const list = document.createElement("div");
  popup.appendChild(list);

  function renderOptions(filter) {
    list.innerHTML = "";
    const q = (filter || "").toLowerCase();
    const filtered = QUALITY_OPTIONS.filter((o) => o.label.toLowerCase().includes(q));
    if (filtered.length === 0) {
      const none = document.createElement("div");
      none.className = "select2-option";
      none.textContent = "No matches";
      list.appendChild(none);
      return;
    }
    filtered.forEach((o) => {
      const row = document.createElement("div");
      row.className = "select2-option";
      row.textContent = o.label;
      row.addEventListener("click", () => {
        state.quality = o.key;
        setQualityDisplay(o.key);
        window.nwgrabio.setSettings({ quality: o.key });
        closeQualityPopup();
      });
      list.appendChild(row);
    });
  }

  search.addEventListener("input", () => renderOptions(search.value));
  renderOptions("");

  container.appendChild(popup);
  search.focus();

  setTimeout(() => document.addEventListener("click", onDocClickCloseQuality), 0);
}

function onDocClickCloseQuality(e) {
  const popup = $("quality-popup");
  const field = $("quality-field");
  if (popup && !popup.contains(e.target) && !field.contains(e.target)) {
    closeQualityPopup();
  }
}

function closeQualityPopup() {
  const popup = $("quality-popup");
  if (popup) popup.remove();
  document.removeEventListener("click", onDocClickCloseQuality);
}

// ---------- clipboard / auto fetch ----------

let fetchTimer = null;

function looksLikeUrl(text) {
  return /^https?:\/\//i.test((text || "").trim());
}

async function checkClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (looksLikeUrl(text) && !$("url-input").value) {
      $("url-input").value = text;
    }
  } catch (e) {
    // clipboard read can be blocked until the window has focus; harmless
  }
}

function scheduleFetch() {
  if (fetchTimer) clearTimeout(fetchTimer);
  const url = $("url-input").value.trim();
  if (!looksLikeUrl(url)) return;
  fetchTimer = setTimeout(() => fetchInfo(url), 700);
}

async function fetchInfo(url) {
  $("preview-text").textContent = "Fetching video information...";
  $("preview-thumb").style.backgroundImage = "";
  try {
    const info = await window.nwgrabio.fetchInfo(url);
    let text = `${info.title}\nSource: ${info.uploader}`;
    if (info.duration) {
      const m = Math.floor(info.duration / 60);
      const s = Math.floor(info.duration % 60);
      text += `  |  Duration: ${m}m ${s}s`;
    }
    $("preview-text").textContent = text;
    if (info.thumbnail) {
      $("preview-thumb").style.backgroundImage = `url("${info.thumbnail}")`;
    }
    log("Video information loaded.", null);
  } catch (e) {
    $("preview-text").textContent = "Could not load video information. Check the link and try again.";
    log("Fetch info failed: " + e.message, "error");
  }
}

// ---------- queue ----------

function updateQueueHint() {
  const n = state.queue.length;
  $("queue-hint").textContent =
    n === 0
      ? "Paste a link, details load automatically."
      : `${n} link${n !== 1 ? "s" : ""} queued. Paste another and click + Queue, or click Download to start.`;
}

function refreshQueuePanel() {
  const panel = $("queue-panel");
  panel.innerHTML = "";
  if (state.queue.length === 0) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const maxVisible = 3;
  state.queue.slice(0, maxVisible).forEach((url, i) => {
    const row = document.createElement("div");
    row.className = "queue-item";
    row.innerHTML = `<span class="queue-url"></span><span class="queue-remove">&#10005;</span>`;
    row.querySelector(".queue-url").textContent = url;
    row.querySelector(".queue-remove").addEventListener("click", () => {
      state.queue.splice(i, 1);
      updateQueueHint();
      refreshQueuePanel();
    });
    panel.appendChild(row);
  });
  const remaining = state.queue.length - maxVisible;
  if (remaining > 0) {
    const more = document.createElement("div");
    more.className = "queue-more";
    more.innerHTML = `<span>+${remaining} more queued</span><a>Clear all</a>`;
    more.querySelector("a").addEventListener("click", () => {
      state.queue = [];
      updateQueueHint();
      refreshQueuePanel();
    });
    panel.appendChild(more);
  }
}

function clearUrlField() {
  $("url-input").value = "";
  $("preview-text").textContent =
    "Paste a video or page link above. NWGrabio fetches details automatically, no extra clicks.";
  $("preview-thumb").style.backgroundImage = "";
}

// ---------- recent files (downloads + conversions) ----------

function addRecent(name, filePath) {
  state.recent.unshift({ name, path: filePath });
  state.recent = state.recent.slice(0, 5);
  refreshRecentBox();
}

function refreshRecentBox() {
  const box = $("recent-box");
  box.innerHTML = "";
  if (state.recent.length === 0) {
    box.innerHTML = '<div class="muted-note">Nothing yet.</div>';
    return;
  }
  state.recent.slice(0, 5).forEach((item) => {
    const row = document.createElement("div");
    row.className = "recent-item";
    // textContent, not innerHTML: file names can contain < > & characters.
    row.innerHTML = `<span class="name"></span><span class="open-link">Open folder</span>`;
    row.querySelector(".name").textContent = item.name;
    row.querySelector(".name").title = item.name;
    row.querySelector(".open-link").addEventListener("click", () => {
      window.nwgrabio.openFolder(item.path);
    });
    box.appendChild(row);
  });
}

// ---------- download orchestration ----------

function setProgress(percent) {
  $("progress-fill").parentElement.classList.remove("indeterminate");
  $("progress-fill").style.width = Math.max(0, Math.min(100, percent)) + "%";
}

function setIndeterminate(on) {
  const track = $("progress-fill").parentElement;
  if (on) track.classList.add("indeterminate");
  else track.classList.remove("indeterminate");
}

function setButtonsDownloading(isDownloading) {
  $("download-btn").disabled = isDownloading;
  $("cancel-btn").disabled = !isDownloading;
}

async function startDownload() {
  const current = $("url-input").value.trim();
  const urls = [...state.queue];
  if (looksLikeUrl(current)) urls.push(current);

  if (urls.length === 0) {
    alert("Please enter a video or page URL first.");
    return;
  }
  if (state.downloading) return;

  state.queue = [];
  clearUrlField();
  updateQueueHint();
  refreshQueuePanel();

  state.downloading = true;
  setButtonsDownloading(true);
  $("open-folder-btn").disabled = true;
  setProgress(0);
  $("status-text").textContent = urls.length > 1 ? `Starting batch download of ${urls.length} links...` : "Starting download...";
  log(urls.length > 1 ? `Starting batch download of ${urls.length} links.` : `Starting download: ${urls[0]}`);

  let completed = 0;
  let failed = 0;

  for (let i = 0; i < urls.length; i++) {
    if (urls.length > 1) {
      $("status-text").textContent = `Item ${i + 1}/${urls.length}: starting...`;
    }
    setIndeterminate(false);
    const result = await window.nwgrabio.download({
      url: urls[i],
      quality: state.quality,
      outputDir: state.outputDir,
      playlist: state.playlist,
      subtitles: state.subtitles,
      wantsAudioOnly: state.quality === "audio",
    });

    setIndeterminate(false);

    if (result.cancelled) {
      log("Download cancelled by user.", "accent");
      break;
    }
    if (result.ok) {
      completed++;
      state.lastDownloadedPath = result.file || null;
      const name = result.file ? result.file.split(/[\\/]/).pop() : "Download";
      addRecent(name, result.file);
      log(`Saved: ${name}`, "success");
    } else {
      failed++;
      log(`An item in the queue failed: ${result.error}`, "error");
    }
  }

  state.downloading = false;
  setButtonsDownloading(false);
  setIndeterminate(false);
  setProgress(completed > 0 ? 100 : 0);

  if (completed > 0) $("open-folder-btn").disabled = false;

  let summary;
  if (failed === 0 && completed > 0) {
    summary = completed === 1 ? "Download complete" : `All ${completed} downloads complete`;
    $("status-text").textContent = summary;
    showToast(`${summary}. Click Open Folder to view your files.`, "success");
  } else if (completed > 0) {
    summary = `Finished: ${completed} succeeded, ${failed} failed`;
    $("status-text").textContent = summary;
    showToast(`${summary}. See the activity log for details.`, "error");
  } else if (failed > 0) {
    summary = "Download failed";
    $("status-text").textContent = summary;
    showToast("Download failed. See the activity log for details.", "error");
  } else {
    summary = "Cancelled";
    $("status-text").textContent = summary;
  }
  if (completed > 0 || failed > 0) window.nwgrabio.notify("NWGrabio", summary);
}

// ---------- tabs ----------

function switchTab(name) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $("tab-download").hidden = name !== "download";
  $("tab-convert").hidden = name !== "convert";
  closeAllPopups();
}

// ---------- generic dropdown (same look as the quality picker) ----------

function closeAllPopups() {
  closeQualityPopup();
  document.querySelectorAll(".select2-popup.simple").forEach((p) => p.remove());
}

// options: [{ key, label, group? }]
function makeDropdown({ containerId, fieldId, valueId, options, getValue, onChange }) {
  const render = () => {
    const opt = options().find((o) => o.key === getValue());
    $(valueId).textContent = opt ? opt.label : "";
  };

  $(fieldId).addEventListener("click", (e) => {
    e.stopPropagation();
    const container = $(containerId);
    const existing = container.querySelector(".select2-popup");
    closeAllPopups();
    if (existing) return; // second click closes it

    const popup = document.createElement("div");
    popup.className = "select2-popup simple";
    let lastGroup = null;
    options().forEach((o) => {
      if (o.group && o.group !== lastGroup) {
        lastGroup = o.group;
        const g = document.createElement("div");
        g.className = "select2-group";
        g.textContent = o.group;
        popup.appendChild(g);
      }
      const row = document.createElement("div");
      row.className = "select2-option" + (o.key === getValue() ? " selected" : "");
      row.textContent = o.label;
      row.addEventListener("click", (ev) => {
        ev.stopPropagation();
        popup.remove();
        onChange(o.key);
        render();
      });
      popup.appendChild(row);
    });
    container.appendChild(popup);
  });

  return { render };
}

document.addEventListener("click", (e) => {
  document.querySelectorAll(".select2-popup.simple").forEach((p) => {
    if (!p.parentElement.contains(e.target)) p.remove();
  });
});

// ---------- local file converter ----------

const CONVERT_FORMATS = [
  { key: "mp4", label: "MP4 (H.264 + AAC)", group: "Video", hint: "Plays everywhere: Windows, Mac, phones, TVs and browsers." },
  { key: "mkv", label: "MKV (H.264 + AAC)", group: "Video", hint: "Flexible container, good for archiving. Plays in VLC and most modern players." },
  { key: "mov", label: "MOV (H.264 + AAC)", group: "Video", hint: "QuickTime format, good for iPhone, Mac and video editing apps." },
  { key: "webm", label: "WEBM (VP9 + Opus)", group: "Video", hint: "Small, high quality web video. Takes longer to convert." },
  { key: "avi", label: "AVI (Xvid + MP3)", group: "Video", hint: "Older format for legacy players, DVD players and devices." },
  { key: "gif", label: "GIF (animated, no sound)", group: "Video", hint: "Animated image with no sound. Best for short clips (max 640px wide unless you pick a resolution)." },
  { key: "mp3", label: "MP3", group: "Audio", hint: "The most compatible audio format. Also extracts the sound from videos." },
  { key: "m4a", label: "M4A (AAC)", group: "Audio", hint: "Great quality at small sizes. Ideal for Apple devices." },
  { key: "wav", label: "WAV (uncompressed)", group: "Audio", hint: "Exact, uncompressed quality. Large files." },
  { key: "flac", label: "FLAC (lossless)", group: "Audio", hint: "Exact quality at roughly half the size of WAV." },
  { key: "ogg", label: "OGG (Vorbis)", group: "Audio", hint: "Open format with good quality. Popular for games." },
  { key: "opus", label: "OPUS", group: "Audio", hint: "Best quality at low bitrates. Great for voice and podcasts." },
];
const AUDIO_KEYS = ["mp3", "m4a", "wav", "flac", "ogg", "opus"];
const LOSSLESS_KEYS = ["wav", "flac"];
const VQUALITY_OPTIONS = [
  { key: "high", label: "High (larger file)" },
  { key: "balanced", label: "Balanced (recommended)" },
  { key: "small", label: "Small file" },
];
const RESOLUTION_OPTIONS = [
  { key: "original", label: "Keep original" },
  { key: "2160", label: "4K (2160p)" },
  { key: "1440", label: "2K (1440p)" },
  { key: "1080", label: "Full HD (1080p)" },
  { key: "720", label: "HD (720p)" },
  { key: "480", label: "SD (480p)" },
  { key: "360", label: "Low (360p)" },
];
const BITRATE_OPTIONS = ["320", "256", "192", "128", "96"].map((b) => ({
  key: b,
  label: `${b} kbps${b === "320" ? " (best)" : b === "192" ? " (recommended)" : ""}`,
}));

const conv = {
  files: [],
  format: "mp4",
  videoQuality: "balanced",
  resolution: "original",
  audioBitrate: "192",
  sameFolder: true,
  outputDir: "",
  running: false,
  lastOutput: null,
  currentIndex: -1,
  nextId: 1,
};

function isAudioTarget() {
  return AUDIO_KEYS.includes(conv.format);
}

function formatBytes(n) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatDuration(sec) {
  if (!sec && sec !== 0) return "";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

// Why a file can't be converted to the currently selected format (or null).
function incompatibility(f) {
  if (f.error) return f.error;
  if (f.probing) return null;
  if (isAudioTarget() && !f.hasAudio) return "No audio track";
  if (!isAudioTarget() && !f.hasVideo) return "Audio only, pick an audio format";
  return null;
}

let formatDD, vqualityDD, resolutionDD, bitrateDD;

function initConverter(settings) {
  conv.format = CONVERT_FORMATS.some((f) => f.key === settings.convertFormat) ? settings.convertFormat : "mp4";
  conv.videoQuality = settings.convertVideoQuality || "balanced";
  conv.resolution = settings.convertResolution || "original";
  conv.audioBitrate = String(settings.convertAudioBitrate || "192");
  conv.sameFolder = settings.convertSameFolder !== false;
  conv.outputDir = settings.convertOutputDir || settings.outputDir || "";

  formatDD = makeDropdown({
    containerId: "format-select",
    fieldId: "format-field",
    valueId: "format-value",
    options: () => CONVERT_FORMATS,
    getValue: () => conv.format,
    onChange: (k) => {
      conv.format = k;
      window.nwgrabio.setSettings({ convertFormat: k });
      updateConvertOptionsUI();
      renderFileList();
    },
  });
  vqualityDD = makeDropdown({
    containerId: "vquality-select",
    fieldId: "vquality-field",
    valueId: "vquality-value",
    options: () => VQUALITY_OPTIONS,
    getValue: () => conv.videoQuality,
    onChange: (k) => {
      conv.videoQuality = k;
      window.nwgrabio.setSettings({ convertVideoQuality: k });
    },
  });
  resolutionDD = makeDropdown({
    containerId: "resolution-select",
    fieldId: "resolution-field",
    valueId: "resolution-value",
    options: () => RESOLUTION_OPTIONS,
    getValue: () => conv.resolution,
    onChange: (k) => {
      conv.resolution = k;
      window.nwgrabio.setSettings({ convertResolution: k });
    },
  });
  bitrateDD = makeDropdown({
    containerId: "bitrate-select",
    fieldId: "bitrate-field",
    valueId: "bitrate-value",
    options: () => BITRATE_OPTIONS,
    getValue: () => conv.audioBitrate,
    onChange: (k) => {
      conv.audioBitrate = k;
      window.nwgrabio.setSettings({ convertAudioBitrate: k });
    },
  });
  [formatDD, vqualityDD, resolutionDD, bitrateDD].forEach((d) => d.render());

  $("same-folder-check").checked = conv.sameFolder;
  $("convert-folder-input").value = conv.outputDir;
  updateFolderUI();
  updateConvertOptionsUI();
  renderFileList();

  window.nwgrabio.onConvertProgress((data) => {
    if (!conv.running || conv.currentIndex < 0) return;
    const f = conv.files[conv.currentIndex];
    if (!f) return;
    const queue = conv.files.filter((x) => x.queued);
    const pos = queue.indexOf(f);
    if (data.percent != null) {
      f.percent = data.percent;
      setConvertProgress(((pos + data.percent / 100) / queue.length) * 100);
      let text = `Converting${queue.length > 1 ? ` ${pos + 1}/${queue.length}` : ""}  ${data.percent.toFixed(1)}%`;
      if (data.speed) text += `  |  ${data.speed} speed`;
      if (data.duration) text += `  |  ${formatDuration(data.seconds)} / ${formatDuration(data.duration)}`;
      $("convert-status-text").textContent = text;
    } else {
      $("convert-status-text").textContent = `Converting${queue.length > 1 ? ` ${pos + 1}/${queue.length}` : ""}  ${formatDuration(data.seconds)} done`;
    }
    updateFileRowState(f);
  });
}

function updateConvertOptionsUI() {
  const audio = isAudioTarget();
  $("video-options").hidden = audio || conv.format === "gif";
  $("audio-options").hidden = !audio || LOSSLESS_KEYS.includes(conv.format);
  // GIF has no quality presets, but resolution still applies.
  if (conv.format === "gif") $("video-options").hidden = false;
  $("vquality-select").parentElement.style.display = conv.format === "gif" ? "none" : "";
  const fmt = CONVERT_FORMATS.find((f) => f.key === conv.format);
  $("format-hint").textContent = fmt ? fmt.hint : "";
}

function updateFolderUI() {
  $("convert-folder-row").style.opacity = conv.sameFolder ? "0.45" : "1";
  $("convert-browse-btn").disabled = conv.sameFolder;
}

async function addConvertFiles(paths) {
  if (conv.running) {
    showToast("Wait for the current conversion to finish before adding files.", "error");
    return;
  }
  const known = new Set(conv.files.map((f) => f.path.toLowerCase()));
  const fresh = [];
  for (const p of paths) {
    if (!p || known.has(p.toLowerCase())) continue;
    known.add(p.toLowerCase());
    const f = { id: conv.nextId++, path: p, name: p.split(/[\\/]/).pop(), probing: true, status: "pending" };
    conv.files.push(f);
    fresh.push(f);
  }
  if (fresh.length === 0) return;
  renderFileList();

  const results = await window.nwgrabio.probeFiles(fresh.map((f) => f.path));
  results.forEach((r) => {
    const f = fresh.find((x) => x.path === r.path);
    if (f) Object.assign(f, r, { probing: false });
  });
  fresh.forEach((f) => (f.probing = false));
  const bad = fresh.filter((f) => f.error);
  const good = fresh.length - bad.length;
  if (good) log(`Added ${good} file${good !== 1 ? "s" : ""} to convert.`);
  bad.forEach((f) => log(`Skipped ${f.name}: ${f.error}`, "error"));
  renderFileList();
}

function updateFileRowState(f) {
  const row = document.querySelector(`.file-item[data-id="${f.id}"]`);
  if (!row) return;
  const st = row.querySelector(".fstate");
  st.className = "fstate";
  const problem = incompatibility(f);
  if (f.status === "working") {
    st.classList.add("working");
    st.textContent = f.percent != null ? `${f.percent.toFixed(0)}%` : "Working...";
  } else if (f.status === "done") {
    st.classList.add("done");
    st.textContent = "Done";
  } else if (f.status === "failed") {
    st.classList.add("failed");
    st.textContent = "Failed";
  } else if (f.status === "cancelled") {
    st.textContent = "Cancelled";
  } else if (f.probing) {
    st.textContent = "Reading...";
  } else if (problem) {
    st.classList.add("failed");
    st.textContent = f.error ? "Unsupported" : "Will skip";
  } else {
    st.textContent = "Ready";
  }
  st.title = f.status === "failed" && f.errorText ? f.errorText : problem || "";
}

function renderFileList() {
  const list = $("file-list");
  list.innerHTML = "";
  const n = conv.files.length;
  list.hidden = n === 0;
  $("file-list-actions").hidden = n === 0;
  $("dropzone").classList.toggle("compact", n > 0);

  conv.files.forEach((f) => {
    const row = document.createElement("div");
    row.className = "file-item" + (f.error ? " invalid" : "");
    row.dataset.id = f.id;
    let kind = "...";
    let kindClass = "";
    if (f.error) {
      kind = "ERROR";
      kindClass = "bad";
    } else if (!f.probing) {
      kind = f.hasVideo ? "VIDEO" : "AUDIO";
      kindClass = f.hasVideo ? "" : "audio";
    }
    const meta = [];
    if (f.hasVideo && f.width && f.height) meta.push(`${f.width}x${f.height}`);
    if (f.duration) meta.push(formatDuration(f.duration));
    if (f.size != null) meta.push(formatBytes(f.size));
    row.innerHTML = `<span class="kind ${kindClass}"></span><span class="fname"></span><span class="meta"></span><span class="fstate"></span><span class="remove">&#10005;</span>`;
    row.querySelector(".kind").textContent = kind;
    row.querySelector(".fname").textContent = f.name;
    row.querySelector(".fname").title = f.path;
    row.querySelector(".meta").textContent = meta.join("  ·  ");
    const rm = row.querySelector(".remove");
    rm.title = "Remove from list";
    if (conv.running) rm.classList.add("hidden");
    rm.addEventListener("click", () => {
      if (conv.running) return;
      conv.files = conv.files.filter((x) => x.id !== f.id);
      renderFileList();
    });
    list.appendChild(row);
    updateFileRowState(f);
  });

  const ready = conv.files.filter((f) => !incompatibility(f) && !f.probing).length;
  const skip = conv.files.filter((f) => !f.probing && incompatibility(f)).length;
  let text = `${n} file${n !== 1 ? "s" : ""}`;
  if (skip) text += ` · ${skip} will be skipped`;
  $("file-count").textContent = text;

  if (!conv.running) {
    $("convert-btn").disabled = ready === 0;
    if (n === 0) $("convert-status-text").textContent = "Add files to get started";
    else if (ready === 0 && !conv.files.some((f) => f.probing)) $("convert-status-text").textContent = "None of these files can be converted to the selected format";
    else if ($("convert-status-text").dataset.finished !== "1") $("convert-status-text").textContent = `${ready} file${ready !== 1 ? "s" : ""} ready to convert`;
  }
}

function setConvertProgress(percent) {
  $("convert-progress-fill").style.width = Math.max(0, Math.min(100, percent)) + "%";
}

function setConvertRunning(running) {
  conv.running = running;
  $("convert-btn").disabled = running;
  $("convert-cancel-btn").disabled = !running;
  $("add-files-btn").disabled = running;
  $("clear-files-btn").disabled = running;
  $("dropzone").style.pointerEvents = running ? "none" : "";
  $("dropzone").style.opacity = running ? "0.5" : "";
}

async function startConvert() {
  if (conv.running) return;
  conv.files.forEach((f) => {
    f.queued = !f.probing && !incompatibility(f);
    if (f.queued) {
      f.status = "pending";
      f.percent = null;
      f.errorText = null;
    }
  });
  const queue = conv.files.filter((f) => f.queued);
  if (queue.length === 0) {
    showToast("Add at least one file that can be converted to the selected format.", "error");
    return;
  }
  const skipped = conv.files.filter((f) => !f.queued && !f.error);
  skipped.forEach((f) => log(`Skipping ${f.name}: ${incompatibility(f)}`, "accent"));

  const fmt = CONVERT_FORMATS.find((f) => f.key === conv.format);
  $("convert-status-text").dataset.finished = "";
  setConvertRunning(true);
  renderFileList();
  setConvertProgress(0);
  $("convert-open-btn").disabled = true;
  log(`Converting ${queue.length} file${queue.length !== 1 ? "s" : ""} to ${fmt.label}.`);

  let completed = 0;
  let failed = 0;
  let cancelled = false;

  for (let i = 0; i < queue.length; i++) {
    const f = queue[i];
    conv.currentIndex = conv.files.indexOf(f);
    f.status = "working";
    f.percent = null;
    updateFileRowState(f);
    $("convert-status-text").textContent = `Converting${queue.length > 1 ? ` ${i + 1}/${queue.length}` : ""}: ${f.name}`;

    const result = await window.nwgrabio.convert({
      input: f.path,
      format: conv.format,
      videoQuality: conv.videoQuality,
      resolution: conv.resolution,
      audioBitrate: conv.audioBitrate,
      sameFolder: conv.sameFolder,
      outputDir: conv.outputDir,
    });

    if (result.cancelled) {
      f.status = "cancelled";
      updateFileRowState(f);
      queue.slice(i + 1).forEach((x) => (x.status = "pending"));
      cancelled = true;
      log("Conversion cancelled. The unfinished file was removed.", "accent");
      break;
    }
    if (result.ok) {
      completed++;
      f.status = "done";
      f.output = result.file;
      conv.lastOutput = result.file;
      const outName = result.file.split(/[\\/]/).pop();
      addRecent(outName, result.file);
      log(`Converted: ${f.name} → ${outName} (${formatBytes(result.size)})`, "success");
    } else {
      failed++;
      f.status = "failed";
      f.errorText = result.error;
      log(`Could not convert ${f.name}: ${result.error}`, "error");
    }
    setConvertProgress(((i + 1) / queue.length) * 100);
    updateFileRowState(f);
  }

  conv.currentIndex = -1;
  setConvertRunning(false);
  renderFileList();
  if (completed > 0) $("convert-open-btn").disabled = false;
  setConvertProgress(completed > 0 ? 100 : 0);

  let summary;
  if (cancelled) {
    summary = completed ? `Cancelled after converting ${completed} file${completed !== 1 ? "s" : ""}` : "Cancelled";
  } else if (failed === 0) {
    summary = completed === 1 ? "Conversion complete" : `All ${completed} conversions complete`;
    showToast(`${summary}. Click Open Folder to view your files.`, "success");
  } else if (completed > 0) {
    summary = `Finished: ${completed} converted, ${failed} failed`;
    showToast(`${summary}. See the activity log for details.`, "error");
  } else {
    summary = "Conversion failed";
    showToast("Conversion failed. See the activity log for details.", "error");
  }
  $("convert-status-text").textContent = summary;
  $("convert-status-text").dataset.finished = "1";
  if (!cancelled) window.nwgrabio.notify("NWGrabio", summary);
}

function wireConverterEvents() {
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

  const pick = async () => {
    const paths = await window.nwgrabio.chooseMediaFiles();
    if (paths && paths.length) addConvertFiles(paths);
  };
  $("dropzone").addEventListener("click", pick);
  $("dropzone").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick();
    }
  });
  $("add-files-btn").addEventListener("click", pick);
  $("clear-files-btn").addEventListener("click", () => {
    if (conv.running) return;
    conv.files = [];
    $("convert-status-text").dataset.finished = "";
    renderFileList();
  });

  // Without this, dropping a file anywhere makes Electron navigate to it.
  ["dragover", "drop"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));

  const dz = $("dropzone");
  let depth = 0;
  dz.addEventListener("dragenter", (e) => {
    e.preventDefault();
    depth++;
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) dz.classList.remove("dragover");
  });
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    dz.classList.remove("dragover");
    const paths = Array.from(e.dataTransfer.files || [])
      .map((file) => window.nwgrabio.getPathForFile(file))
      .filter(Boolean);
    if (paths.length) addConvertFiles(paths);
  });
  // Dropping files anywhere on the Convert tab works too, not just the box.
  $("tab-convert").addEventListener("drop", (e) => {
    if (dz.contains(e.target)) return;
    const paths = Array.from(e.dataTransfer.files || [])
      .map((file) => window.nwgrabio.getPathForFile(file))
      .filter(Boolean);
    if (paths.length) addConvertFiles(paths);
  });

  $("same-folder-check").addEventListener("change", (e) => {
    conv.sameFolder = e.target.checked;
    window.nwgrabio.setSettings({ convertSameFolder: conv.sameFolder });
    updateFolderUI();
  });
  $("convert-browse-btn").addEventListener("click", async () => {
    const folder = await window.nwgrabio.chooseConvertFolder();
    if (folder) {
      conv.outputDir = folder;
      $("convert-folder-input").value = folder;
    }
  });

  $("convert-btn").addEventListener("click", startConvert);
  $("convert-cancel-btn").addEventListener("click", () => {
    window.nwgrabio.cancelConvert();
    $("convert-status-text").textContent = "Cancelling...";
  });
  $("convert-open-btn").addEventListener("click", () => {
    window.nwgrabio.openFolder(conv.lastOutput);
  });
}

// ---------- update check ----------

async function checkForUpdates(manual) {
  const result = await window.nwgrabio.checkForUpdates();
  if (!result || result.error) {
    if (manual) alert("Could not check for updates. Check your internet connection and try again.");
    return;
  }
  const current = result.current.split(".").map(Number);
  const latest = (result.latest || "").split(".").map(Number);
  const isNewer = latest.length && latest.some((v, i) => v > (current[i] || 0));
  if (isNewer) {
    if (confirm(`A new version of NWGrabio is available.\nYou have ${result.current}. The latest version is ${result.latest}.\n\nOpen the website to download it?`)) {
      window.nwgrabio.openExternal(result.websiteUrl);
    }
  } else if (manual) {
    alert(`You're up to date. NWGrabio ${result.current} is the latest version.`);
  }
}

// ---------- events ----------

function wireEvents() {
  wireConverterEvents();
  $("url-input").addEventListener("input", scheduleFetch);
  $("url-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const url = $("url-input").value.trim();
      if (looksLikeUrl(url)) fetchInfo(url);
    }
  });

  $("paste-btn").addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      $("url-input").value = text.trim();
      scheduleFetch();
    } catch (e) {
      /* clipboard permission denied, ignore */
    }
  });

  $("clear-btn").addEventListener("click", clearUrlField);

  $("queue-btn").addEventListener("click", () => {
    const url = $("url-input").value.trim();
    if (!looksLikeUrl(url)) {
      alert("Paste a valid link first, then click + Queue.");
      return;
    }
    state.queue.push(url);
    clearUrlField();
    updateQueueHint();
    refreshQueuePanel();
  });

  $("quality-field").addEventListener("click", (e) => {
    e.stopPropagation();
    if ($("quality-popup")) closeQualityPopup();
    else openQualityPopup();
  });

  $("playlist-check").addEventListener("change", (e) => {
    state.playlist = e.target.checked;
    window.nwgrabio.setSettings({ playlist: state.playlist });
  });

  $("subtitles-check").addEventListener("change", (e) => {
    state.subtitles = e.target.checked;
    window.nwgrabio.setSettings({ subtitles: state.subtitles });
  });

  $("browse-btn").addEventListener("click", async () => {
    const folder = await window.nwgrabio.chooseFolder();
    if (folder) {
      state.outputDir = folder;
      $("folder-input").value = folder;
    }
  });

  $("download-btn").addEventListener("click", startDownload);

  $("cancel-btn").addEventListener("click", () => {
    window.nwgrabio.cancelDownload();
    $("status-text").textContent = "Cancelling...";
    log("Cancelling download... Partial files are kept, so downloading the same link again will resume.", "accent");
  });

  $("open-folder-btn").addEventListener("click", () => {
    window.nwgrabio.openFolder(state.lastDownloadedPath);
  });

  $("footer-website").addEventListener("click", (e) => {
    e.preventDefault();
    window.nwgrabio.openExternal("https://nethumwelikada.github.io/NWGrabio/");
  });
  $("footer-github").addEventListener("click", (e) => {
    e.preventDefault();
    window.nwgrabio.openExternal("https://github.com/NethumWelikada");
  });
  $("footer-about").addEventListener("click", (e) => {
    e.preventDefault();
    $("about-overlay").hidden = false;
  });
  $("about-close").addEventListener("click", () => ($("about-overlay").hidden = true));
  $("about-website").addEventListener("click", (e) => {
    e.preventDefault();
    window.nwgrabio.openExternal("https://nethumwelikada.github.io/NWGrabio/");
  });
  $("about-github").addEventListener("click", (e) => {
    e.preventDefault();
    window.nwgrabio.openExternal("https://github.com/NethumWelikada");
  });
}

init();
