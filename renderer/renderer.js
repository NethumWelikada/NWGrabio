// NWGrabio renderer: sidebar app with Download, Convert files, History and Settings.
"use strict";

const api = window.nwgrabio;
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const ICONS = {
  video: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="15" height="14" rx="2"></rect><path d="m17 10 5-3v10l-5-3z"></path></svg>',
  audio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
  convert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"></path></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"></path></svg>',
};

const WEBSITE = "https://nethumwelikada.github.io/NWGrabio/";
const GITHUB = "https://github.com/NethumWelikada/NWGrabio";

// ======================================================================
// helpers
// ======================================================================

function baseName(p) {
  return (p || "").split(/[\\/]/).pop();
}

function formatBytes(n) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatDuration(sec) {
  if (sec == null || isNaN(sec)) return "";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function timeAgo(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  const days = Math.floor(d / 86400);
  if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;
  return new Date(ts).toLocaleDateString();
}

function looksLikeUrl(text) {
  return /^https?:\/\/\S+$/i.test((text || "").trim());
}

function log(text, cls) {
  const box = $("log-box");
  const line = el("div", "log-line" + (cls ? " " + cls : ""));
  const t = el("span", "t", new Date().toLocaleTimeString());
  line.appendChild(t);
  line.appendChild(document.createTextNode(text));
  box.appendChild(line);
  while (box.childNodes.length > 500) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function toast(text, cls, action) {
  // Don't stack the same message twice.
  Array.from($("toasts").children).forEach((c) => {
    if (c.firstChild && c.firstChild.textContent === text) c.remove();
  });
  const t = el("div", "toast" + (cls ? " " + cls : ""));
  t.appendChild(el("span", null, text));
  if (action) {
    const a = el("a", null, action.label);
    a.href = "#";
    a.addEventListener("click", (e) => {
      e.preventDefault();
      action.run();
      t.remove();
    });
    t.appendChild(a);
  }
  $("toasts").appendChild(t);
  setTimeout(() => t.remove(), action ? 7000 : 4500);
  while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
}

// ---------- popover menu (used by quality "More" and the selects) ----------

let popoverOwner = null;

function openPopover(anchor, items, onPick) {
  const pop = $("popover");
  if (popoverOwner === anchor && !pop.hidden) {
    closePopover();
    return;
  }
  pop.innerHTML = "";
  items.forEach((it) => {
    const b = el("button", "pop-item" + (it.active ? " active" : ""));
    b.appendChild(el("span", null, it.label));
    if (it.sub) b.appendChild(el("span", "pi-sub", it.sub));
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      closePopover();
      onPick(it.key);
    });
    pop.appendChild(b);
  });
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.minWidth = Math.max(160, r.width) + "px";
  const h = pop.offsetHeight;
  const below = r.bottom + 4 + h < window.innerHeight;
  pop.style.top = (below ? r.bottom + 4 : r.top - 4 - h) + "px";
  pop.style.left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8) + "px";
  popoverOwner = anchor;
}

function closePopover() {
  $("popover").hidden = true;
  popoverOwner = null;
}

document.addEventListener("click", (e) => {
  if (!$("popover").hidden && !$("popover").contains(e.target) && popoverOwner && !popoverOwner.contains(e.target)) closePopover();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePopover();
});
window.addEventListener("resize", closePopover);

function makeSelect(containerId, getOptions, getValue, onChange) {
  const box = $(containerId);
  const btn = el("button", "select-btn");
  const label = el("span");
  btn.appendChild(label);
  btn.appendChild(el("span", "caret", "▾"));
  box.appendChild(btn);
  const render = () => {
    const opt = getOptions().find((o) => o.key === getValue());
    label.textContent = opt ? opt.label : "";
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openPopover(btn, getOptions().map((o) => ({ ...o, active: o.key === getValue() })), (k) => {
      onChange(k);
      render();
    });
  });
  render();
  return { render };
}

// ======================================================================
// navigation
// ======================================================================

let currentView = "download";

function showView(name) {
  currentView = name;
  document.querySelectorAll(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.view === name));
  ["download", "search", "convert", "history", "settings"].forEach((v) => ($(`view-${v}`).hidden = v !== name));
  document.body.classList.toggle("on-convert", name === "convert");
  closePopover();
  if (name === "history") renderHistory();
  if (name === "search") setTimeout(() => $("search-input").focus(), 0);
}

// ======================================================================
// settings state
// ======================================================================

const settings = {};

function saveSetting(key, value) {
  settings[key] = value;
  api.setSettings({ [key]: value });
}

// ======================================================================
// DOWNLOAD
// ======================================================================

const VIDEO_QUALITIES = [
  { key: "best", label: "Best", sub: "up to 8K", main: true },
  { key: "4k", label: "4K", sub: "2160p", main: true },
  { key: "1080p", label: "1080p", sub: "Full HD", main: true },
  { key: "720p", label: "720p", sub: "HD", main: true },
  { key: "8k", label: "8K", sub: "4320p" },
  { key: "2k", label: "2K", sub: "1440p" },
  { key: "480p", label: "480p", sub: "SD" },
  { key: "360p", label: "360p", sub: "Low" },
];

const dl = {
  items: [],
  running: false,
  nextId: 1,
  preview: null, // { url, info }
};

function isAudioMode() {
  return settings.quality === "audio";
}

function renderTypeAndQuality() {
  const audio = isAudioMode();
  $("type-video").classList.toggle("active", !audio);
  $("type-audio").classList.toggle("active", audio);
  $("type-video").setAttribute("aria-checked", String(!audio));
  $("type-audio").setAttribute("aria-checked", String(audio));
  $("quality-group").style.visibility = audio ? "hidden" : "";

  const chips = $("quality-chips");
  chips.innerHTML = "";
  const vq = settings.videoQuality || "best";
  VIDEO_QUALITIES.filter((q) => q.main).forEach((q) => {
    const c = el("button", "chip" + (q.key === vq ? " active" : ""), q.label);
    c.setAttribute("role", "radio");
    c.setAttribute("aria-checked", String(q.key === vq));
    c.title = q.sub;
    c.addEventListener("click", () => setVideoQuality(q.key));
    chips.appendChild(c);
  });
  const extra = VIDEO_QUALITIES.find((q) => !q.main && q.key === vq);
  const more = el("button", "chip" + (extra ? " active" : ""), (extra ? extra.label : "More") + " ▾");
  more.id = "quality-more";
  more.setAttribute("aria-label", "More qualities");
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    openPopover(
      more,
      VIDEO_QUALITIES.filter((q) => !q.main).map((q) => ({ key: q.key, label: q.label, sub: q.sub, active: q.key === vq })),
      setVideoQuality
    );
  });
  chips.appendChild(more);
  updateDownloadButton();
}

function setVideoQuality(key) {
  saveSetting("videoQuality", key);
  saveSetting("quality", key);
  renderTypeAndQuality();
}

function setType(audio) {
  saveSetting("quality", audio ? "audio" : settings.videoQuality || "best");
  renderTypeAndQuality();
}

function renderFolderLink() {
  const dir = settings.outputDir || "";
  $("folder-link").textContent = baseName(dir) || dir || "Downloads";
  $("folder-link").title = dir;
  $("set-download-folder").textContent = dir;
}

// ---------- link preview ----------

let fetchTimer = null;
let fetchSeq = 0;

function onUrlInput() {
  const url = $("url-input").value.trim();
  $("clear-btn").hidden = !url;
  if (fetchTimer) clearTimeout(fetchTimer);
  if (!looksLikeUrl(url)) {
    if (!url) hidePreview();
    updateDownloadButton();
    return;
  }
  fetchTimer = setTimeout(() => loadPreview(url), 600);
  updateDownloadButton();
}

function hidePreview() {
  dl.preview = null;
  $("preview").hidden = true;
}

async function loadPreview(url) {
  if (dl.preview && dl.preview.url === url) return;
  const seq = ++fetchSeq;
  dl.preview = { url, info: null, loading: true };
  const p = $("preview");
  p.hidden = false;
  p.classList.remove("error");
  $("preview-title").textContent = "Fetching video information…";
  $("preview-meta").textContent = "";
  $("preview-thumb").style.backgroundImage = "";
  $("preview-thumb").classList.remove("has-img");
  $("preview-duration").hidden = true;
  try {
    const info = await api.fetchInfo(url);
    if (seq !== fetchSeq) return;
    dl.preview = { url, info };
    $("preview-title").textContent = info.title;
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {}
    $("preview-meta").textContent = [info.uploader, host].filter(Boolean).join(" · ");
    if (info.duration) {
      $("preview-duration").textContent = formatDuration(info.duration);
      $("preview-duration").hidden = false;
    }
    if (info.thumbnail && /^https?:\/\//i.test(info.thumbnail)) {
      $("preview-thumb").style.backgroundImage = `url("${info.thumbnail.replace(/"/g, "%22")}")`;
      $("preview-thumb").classList.add("has-img");
    }
    // Fill in the title of any queued copy of this link too.
    dl.items.forEach((it) => {
      if (it.url === url && !it.title) {
        it.title = info.title;
        it.thumb = info.thumbnail;
      }
    });
    renderQueue();
  } catch (e) {
    if (seq !== fetchSeq) return;
    dl.preview = { url, info: null, error: true };
    p.classList.add("error");
    $("preview-title").textContent = "Couldn't load details for this link";
    $("preview-meta").textContent = "You can still try downloading it. Check the link if it fails.";
    log("Fetch info failed: " + e.message, "error");
  }
}

function clearUrl() {
  $("url-input").value = "";
  $("clear-btn").hidden = true;
  hidePreview();
  updateDownloadButton();
}

// ---------- queue ----------

// opts: { title, thumb, audio } — the video/audio choice is fixed when the
// link is added, so a search result queued as MP3 stays MP3.
function addToQueue(url, opts = {}) {
  const audio = opts.audio != null ? !!opts.audio : isAudioMode();
  const item = {
    id: dl.nextId++,
    url,
    title: opts.title || null,
    thumb: opts.thumb || null,
    audio,
    quality: audio ? "audio" : settings.videoQuality || "best",
    status: "waiting",
    percent: 0,
  };
  if (item.title) {
    /* already known (search result) */
  } else if (dl.preview && dl.preview.url === url && dl.preview.info) {
    item.title = dl.preview.info.title;
    item.thumb = dl.preview.info.thumbnail;
  } else {
    // Load the title in the background so the queue reads nicely.
    api.fetchInfo(url).then(
      (info) => {
        item.title = info.title;
        item.thumb = info.thumbnail;
        renderQueue();
      },
      () => {}
    );
  }
  dl.items.push(item);
  renderQueue();
  return item;
}

function waitingCount() {
  return dl.items.filter((i) => i.status === "waiting").length;
}

function updateDownloadButton() {
  const hasUrl = looksLikeUrl($("url-input").value);
  const waiting = waitingCount();
  let label = isAudioMode() ? "Download audio" : "Download";
  if (!hasUrl && waiting > 0 && !dl.running) label = `Start queue (${waiting})`;
  $("download-btn-label").textContent = label;
  $("download-btn").disabled = !hasUrl && (waiting === 0 || dl.running);
}

function renderQueue() {
  const list = $("queue-list");
  list.innerHTML = "";
  dl.items.forEach((it) => list.appendChild(queueRow(it)));
  const n = dl.items.length;
  $("queue-title").textContent = n ? `QUEUE · ${n}` : "QUEUE";
  $("queue-empty").hidden = n > 0;
  $("clear-finished").hidden = !dl.items.some((i) => ["done", "failed", "cancelled"].includes(i.status));
  const active = dl.items.filter((i) => i.status === "waiting" || i.status === "working").length;
  $("nav-badge-download").hidden = active === 0;
  $("nav-badge-download").textContent = active;
  updateDownloadButton();
}

function queueRow(it) {
  const row = el("div", "item" + (it.status === "working" ? " working" : "") + (it.status === "cancelled" ? " muted" : ""));
  row.dataset.id = it.id;

  const thumb = el("div", "item-thumb");
  if (it.thumb && /^https?:\/\//i.test(it.thumb)) thumb.style.backgroundImage = `url("${it.thumb.replace(/"/g, "%22")}")`;
  else thumb.innerHTML = it.audio ? ICONS.audio : ICONS.video;
  row.appendChild(thumb);

  const main = el("div", "item-main");
  const top = el("div", "item-top");
  const name = el("span", "item-name", it.title || it.url);
  name.title = it.url;
  top.appendChild(name);
  const state = el("span", "item-state");
  top.appendChild(state);
  main.appendChild(top);

  if (it.status === "working") {
    const bar = el("div", "bar" + (it.indeterminate ? " indeterminate" : ""));
    const fill = el("div");
    fill.style.width = (it.percent || 0) + "%";
    bar.appendChild(fill);
    main.appendChild(bar);
    let s = it.statusText || (it.percent ? `${it.percent.toFixed(1)}%` : "Starting…");
    if (!it.statusText && it.percent) {
      if (it.speed) s += ` · ${it.speed}`;
      if (it.eta) s += ` · ${it.eta} left`;
    }
    state.textContent = s;
  } else if (it.status === "done") {
    state.textContent = "Done";
    state.classList.add("done");
    if (it.file) main.appendChild(el("div", "item-sub", baseName(it.file)));
  } else if (it.status === "failed") {
    state.textContent = "Failed";
    state.classList.add("failed");
    const err = el("div", "item-sub err", shortError(it.error));
    err.title = it.error || "";
    main.appendChild(err);
  } else if (it.status === "cancelled") {
    state.textContent = "Cancelled";
  } else {
    state.textContent = it.audio ? "Waiting · MP3" : "Waiting";
  }
  row.appendChild(main);

  const actions = el("div", "item-actions");
  if (it.status === "working") {
    actions.appendChild(iconButton("✕", "Cancel download", () => cancelDownload()));
  } else if (it.status === "done") {
    actions.appendChild(textButton("Show", () => api.openFolder(it.file)));
  } else if (it.status === "failed" || it.status === "cancelled") {
    actions.appendChild(
      textButton("Retry", () => {
        it.status = "waiting";
        it.error = null;
        it.percent = 0;
        renderQueue();
        processQueue();
      })
    );
    actions.appendChild(iconButton("✕", "Remove", () => removeItem(it)));
  } else {
    actions.appendChild(iconButton("✕", "Remove from queue", () => removeItem(it)));
  }
  row.appendChild(actions);
  return row;
}

function shortError(err) {
  if (!err) return "Something went wrong.";
  const line = err.split(/\r?\n/).filter((l) => /error/i.test(l)).pop() || err.split(/\r?\n/).pop();
  return line.replace(/^ERROR:\s*/i, "").slice(0, 220);
}

function iconButton(text, label, onClick) {
  const b = el("button", "icon-btn bordered", text);
  b.setAttribute("aria-label", label);
  b.title = label;
  b.addEventListener("click", onClick);
  return b;
}

function textButton(text, onClick) {
  const b = el("button", "btn secondary small", text);
  b.addEventListener("click", onClick);
  return b;
}

function removeItem(it) {
  dl.items = dl.items.filter((x) => x !== it);
  renderQueue();
}

function updateWorkingRow(it) {
  // Cheap in-place update during progress so the list doesn't flicker.
  const row = document.querySelector(`#queue-list .item[data-id="${it.id}"]`);
  if (!row) return renderQueue();
  row.replaceWith(queueRow(it));
}

function currentItem() {
  return dl.items.find((i) => i.status === "working");
}

function cancelDownload() {
  api.cancelDownload();
  const it = currentItem();
  if (it) {
    it.statusText = "Cancelling…";
    updateWorkingRow(it);
  }
  log("Cancelling download… partial files are kept, so retrying the same link resumes it.", "accent");
}

function onDownloadClick() {
  const url = $("url-input").value.trim();
  if (looksLikeUrl(url)) {
    addToQueue(url);
    clearUrl();
  } else if (url) {
    toast("That doesn't look like a link. It should start with http:// or https://", "error");
    return;
  }
  processQueue();
}

async function processQueue() {
  if (dl.running) return;
  if (waitingCount() === 0) return;
  dl.running = true;
  renderQueue();

  let completed = 0;
  let failed = 0;
  let cancelled = false;

  let it;
  while ((it = dl.items.find((i) => i.status === "waiting"))) {
    it.status = "working";
    it.percent = 0;
    it.statusText = null;
    it.indeterminate = false;
    renderQueue();
    log(`Downloading: ${it.title || it.url}`);

    const result = await api.download({
      url: it.url,
      quality: it.quality,
      outputDir: settings.outputDir,
      playlist: !!settings.playlist,
      subtitles: !!settings.subtitles,
      wantsAudioOnly: it.audio,
    });
    it.indeterminate = false;
    it.statusText = null;

    if (result.cancelled) {
      it.status = "cancelled";
      cancelled = true;
      log("Download cancelled.", "accent");
      renderQueue();
      break;
    }
    if (result.ok) {
      completed++;
      it.status = "done";
      it.file = result.file || null;
      const name = it.file ? baseName(it.file) : it.title || "Download";
      api.addHistory({ name, path: it.file, kind: "download", detail: it.url });
      log(`Saved: ${name}`, "success");
    } else {
      failed++;
      it.status = "failed";
      it.error = result.error;
      log(`Download failed: ${result.error}`, "error");
    }
    renderQueue();
  }

  dl.running = false;
  renderQueue();
  onBusyChanged();

  let summary = null;
  if (cancelled) summary = null;
  else if (failed === 0 && completed > 0) {
    summary = completed === 1 ? "Download complete" : `All ${completed} downloads complete`;
    toast(summary, "success", { label: "Open folder", run: () => api.openFolder(lastDoneFile()) });
  } else if (completed > 0) {
    summary = `${completed} downloaded, ${failed} failed`;
    toast(summary + ". See the queue for details.", "error");
  } else if (failed > 0) {
    summary = "Download failed";
    toast("Download failed. See the queue for details.", "error");
  }
  if (summary) api.notify("NWGrabio", summary);
}

function lastDoneFile() {
  const done = dl.items.filter((i) => i.status === "done" && i.file);
  return done.length ? done[done.length - 1].file : null;
}

function wireDownload() {
  api.onProgress((data) => {
    const it = currentItem();
    if (!it) return;
    it.percent = data.percent;
    it.speed = data.speed;
    it.eta = data.eta;
    it.indeterminate = false;
    if (it.statusText && it.statusText !== "Cancelling…") it.statusText = null;
    updateWorkingRow(it);
  });
  api.onStatus((text) => {
    const it = currentItem();
    if (!it) return;
    it.statusText = text.length > 60 ? text.slice(0, 57) + "…" : text;
    if (/processing|merging/i.test(text)) it.indeterminate = true;
    log(text, "accent");
    updateWorkingRow(it);
  });

  $("url-input").addEventListener("input", onUrlInput);
  $("url-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onDownloadClick();
    }
  });
  $("clear-btn").addEventListener("click", (e) => {
    e.preventDefault();
    clearUrl();
    $("url-input").focus();
  });
  $("paste-btn").addEventListener("click", async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      $("url-input").value = text;
      onUrlInput();
      if (!looksLikeUrl(text)) toast("Your clipboard doesn't contain a link.", "error");
    } catch (e) {
      toast("Couldn't read the clipboard. Paste with Ctrl+V instead.", "error");
    }
  });
  $("queue-btn").addEventListener("click", () => {
    const url = $("url-input").value.trim();
    if (!looksLikeUrl(url)) {
      toast("Paste a link first, then click + Queue.", "error");
      return;
    }
    addToQueue(url);
    clearUrl();
    toast("Added to the queue. Click Download or Start queue when ready.");
  });
  $("download-btn").addEventListener("click", onDownloadClick);
  $("type-video").addEventListener("click", () => setType(false));
  $("type-audio").addEventListener("click", () => setType(true));
  $("playlist-check").addEventListener("change", (e) => saveSetting("playlist", e.target.checked));
  $("subtitles-check").addEventListener("change", (e) => saveSetting("subtitles", e.target.checked));
  $("folder-link").addEventListener("click", (e) => {
    e.preventDefault();
    api.openFolder(null);
  });
  const chooseDownloadFolder = async (e) => {
    if (e) e.preventDefault();
    const folder = await api.chooseFolder();
    if (folder) {
      settings.outputDir = folder;
      renderFolderLink();
    }
  };
  $("browse-btn").addEventListener("click", chooseDownloadFolder);
  $("set-download-browse").addEventListener("click", chooseDownloadFolder);
  $("clear-finished").addEventListener("click", (e) => {
    e.preventDefault();
    dl.items = dl.items.filter((i) => i.status === "waiting" || i.status === "working");
    renderQueue();
  });
}

// ======================================================================
// CONVERT
// ======================================================================

const CONVERT_FORMATS = [
  { key: "mp4", label: "MP4", kind: "video", hint: "Plays everywhere: Windows, Mac, phones, TVs and browsers." },
  { key: "mkv", label: "MKV", kind: "video", hint: "Flexible container, good for archiving. Plays in VLC and most modern players." },
  { key: "mov", label: "MOV", kind: "video", hint: "QuickTime format, good for iPhone, Mac and video editing apps." },
  { key: "webm", label: "WEBM", kind: "video", hint: "Small, high quality web video (VP9). Takes longer to convert." },
  { key: "avi", label: "AVI", kind: "video", hint: "Older format for legacy players, DVD players and devices." },
  { key: "gif", label: "GIF", kind: "video", hint: "Animated image, no sound. Best for short clips (max 640px wide unless you pick a resolution)." },
  { key: "mp3", label: "MP3", kind: "audio", hint: "The most compatible audio format. Also pulls the sound out of videos." },
  { key: "m4a", label: "M4A", kind: "audio", hint: "AAC audio: great quality at small sizes. Ideal for Apple devices." },
  { key: "wav", label: "WAV", kind: "audio", hint: "Exact, uncompressed quality. Large files." },
  { key: "flac", label: "FLAC", kind: "audio", hint: "Lossless: exact quality at roughly half the size of WAV." },
  { key: "ogg", label: "OGG", kind: "audio", hint: "Open format (Vorbis) with good quality. Popular for games." },
  { key: "opus", label: "OPUS", kind: "audio", hint: "Best quality at low bitrates. Great for voice and podcasts." },
];
const LOSSLESS = ["wav", "flac"];
const VQUALITY = [
  { key: "high", label: "High" },
  { key: "balanced", label: "Balanced" },
  { key: "small", label: "Small" },
];
const RESOLUTIONS = [
  { key: "original", label: "Keep original" },
  { key: "2160", label: "4K (2160p)" },
  { key: "1440", label: "2K (1440p)" },
  { key: "1080", label: "Full HD (1080p)" },
  { key: "720", label: "HD (720p)" },
  { key: "480", label: "SD (480p)" },
  { key: "360", label: "Low (360p)" },
];
const BITRATES = ["320", "256", "192", "128", "96"].map((b) => ({
  key: b,
  label: `${b} kbps${b === "320" ? " (best)" : b === "192" ? " (recommended)" : ""}`,
}));

const conv = { files: [], running: false, nextId: 1, current: null, lastOutput: null };
let resolutionSel, bitrateSel;

function convFormat() {
  return CONVERT_FORMATS.find((f) => f.key === settings.convertFormat) || CONVERT_FORMATS[0];
}

function isAudioTarget() {
  return convFormat().kind === "audio";
}

function incompatibility(f) {
  if (f.error) return f.error;
  if (f.probing) return null;
  if (isAudioTarget() && !f.hasAudio) return "No audio track";
  if (!isAudioTarget() && !f.hasVideo) return "Audio only, pick an audio format";
  return null;
}

function renderFormatPanel() {
  const fmt = convFormat();
  ["video", "audio"].forEach((kind) => {
    const grid = $(`${kind}-formats`);
    grid.innerHTML = "";
    CONVERT_FORMATS.filter((f) => f.kind === kind).forEach((f) => {
      const b = el("button", "fmt" + (f.key === fmt.key ? " active" : ""), f.label);
      b.setAttribute("aria-pressed", String(f.key === fmt.key));
      b.addEventListener("click", () => {
        if (conv.running) return;
        saveSetting("convertFormat", f.key);
        renderFormatPanel();
        renderFiles();
      });
      grid.appendChild(b);
    });
  });
  $("format-hint").textContent = fmt.hint;
  const audio = fmt.kind === "audio";
  $("video-options").hidden = audio;
  $("vquality-wrap").hidden = fmt.key === "gif";
  $("audio-options").hidden = !audio || LOSSLESS.includes(fmt.key);

  const seg = $("vquality-seg");
  seg.innerHTML = "";
  VQUALITY.forEach((q) => {
    const b = el("button", "seg" + (q.key === (settings.convertVideoQuality || "balanced") ? " active" : ""), q.label);
    b.addEventListener("click", () => {
      saveSetting("convertVideoQuality", q.key);
      renderFormatPanel();
    });
    seg.appendChild(b);
  });
}

function renderConvertFolder() {
  const same = settings.convertSameFolder !== false;
  $("same-folder-check").checked = same;
  $("set-same-folder").checked = same;
  $("convert-folder-row").hidden = same;
  const dir = settings.convertOutputDir || "";
  $("convert-folder-path").textContent = dir.length > 34 ? "…" + dir.slice(-33) : dir;
  $("convert-folder-path").title = settings.convertOutputDir || "";
  $("set-convert-folder").textContent = settings.convertOutputDir || "";
}

async function addConvertFiles(paths) {
  if (conv.running) {
    toast("Wait for the current conversion to finish before adding files.", "error");
    return;
  }
  const known = new Set(conv.files.map((f) => f.path.toLowerCase()));
  const fresh = [];
  for (const p of paths) {
    if (!p || known.has(p.toLowerCase())) continue;
    known.add(p.toLowerCase());
    const f = { id: conv.nextId++, path: p, name: baseName(p), probing: true, status: "pending" };
    conv.files.push(f);
    fresh.push(f);
  }
  if (!fresh.length) return;
  renderFiles();
  const results = await api.probeFiles(fresh.map((f) => f.path));
  results.forEach((r) => {
    const f = fresh.find((x) => x.path === r.path);
    if (f) Object.assign(f, r);
  });
  fresh.forEach((f) => (f.probing = false));
  const bad = fresh.filter((f) => f.error);
  const good = fresh.length - bad.length;
  if (good) log(`Added ${good} file${good !== 1 ? "s" : ""} to convert.`);
  bad.forEach((f) => log(`Skipped ${f.name}: ${f.error}`, "error"));
  renderFiles();
}

function fileRow(f) {
  const problem = incompatibility(f);
  const row = el("div", "item" + (f.status === "working" ? " working" : "") + (problem && f.status === "pending" ? " muted" : ""));
  row.dataset.id = f.id;

  let tagClass = "wait";
  let tagText = "…";
  if (f.error) [tagClass, tagText] = ["bad", "ERROR"];
  else if (!f.probing && problem && f.status === "pending") [tagClass, tagText] = ["skip", "SKIP"];
  else if (!f.probing) [tagClass, tagText] = f.hasVideo ? ["video", "VIDEO"] : ["audio", "AUDIO"];
  row.appendChild(el("span", "tag " + tagClass, tagText));

  const main = el("div", "item-main");
  const top = el("div", "item-top");
  const name = el("span", "item-name", f.name);
  name.title = f.path;
  top.appendChild(name);
  const state = el("span", "item-state");
  top.appendChild(state);
  main.appendChild(top);

  const meta = [];
  if (f.hasVideo && f.width && f.height) meta.push(`${f.width}×${f.height}`);
  if (f.duration) meta.push(formatDuration(f.duration));
  if (f.size != null) meta.push(formatBytes(f.size));

  if (f.status === "working") {
    state.textContent = f.percent != null ? `${f.percent.toFixed(0)}%${f.speed ? ` · ${f.speed} speed` : ""}` : "Working…";
    const bar = el("div", "bar");
    const fill = el("div");
    fill.style.width = (f.percent || 0) + "%";
    bar.appendChild(fill);
    main.appendChild(bar);
  } else if (f.status === "done") {
    state.textContent = `Done · ${formatBytes(f.outSize)}`;
    state.classList.add("done");
    main.appendChild(el("div", "item-sub", "→ " + baseName(f.output)));
  } else if (f.status === "failed") {
    state.textContent = "Failed";
    state.classList.add("failed");
    const err = el("div", "item-sub err", f.errorText || "");
    main.appendChild(err);
  } else if (f.status === "cancelled") {
    state.textContent = "Cancelled";
    main.appendChild(el("div", "item-sub", meta.join(" · ")));
  } else if (f.probing) {
    state.textContent = "Reading…";
  } else if (problem) {
    state.textContent = problem;
    state.classList.add("warn");
    if (!f.error) main.appendChild(el("div", "item-sub", meta.join(" · ")));
  } else {
    state.textContent = "Ready";
    main.appendChild(el("div", "item-sub", meta.join(" · ")));
  }
  row.appendChild(main);

  const actions = el("div", "item-actions");
  if (f.status === "done") actions.appendChild(textButton("Show", () => api.openFolder(f.output)));
  if (f.status === "working") actions.appendChild(iconButton("✕", "Cancel conversion", cancelConvert));
  else if (!conv.running)
    actions.appendChild(
      iconButton("✕", "Remove from list", () => {
        conv.files = conv.files.filter((x) => x !== f);
        renderFiles();
      })
    );
  row.appendChild(actions);
  return row;
}

function renderFiles() {
  const list = $("file-list");
  list.innerHTML = "";
  conv.files.forEach((f) => list.appendChild(fileRow(f)));
  const n = conv.files.length;
  $("files-head").hidden = n === 0;
  $("dropzone").classList.toggle("big", n === 0);
  $("dz-title").textContent = n === 0 ? "Drop video or audio files here" : "Drop more files here";
  const skip = conv.files.filter((f) => !f.probing && incompatibility(f)).length;
  $("file-count").textContent = `FILES · ${n}` + (skip ? ` · ${skip} will be skipped` : "");
  $("clear-files-btn").hidden = conv.running;

  const ready = conv.files.filter((f) => !f.probing && !incompatibility(f)).length;
  const active = conv.running ? conv.files.filter((f) => f.queued && (f.status === "pending" || f.status === "working")).length : 0;
  $("nav-badge-convert").hidden = active === 0;
  $("nav-badge-convert").textContent = active;

  if (!conv.running) {
    $("convert-btn").disabled = ready === 0;
    $("convert-btn").textContent = ready > 0 ? `Convert ${ready} file${ready !== 1 ? "s" : ""}` : "Convert";
    if (!conv.finishedText) {
      $("convert-status-text").textContent =
        n === 0
          ? "Add files to get started"
          : ready === 0 && !conv.files.some((f) => f.probing)
          ? "None of these files can be converted to " + convFormat().label
          : `${ready} ready → ${convFormat().label}`;
    }
  }
}

function updateFileRow(f) {
  const row = document.querySelector(`#file-list .item[data-id="${f.id}"]`);
  if (row) row.replaceWith(fileRow(f));
}

function setConvertRunning(on) {
  conv.running = on;
  $("convert-btn").hidden = on;
  $("convert-cancel-btn").hidden = !on;
  $("convert-progress").hidden = !on;
  $("dropzone").classList.toggle("disabled", on);
  onBusyChanged();
}

function cancelConvert() {
  api.cancelConvert();
  $("convert-status-text").textContent = "Cancelling…";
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
  if (!queue.length) {
    toast("Add at least one file that can be converted to " + convFormat().label + ".", "error");
    return;
  }
  conv.files.filter((f) => !f.queued && !f.error).forEach((f) => log(`Skipping ${f.name}: ${incompatibility(f)}`, "accent"));

  const fmt = convFormat();
  conv.finishedText = null;
  setConvertRunning(true);
  renderFiles();
  $("convert-progress-fill").style.width = "0%";
  log(`Converting ${queue.length} file${queue.length !== 1 ? "s" : ""} to ${fmt.label}.`);

  let completed = 0;
  let failed = 0;
  let cancelled = false;

  for (let i = 0; i < queue.length; i++) {
    const f = queue[i];
    conv.current = { file: f, index: i, total: queue.length };
    f.status = "working";
    f.percent = null;
    updateFileRow(f);
    $("convert-status-text").textContent = `Converting ${i + 1} of ${queue.length}: ${f.name}`;

    const result = await api.convert({
      input: f.path,
      format: fmt.key,
      videoQuality: settings.convertVideoQuality || "balanced",
      resolution: settings.convertResolution || "original",
      audioBitrate: settings.convertAudioBitrate || "192",
      sameFolder: settings.convertSameFolder !== false,
      outputDir: settings.convertOutputDir,
    });

    if (result.cancelled) {
      f.status = "cancelled";
      cancelled = true;
      log("Conversion cancelled. The unfinished file was removed.", "accent");
      updateFileRow(f);
      break;
    }
    if (result.ok) {
      completed++;
      f.status = "done";
      f.output = result.file;
      f.outSize = result.size;
      conv.lastOutput = result.file;
      api.addHistory({ name: baseName(result.file), path: result.file, kind: "convert", detail: `${f.name} → ${fmt.label}` });
      log(`Converted: ${f.name} → ${baseName(result.file)} (${formatBytes(result.size)})`, "success");
    } else {
      failed++;
      f.status = "failed";
      f.errorText = result.error;
      log(`Could not convert ${f.name}: ${result.error}`, "error");
    }
    $("convert-progress-fill").style.width = ((i + 1) / queue.length) * 100 + "%";
    updateFileRow(f);
  }

  conv.current = null;
  queue.forEach((f) => (f.queued = false));
  setConvertRunning(false);

  let summary;
  if (cancelled) summary = completed ? `Cancelled after ${completed} file${completed !== 1 ? "s" : ""}` : "Cancelled";
  else if (failed === 0) {
    summary = completed === 1 ? "Conversion complete" : `All ${completed} conversions complete`;
    toast(summary, "success", { label: "Open folder", run: () => api.openFolder(conv.lastOutput) });
  } else if (completed > 0) {
    summary = `${completed} converted, ${failed} failed`;
    toast(summary + ". See the file list for details.", "error");
  } else {
    summary = "Conversion failed";
    toast("Conversion failed. See the file list for details.", "error");
  }
  conv.finishedText = summary;
  $("convert-status-text").textContent = summary;
  renderFiles();
  if (!cancelled) api.notify("NWGrabio", summary);
}

function wireConvert() {
  resolutionSel = makeSelect(
    "resolution-select",
    () => RESOLUTIONS,
    () => settings.convertResolution || "original",
    (k) => saveSetting("convertResolution", k)
  );
  bitrateSel = makeSelect(
    "bitrate-select",
    () => BITRATES,
    () => String(settings.convertAudioBitrate || "192"),
    (k) => saveSetting("convertAudioBitrate", k)
  );

  api.onConvertProgress((data) => {
    if (!conv.running || !conv.current) return;
    const { file: f, index, total } = conv.current;
    if (data.percent != null) {
      f.percent = data.percent;
      $("convert-progress-fill").style.width = ((index + data.percent / 100) / total) * 100 + "%";
    }
    f.speed = data.speed;
    let text = `Converting ${index + 1} of ${total}`;
    if (data.duration) text += ` · ${formatDuration(data.seconds)} / ${formatDuration(data.duration)}`;
    $("convert-status-text").textContent = text;
    updateFileRow(f);
  });

  const pick = async () => {
    const paths = await api.chooseMediaFiles();
    if (paths && paths.length) addConvertFiles(paths);
  };
  $("dropzone").addEventListener("click", pick);
  $("dropzone").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick();
    }
  });
  $("clear-files-btn").addEventListener("click", (e) => {
    e.preventDefault();
    if (conv.running) return;
    conv.files = [];
    conv.finishedText = null;
    renderFiles();
  });

  // Without this, dropping a file anywhere makes Electron navigate to it.
  ["dragover", "drop"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
  const dz = $("dropzone");
  let depth = 0;
  const pathsFrom = (e) =>
    Array.from((e.dataTransfer && e.dataTransfer.files) || [])
      .map((file) => api.getPathForFile(file))
      .filter(Boolean);
  dz.addEventListener("dragenter", (e) => {
    e.preventDefault();
    depth++;
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (!depth) dz.classList.remove("dragover");
  });
  // Files can be dropped anywhere on the Convert screen, or anywhere in
  // the app (it switches to Convert automatically).
  document.addEventListener("drop", (e) => {
    depth = 0;
    dz.classList.remove("dragover");
    const paths = pathsFrom(e);
    if (!paths.length) return;
    if (currentView !== "convert") showView("convert");
    addConvertFiles(paths);
  });

  $("same-folder-check").addEventListener("change", (e) => {
    saveSetting("convertSameFolder", e.target.checked);
    renderConvertFolder();
  });
  $("set-same-folder").addEventListener("change", (e) => {
    saveSetting("convertSameFolder", e.target.checked);
    renderConvertFolder();
  });
  const chooseConvertFolder = async () => {
    const folder = await api.chooseConvertFolder();
    if (folder) {
      settings.convertOutputDir = folder;
      renderConvertFolder();
    }
  };
  $("convert-browse-btn").addEventListener("click", chooseConvertFolder);
  $("set-convert-browse").addEventListener("click", chooseConvertFolder);
  $("convert-btn").addEventListener("click", startConvert);
  $("convert-cancel-btn").addEventListener("click", cancelConvert);
}

// ======================================================================
// SEARCH (+ built-in player)
// ======================================================================

const PAGE_SIZE = 20;
const srch = {
  source: "youtube", // youtube | soundcloud
  query: "",
  results: [],
  seen: new Set(),
  next: 1,
  loading: false,
  searchId: 0,
  playing: null,
};

function formatViews(n) {
  if (n == null) return "";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B views`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M views`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K views`;
  return `${n} view${n === 1 ? "" : "s"}`;
}

function setSource(src) {
  srch.source = src;
  saveSetting("searchSource", src);
  $("src-youtube").classList.toggle("active", src === "youtube");
  $("src-soundcloud").classList.toggle("active", src === "soundcloud");
  $("src-youtube").setAttribute("aria-checked", String(src === "youtube"));
  $("src-soundcloud").setAttribute("aria-checked", String(src === "soundcloud"));
  $("newest-wrap").hidden = src !== "youtube";
  $("search-input").placeholder = src === "youtube" ? "Search YouTube…" : "Search SoundCloud…";
}

function renderRecentSearches() {
  const box = $("recent-searches");
  box.innerHTML = "";
  const list = settings.recentSearches || [];
  if (!list.length) return;
  box.appendChild(el("span", "rs-label", "Recent:"));
  list.slice(0, 6).forEach((q) => {
    const c = el("button", "rs-chip", q);
    c.type = "button";
    c.addEventListener("click", () => {
      $("search-input").value = q;
      $("search-clear").hidden = false;
      runSearch(true);
    });
    box.appendChild(c);
  });
}

function rememberSearch(q) {
  const list = (settings.recentSearches || []).filter((x) => x.toLowerCase() !== q.toLowerCase());
  list.unshift(q);
  saveSetting("recentSearches", list.slice(0, 8));
  renderRecentSearches();
}

function skeletons(n) {
  const grid = $("results-grid");
  for (let i = 0; i < n; i++) {
    const card = el("div", "result skeleton");
    card.appendChild(el("div", "r-thumb"));
    const body = el("div", "r-body");
    const l1 = el("div", "r-line");
    const l2 = el("div", "r-line");
    l2.style.width = "60%";
    body.appendChild(l1);
    body.appendChild(l2);
    card.appendChild(body);
    grid.appendChild(card);
  }
}

function clearSkeletons() {
  document.querySelectorAll("#results-grid .result.skeleton").forEach((s) => s.remove());
}

function resultCard(r) {
  const card = el("div", "result" + (srch.playing && srch.playing.id === r.id ? " playing" : ""));
  card.dataset.id = r.id;

  const thumb = el("button", "r-thumb");
  thumb.setAttribute("aria-label", `Play ${r.title}`);
  if (r.thumbnail) thumb.style.backgroundImage = `url("${r.thumbnail.replace(/"/g, "%22")}")`;
  const play = el("span", "r-play");
  play.innerHTML = '<span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg></span>';
  thumb.appendChild(play);
  if (r.live) thumb.appendChild(el("span", "r-badge live", "LIVE"));
  else if (r.duration) thumb.appendChild(el("span", "r-badge", formatDuration(r.duration)));
  thumb.addEventListener("click", () => playResult(r));
  card.appendChild(thumb);

  const body = el("div", "r-body");
  const title = el("div", "r-title", r.title);
  title.title = r.title;
  body.appendChild(title);
  body.appendChild(el("div", "r-meta", [r.channel, formatViews(r.views)].filter(Boolean).join(" · ") || (r.source === "soundcloud" ? "SoundCloud" : "YouTube")));

  const actions = el("div", "r-actions");
  const bPlay = el("button", "btn secondary");
  bPlay.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none"><path d="M8 5v14l11-7z"></path></svg><span>Play</span>';
  bPlay.addEventListener("click", () => playResult(r));
  const bVid = el("button", "btn secondary");
  bVid.innerHTML = ICONS.download.replace("<svg ", '<svg style="width:14px;height:14px" ') + "<span>Video</span>";
  bVid.title = "Download video";
  bVid.addEventListener("click", () => downloadResult(r, false));
  const bAud = el("button", "btn secondary");
  bAud.innerHTML = ICONS.audio.replace("<svg ", '<svg style="width:14px;height:14px" ') + "<span>MP3</span>";
  bAud.title = "Download audio (MP3)";
  bAud.addEventListener("click", () => downloadResult(r, true));
  actions.appendChild(bPlay);
  if (r.source !== "soundcloud") actions.appendChild(bVid);
  actions.appendChild(bAud);
  body.appendChild(actions);
  card.appendChild(body);
  return card;
}

function addResult(r) {
  if (srch.seen.has(r.url)) return;
  srch.seen.add(r.url);
  srch.results.push(r);
  const grid = $("results-grid");
  const firstSkeleton = grid.querySelector(".result.skeleton");
  const card = resultCard(r);
  if (firstSkeleton) grid.insertBefore(card, firstSkeleton);
  else grid.appendChild(card);
}

async function runSearch(fresh) {
  const q = $("search-input").value.trim();
  if (!q) {
    $("search-input").focus();
    return;
  }
  // A pasted link belongs on the Download screen.
  if (looksLikeUrl(q)) {
    showView("download");
    $("url-input").value = q;
    onUrlInput();
    toast("That's a link, so it's ready to download here.");
    return;
  }
  if (fresh) {
    srch.query = q;
    srch.results = [];
    srch.seen = new Set();
    srch.next = 1;
    $("results-grid").innerHTML = "";
    rememberSearch(q);
  }
  const id = ++srch.searchId;
  srch.loading = true;
  const source = srch.source === "youtube" && $("newest-check").checked ? "youtube_new" : srch.source;
  srch.activeSource = source;
  $("search-empty").hidden = true;
  $("search-more").hidden = true;
  $("search-btn").disabled = true;
  $("search-status").className = "search-status";
  $("search-status").textContent = fresh ? `Searching ${srch.source === "youtube" ? "YouTube" : "SoundCloud"} for “${srch.query}”…` : "Loading more…";
  skeletons(srch.source === "soundcloud" ? 4 : 8);

  const res = await api.search({ query: srch.query, source, start: srch.next, count: PAGE_SIZE, searchId: id });
  if (id !== srch.searchId) return; // a newer search replaced this one
  srch.loading = false;
  $("search-btn").disabled = false;
  clearSkeletons();

  if (!res.ok) {
    if (res.cancelled) return;
    $("search-status").className = "search-status error";
    $("search-status").textContent = `Search failed: ${res.error}`;
    log(`Search failed: ${res.error}`, "error");
    return;
  }
  res.results.forEach(addResult);
  srch.next += PAGE_SIZE;
  const n = srch.results.length;
  if (n === 0) {
    $("search-status").textContent = `No results for “${srch.query}”. Try different words.`;
  } else {
    $("search-status").textContent = `${n} result${n !== 1 ? "s" : ""} for “${srch.query}”. Click a thumbnail to play it here.`;
  }
  $("search-more").hidden = !res.hasMore;
}

function playResult(r) {
  srch.playing = r;
  const frame = $("player-frame");
  frame.innerHTML = "";
  frame.classList.toggle("audio", r.source === "soundcloud");
  if (r.embed) {
    const iframe = document.createElement("iframe");
    iframe.src = r.embed;
    iframe.title = r.title;
    iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
    iframe.setAttribute("allowfullscreen", "");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    // Scripts are needed to play; top-level navigation is not allowed, and
    // popups (e.g. "Watch on YouTube") open in the user's browser.
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
    frame.appendChild(iframe);
  }
  $("player-title").textContent = r.title;
  $("player-meta").textContent = [r.channel, r.duration ? formatDuration(r.duration) : null, formatViews(r.views)].filter(Boolean).join(" · ");
  $("player-dl-video").hidden = r.source === "soundcloud";
  const vq = VIDEO_QUALITIES.find((q) => q.key === (settings.videoQuality || "best"));
  $("player-dl-video-label").textContent = `Download video (${vq ? vq.label : "Best"})`;
  $("player-note").textContent = r.source === "youtube" ? "Won't play here? Some videos only play on YouTube." : "";
  $("player").hidden = false;
  document.querySelectorAll("#results-grid .result").forEach((c) => c.classList.toggle("playing", c.dataset.id === r.id));
  $("player").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function closePlayer() {
  $("player-frame").innerHTML = ""; // stops playback
  $("player").hidden = true;
  srch.playing = null;
  document.querySelectorAll("#results-grid .result.playing").forEach((c) => c.classList.remove("playing"));
}

function downloadResult(r, audio, startNow = true) {
  const dup = dl.items.find((i) => i.url === r.url && i.audio === audio && (i.status === "waiting" || i.status === "working"));
  if (dup) {
    toast("That's already in your downloads.", null, { label: "View", run: () => showView("download") });
    return;
  }
  addToQueue(r.url, { title: r.title, thumb: r.thumbnail, audio });
  if (startNow) {
    processQueue();
    toast(`${audio ? "Downloading audio" : "Downloading"}: ${r.title.length > 40 ? r.title.slice(0, 38) + "…" : r.title}`, "success", {
      label: "View",
      run: () => showView("download"),
    });
  } else {
    toast("Added to the queue.", null, { label: "View", run: () => showView("download") });
  }
}

function wireSearch() {
  setSource(settings.searchSource === "soundcloud" ? "soundcloud" : "youtube");
  renderRecentSearches();
  $("src-youtube").addEventListener("click", () => setSource("youtube"));
  $("src-soundcloud").addEventListener("click", () => setSource("soundcloud"));
  $("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    runSearch(true);
  });
  $("search-input").addEventListener("input", () => ($("search-clear").hidden = !$("search-input").value));
  $("search-clear").addEventListener("click", () => {
    $("search-input").value = "";
    $("search-clear").hidden = true;
    $("search-input").focus();
  });
  $("search-more").addEventListener("click", () => runSearch(false));
  $("player-close").addEventListener("click", closePlayer);
  $("player-dl-video").addEventListener("click", () => srch.playing && downloadResult(srch.playing, false));
  $("player-dl-audio").addEventListener("click", () => srch.playing && downloadResult(srch.playing, true));
  $("player-queue").addEventListener("click", () => srch.playing && downloadResult(srch.playing, srch.playing.source === "soundcloud", false));
  $("player-open").addEventListener("click", (e) => {
    e.preventDefault();
    if (srch.playing) api.openExternal(srch.playing.url);
  });
  // Results stream in while yt-dlp is still searching.
  api.onSearchResult(({ searchId, result }) => {
    if (searchId === srch.searchId && srch.loading) addResult(result);
  });
}

// ======================================================================
// HISTORY
// ======================================================================

async function renderHistory() {
  const items = await api.getHistory();
  const list = $("history-list");
  list.innerHTML = "";
  $("history-empty").hidden = items.length > 0;
  $("clear-history-btn").disabled = items.length === 0;
  items.forEach((h) => {
    const row = el("div", "item" + (h.exists ? "" : " muted"));
    const icon = el("div", "item-thumb");
    icon.innerHTML = h.kind === "convert" ? ICONS.convert : ICONS.download;
    row.appendChild(icon);
    const main = el("div", "item-main");
    const top = el("div", "item-top");
    const name = el("span", "item-name", h.name);
    name.title = h.path || "";
    top.appendChild(name);
    top.appendChild(el("span", "item-state", timeAgo(h.at)));
    main.appendChild(top);
    main.appendChild(el("div", "item-sub", (h.kind === "convert" ? "Converted · " : "Downloaded · ") + (h.exists ? h.detail || "" : "File moved or deleted")));
    row.appendChild(main);
    const actions = el("div", "item-actions");
    if (h.exists) actions.appendChild(textButton("Show", () => api.openFolder(h.path)));
    row.appendChild(actions);
    list.appendChild(row);
  });
}

// ======================================================================
// UPDATES
// ======================================================================

let upd = { status: "idle" };
let appVersion = "";
let pendingInstall = false;
let updateCardDismissedFor = null;

function isBusy() {
  return dl.running || conv.running;
}

function busyText() {
  const parts = [];
  const d = dl.items.filter((i) => i.status === "waiting" || i.status === "working").length;
  if (d) parts.push(`${d} download${d > 1 ? "s" : ""}`);
  if (conv.running) parts.push("your conversion");
  return parts.join(" and ") || "your work";
}

function renderUpdate() {
  const s = upd.status;
  const icon = $("vp-icon");
  icon.className = "vp-icon";
  $("vp-bar").hidden = true;
  let l1 = `Version ${appVersion}`;
  let l2 = "";
  let settingsStatus = "";

  switch (s) {
    case "dev":
      l2 = "Development build";
      settingsStatus = "Updates are only checked in the installed app.";
      break;
    case "checking":
      icon.classList.add("spin");
      l2 = "Checking for updates…";
      settingsStatus = "Checking for updates…";
      break;
    case "uptodate":
      icon.classList.add("ok");
      l2 = "Up to date";
      settingsStatus = "You have the latest version" + (upd.lastChecked ? ` · checked ${timeAgo(upd.lastChecked)}` : "");
      break;
    case "available":
      icon.classList.add("ready");
      l1 = `Update ${upd.version} available`;
      l2 = "Click to download";
      settingsStatus = `Version ${upd.version} is available.`;
      break;
    case "downloading":
      icon.classList.add("spin");
      l1 = `Updating to ${upd.version || "new version"}`;
      l2 = `${upd.percent || 0}% · keep using the app`;
      $("vp-bar").hidden = false;
      $("vp-bar-fill").style.width = (upd.percent || 0) + "%";
      settingsStatus = `Downloading version ${upd.version || ""} in the background (${upd.percent || 0}%).`;
      break;
    case "ready":
      icon.classList.add("ready");
      l1 = `${upd.version} ready`;
      l2 = pendingInstall ? "Installs when work finishes" : "Restart to update";
      settingsStatus = `Version ${upd.version} is downloaded. Restart to finish, or it installs next time you quit.`;
      break;
    case "error":
      l2 = "Couldn't check for updates";
      settingsStatus = "Couldn't reach GitHub to check for updates. It will try again automatically.";
      break;
    default:
      l2 = "";
  }
  $("vp-line1").textContent = l1;
  $("vp-line2").textContent = l2;
  $("vp-line2").hidden = !l2;
  $("version-pill").title = upd.error ? `Update check failed: ${upd.error}` : "Updates";

  $("upd-version").textContent = `Version ${appVersion}`;
  $("upd-status").textContent = settingsStatus;
  $("upd-check-btn").hidden = s === "ready" || s === "downloading" || s === "dev";
  $("upd-check-btn").disabled = s === "checking";
  $("upd-download-btn").hidden = s !== "available";
  $("upd-restart-btn").hidden = s !== "ready";

  renderUpdateCard();
}

function renderUpdateCard() {
  const card = $("update-card");
  if (upd.status !== "ready" || updateCardDismissedFor === upd.version) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  if (pendingInstall && isBusy()) {
    $("uc-title").textContent = `Update will install after ${busyText()}`;
    $("uc-sub").textContent = "NWGrabio restarts on its own when it's done. Nothing gets cut off.";
    $("uc-later").textContent = "Cancel";
    $("uc-restart").textContent = "Install now";
  } else {
    $("uc-title").textContent = `NWGrabio ${upd.version} is ready`;
    $("uc-sub").textContent = "Restart to finish updating. Takes a few seconds.";
    $("uc-later").textContent = "Later";
    $("uc-restart").textContent = "Restart now";
  }
}

function requestInstall(force) {
  if (!force && isBusy()) {
    // Never cut off a running download or conversion.
    pendingInstall = true;
    updateCardDismissedFor = null;
    renderUpdate();
    return;
  }
  api.installUpdate();
}

function onBusyChanged() {
  if (pendingInstall && !isBusy() && upd.status === "ready") {
    log("Work finished, installing the update.", "accent");
    api.installUpdate();
    return;
  }
  renderUpdateCard();
}

function wireUpdates() {
  api.onUpdateState((st) => {
    const was = upd.status;
    upd = st;
    if (st.status === "ready" && was !== "ready") log(`Update ${st.version} downloaded and ready to install.`, "success");
    renderUpdate();
  });
  $("version-pill").addEventListener("click", () => {
    if (upd.status === "ready") requestInstall(false);
    else if (upd.status === "available") api.downloadUpdate();
    else showView("settings");
  });
  $("uc-restart").addEventListener("click", () => {
    // Second click while waiting = "Install now" (force).
    requestInstall(pendingInstall && isBusy());
  });
  $("uc-later").addEventListener("click", () => {
    if (pendingInstall) {
      pendingInstall = false;
    }
    updateCardDismissedFor = upd.version;
    renderUpdate();
    toast("The update will install automatically next time you close NWGrabio.");
  });
  $("upd-check-btn").addEventListener("click", async () => {
    upd = { ...upd, status: "checking" };
    renderUpdate();
    upd = await api.checkForUpdates();
    renderUpdate();
  });
  $("upd-download-btn").addEventListener("click", () => api.downloadUpdate());
  $("upd-restart-btn").addEventListener("click", () => requestInstall(false));
  $("set-auto-update").addEventListener("change", (e) => {
    settings.autoUpdate = e.target.checked;
    api.setAutoUpdate(e.target.checked);
  });
}

// ======================================================================
// init
// ======================================================================

async function init() {
  Object.assign(settings, await api.getSettings());
  if (!settings.videoQuality) settings.videoQuality = settings.quality && settings.quality !== "audio" ? settings.quality : "best";
  if (!settings.quality) settings.quality = settings.videoQuality;
  if (!CONVERT_FORMATS.some((f) => f.key === settings.convertFormat)) settings.convertFormat = "mp4";

  appVersion = await api.getVersion();
  $("about-version").textContent = appVersion;

  $("playlist-check").checked = !!settings.playlist;
  $("subtitles-check").checked = !!settings.subtitles;
  $("set-auto-update").checked = settings.autoUpdate !== false;

  document.querySelectorAll(".nav-item").forEach((n) => n.addEventListener("click", () => showView(n.dataset.view)));

  wireDownload();
  wireConvert();
  wireSearch();
  wireUpdates();

  renderTypeAndQuality();
  renderFolderLink();
  renderQueue();
  renderFormatPanel();
  renderConvertFolder();
  renderFiles();

  upd = await api.getUpdateState();
  renderUpdate();

  // "Updated to X" banner, once, after an update.
  if (settings.lastRunVersion && settings.lastRunVersion !== appVersion) {
    $("whats-new-text").textContent = `Updated to ${appVersion}`;
    $("whats-new").hidden = false;
  }
  if (settings.lastRunVersion !== appVersion) saveSetting("lastRunVersion", appVersion);
  $("whats-new-link").addEventListener("click", (e) => {
    e.preventDefault();
    api.openExternal(`${GITHUB}/releases/tag/v${appVersion}`);
  });
  $("whats-new-close").addEventListener("click", () => ($("whats-new").hidden = true));

  $("clear-history-btn").addEventListener("click", async () => {
    await api.clearHistory();
    renderHistory();
  });
  $("footer-website").addEventListener("click", (e) => {
    e.preventDefault();
    api.openExternal(WEBSITE);
  });
  $("footer-github").addEventListener("click", (e) => {
    e.preventDefault();
    api.openExternal(GITHUB);
  });
  $("about-website").addEventListener("click", (e) => {
    e.preventDefault();
    api.openExternal(WEBSITE);
  });
  $("about-github").addEventListener("click", (e) => {
    e.preventDefault();
    api.openExternal(GITHUB);
  });

  // Pre-fill a link that's already on the clipboard.
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (looksLikeUrl(text) && !$("url-input").value) {
      $("url-input").value = text;
      onUrlInput();
    }
  } catch (e) {
    /* clipboard can be blocked until the window has focus; harmless */
  }

  log("Ready.", "success");
}

init();
