'use strict';

const lookupForm = document.getElementById('lookup-form');
const searchPill = document.querySelector('.search-pill');
const urlInput = document.getElementById('video-url');
const pasteBtn = document.getElementById('paste-btn');
const heroPasteBtn = document.getElementById('hero-paste-btn');
const clearBtn = document.getElementById('clear-btn');
const fetchBtn = document.getElementById('fetch-btn');
const dropzone = document.getElementById('dropzone');
const urlError = document.getElementById('url-error');
const statusRegion = document.getElementById('status-region');

const resultCard = document.getElementById('result-card');
const videoThumb = document.getElementById('video-thumb');
const maxQualityBadge = document.getElementById('max-quality-badge');
const videoTitle = document.getElementById('video-title');
const videoUploader = document.getElementById('video-uploader');
const videoDuration = document.getElementById('video-duration');
const specMaxRes = document.getElementById('spec-max-res');
const specUploader = document.getElementById('spec-uploader');
const specDuration = document.getElementById('spec-duration');

const downloadForm = document.getElementById('download-form');
const qualitySelect = document.getElementById('quality-select');
const qualityPills = document.getElementById('quality-pills');
const downloadBtn = document.getElementById('download-btn');
const formatRadios = document.querySelectorAll('input[name="format"]');

const progressWrap = document.getElementById('download-progress-wrap');
const progressBar = document.getElementById('download-progress-bar');
const progressLabel = document.getElementById('download-progress-label');
const progressMeta = document.getElementById('download-progress-meta');
const progressTrack = document.getElementById('download-progress-track');

const clipToggle = document.getElementById('clip-toggle');
const clipControls = document.getElementById('clip-controls');
const clipSummary = document.getElementById('clip-summary');
const clipError = document.getElementById('clip-error');
const rangeStart = document.getElementById('range-start');
const rangeEnd = document.getElementById('range-end');
const rangeFill = document.getElementById('range-fill');
const clipStartInput = document.getElementById('clip-start');
const clipEndInput = document.getElementById('clip-end');

const historyList = document.getElementById('history-list');
const historyEmpty = document.getElementById('history-empty');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const themeToggle = document.getElementById('theme-toggle');
const fontToggle = document.getElementById('font-toggle');

const HISTORY_KEY = 'ytdl-history-v1';
const FONT_KEY = 'ytdl-font-v1';
let currentVideoData = null;

// --- Font Toggle (iOS SF/Inter vs Original) ---
(function initFontMode() {
  const savedFont = localStorage.getItem(FONT_KEY) || 'ios';
  document.documentElement.dataset.font = savedFont;
  fontToggle.setAttribute('aria-pressed', String(savedFont === 'ios'));

  fontToggle.addEventListener('click', () => {
    const current = document.documentElement.dataset.font === 'ios' ? 'ios' : 'default';
    const next = current === 'ios' ? 'default' : 'ios';
    document.documentElement.dataset.font = next;
    localStorage.setItem(FONT_KEY, next);
    fontToggle.setAttribute('aria-pressed', String(next === 'ios'));
    setStatus(next === 'ios' ? 'iOS yazı tipi (SF / Inter) etkinleştirildi.' : 'Varsayılan yazı tipi etkinleştirildi.', 'success');
  });
})();

// --- Theme Toggle ---
(function initTheme() {
  const saved = localStorage.getItem('ytdl-theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.dataset.theme = saved;
    themeToggle.setAttribute('aria-pressed', String(saved === 'dark'));
  }

  themeToggle.addEventListener('click', () => {
    const current = document.documentElement.dataset.theme;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isCurrentlyDark = current ? current === 'dark' : prefersDark;
    const next = isCurrentlyDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('ytdl-theme', next);
    themeToggle.setAttribute('aria-pressed', String(next === 'dark'));
  });
})();

// --- Light-dismiss fallback for <dialog closedby="any"> ---
document.querySelectorAll('dialog').forEach((dialog) => {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close();
    });
  }
});

document.querySelectorAll('[data-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = document.getElementById(btn.dataset.dialog);
    if (target) {
      target.showModal();
      if (typeof window.__promoteCustomCursor === 'function') {
        window.__promoteCustomCursor();
      }
    }
  });
});

// --- History Sidebar ---
function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistoryItem(item) {
  const list = loadHistory().filter((x) => x.url !== item.url);
  list.unshift({
    url: item.url,
    title: item.title,
    thumbnail: item.thumbnail,
    maxQuality: item.maxQuality
  });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 12)));
  renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  historyList.innerHTML = '';
  historyEmpty.hidden = list.length > 0;
  clearHistoryBtn.hidden = list.length === 0;

  for (const item of list) {
    const li = document.createElement('li');
    li.className = 'history-item-row';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item-btn';

    const img = document.createElement('img');
    img.src = item.thumbnail || '';
    img.alt = '';
    img.loading = 'lazy';

    const meta = document.createElement('div');
    meta.className = 'history-meta';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'history-title';
    titleSpan.textContent = item.title;

    const subSpan = document.createElement('span');
    subSpan.className = 'history-sub';
    subSpan.textContent = item.maxQuality || 'YouTube';

    meta.append(titleSpan, subSpan);
    btn.append(img, meta);
    btn.addEventListener('click', () => {
      urlInput.value = item.url;
      clearUrlError();
      updateClearVisibility();
      lookupVideo(item.url);
    });

    const actions = document.createElement('div');
    actions.className = 'history-quick-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'history-action-btn';
    copyBtn.title = 'Bağlantıyı Kopyala';
    copyBtn.setAttribute('aria-label', `${item.title} bağlantısını kopyala`);
    copyBtn.textContent = '⧉';
    copyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(item.url);
        copyBtn.textContent = '✓';
        setStatus('Bağlantı panoya kopyalandı.', 'success');
        setTimeout(() => { copyBtn.textContent = '⧉'; }, 1400);
      } catch {
        setStatus('Pano erişimi engellendi.', 'error');
      }
    });

    const redownloadBtn = document.createElement('button');
    redownloadBtn.type = 'button';
    redownloadBtn.className = 'history-action-btn';
    redownloadBtn.title = 'Yeniden İndir';
    redownloadBtn.setAttribute('aria-label', `${item.title} yeniden indir`);
    redownloadBtn.textContent = '↓';
    redownloadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      urlInput.value = item.url;
      clearUrlError();
      updateClearVisibility();
      lookupVideo(item.url);
    });

    actions.append(copyBtn, redownloadBtn);
    li.append(btn, actions);
    historyList.appendChild(li);
  }
}

clearHistoryBtn.addEventListener('click', () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

renderHistory();

// --- URL Helpers & Validation ---
function isYouTubeUrl(value) {
  try {
    const u = new URL(value.trim());
    const hosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];
    return (u.protocol === 'https:' || u.protocol === 'http:') && hosts.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function showUrlError(msg) {
  urlError.textContent = msg;
  urlError.hidden = false;
  urlInput.setAttribute('aria-invalid', 'true');
  urlInput.setCustomValidity(msg);
}

function clearUrlError() {
  urlError.textContent = '';
  urlError.hidden = true;
  urlInput.removeAttribute('aria-invalid');
  urlInput.setCustomValidity('');
}

function setStatus(message, type = 'info') {
  if (!message) {
    statusRegion.hidden = true;
    statusRegion.textContent = '';
    statusRegion.className = 'status-pill';
    return;
  }
  statusRegion.textContent = message;
  statusRegion.className = `status-pill ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
  statusRegion.hidden = false;
}

function updateClearVisibility() {
  clearBtn.hidden = urlInput.value.trim().length === 0;
}

urlInput.addEventListener('input', () => {
  clearUrlError();
  updateClearVisibility();
});

urlInput.addEventListener('blur', () => {
  const val = urlInput.value.trim();
  if (val && !isYouTubeUrl(val)) {
    showUrlError('Lütfen geçerli bir YouTube bağlantısı girin (youtube.com veya youtu.be).');
  }
});

clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  clearUrlError();
  updateClearVisibility();
  resultCard.hidden = true;
  dropzone.hidden = false;
  setStatus('');
  urlInput.focus();
});

async function handlePaste() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      clearUrlError();
      updateClearVisibility();
      if (isYouTubeUrl(text)) {
        lookupVideo(text.trim());
      } else {
        showUrlError('Panodaki metin geçerli bir YouTube bağlantısı değil.');
      }
    }
  } catch {
    setStatus('Pano erişimi tarayıcı tarafından engellendi. Bağlantıyı elle yapıştırabilirsiniz.', 'error');
  }
}

pasteBtn.addEventListener('click', handlePaste);
heroPasteBtn.addEventListener('click', handlePaste);

// --- Dual Drag & Drop Support (Hero Dropzone + Top Search Pill) ---
function attachDropTarget(el) {
  let depth = 0;

  ['dragenter', 'dragover'].forEach((evtName) => {
    el.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (evtName === 'dragenter') depth += 1;
      el.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    el.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (evtName === 'dragleave') {
        depth = Math.max(0, depth - 1);
        if (depth === 0) el.classList.remove('drag-over');
      } else {
        depth = 0;
        el.classList.remove('drag-over');
      }
    });
  });

  el.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    const uriList = dt.getData('text/uri-list');
    const plainText = dt.getData('text/plain');
    const candidate = (uriList || plainText || '').split(/\r?\n/).find((line) => line && !line.startsWith('#'));

    if (candidate && candidate.trim()) {
      urlInput.value = candidate.trim();
      clearUrlError();
      updateClearVisibility();
      if (isYouTubeUrl(candidate)) {
        lookupVideo(candidate.trim());
      } else {
        showUrlError('Bırakılan bağlantı geçerli bir YouTube adresi değil.');
      }
    }
  });
}

attachDropTarget(dropzone);
attachDropTarget(searchPill);

function formatTimeLabel(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function parseTimeString(value) {
  const str = String(value || '').trim();
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(str)) return null;
  const parts = str.split(':').map(Number);
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[1] < 60 ? parts[0] * 60 + parts[1] : null;
  return parts[1] < 60 && parts[2] < 60 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : null;
}

function updateClipVisuals() {
  const max = Math.max(1, Number(rangeEnd.max) || 1);
  const s = Number(rangeStart.value) || 0;
  const e = Number(rangeEnd.value) || max;
  const leftPct = (s / max) * 100;
  const rightPct = 100 - (e / max) * 100;
  rangeFill.style.left = `${leftPct}%`;
  rangeFill.style.right = `${rightPct}%`;

  const diff = Math.max(0, e - s);
  clipSummary.textContent = `${formatTimeLabel(s)} — ${formatTimeLabel(e)} (${diff} sn)`;
  clipSummary.hidden = !clipToggle.checked;
}

function initClipRangeForVideo(durationSeconds) {
  const total = Math.max(1, Math.floor(durationSeconds || 0));
  rangeStart.min = '0';
  rangeStart.max = String(total);
  rangeStart.value = '0';

  rangeEnd.min = '0';
  rangeEnd.max = String(total);
  rangeEnd.value = String(total);

  clipStartInput.value = formatTimeLabel(0);
  clipEndInput.value = formatTimeLabel(total);
  clipError.hidden = true;
  clipToggle.checked = false;
  clipControls.hidden = true;
  clipSummary.hidden = true;
  updateClipVisuals();
}

clipToggle.addEventListener('change', () => {
  clipControls.hidden = !clipToggle.checked;
  clipError.hidden = true;
  updateClipVisuals();
});

rangeStart.addEventListener('input', () => {
  let s = Number(rangeStart.value);
  const e = Number(rangeEnd.value);
  if (s >= e) {
    s = Math.max(0, e - 1);
    rangeStart.value = String(s);
  }
  clipStartInput.value = formatTimeLabel(s);
  clipError.hidden = true;
  updateClipVisuals();
});

rangeEnd.addEventListener('input', () => {
  const s = Number(rangeStart.value);
  let e = Number(rangeEnd.value);
  if (e <= s) {
    e = Math.min(Number(rangeEnd.max), s + 1);
    rangeEnd.value = String(e);
  }
  clipEndInput.value = formatTimeLabel(e);
  clipError.hidden = true;
  updateClipVisuals();
});

function syncTextToSliders() {
  const max = Number(rangeEnd.max) || 0;
  const s = parseTimeString(clipStartInput.value);
  const e = parseTimeString(clipEndInput.value);

  if (s === null || e === null) {
    clipError.textContent = 'Lütfen süreyi dk:sn (ör. 01:30) veya sa:dk:sn biçiminde girin.';
    clipError.hidden = false;
    return false;
  }
  if (e <= s) {
    clipError.textContent = 'Bitiş süresi başlangıç süresinden büyük olmalıdır.';
    clipError.hidden = false;
    return false;
  }
  if (max > 0 && e > max) {
    clipError.textContent = `Bitiş süresi video süresini (${formatTimeLabel(max)}) aşamaz.`;
    clipError.hidden = false;
    return false;
  }

  clipError.hidden = true;
  rangeStart.value = String(s);
  rangeEnd.value = String(e);
  updateClipVisuals();
  return true;
}

clipStartInput.addEventListener('blur', syncTextToSliders);
clipEndInput.addEventListener('blur', syncTextToSliders);

// --- Lookup Video Info ---
function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return ` (~${(mb / 1024).toFixed(2)} GB)`;
  return ` (~${mb.toFixed(1)} MB)`;
}

function syncQualityPillsActive() {
  const val = qualitySelect.value;
  qualityPills.querySelectorAll('.q-pill').forEach((pill) => {
    const active = pill.dataset.value === val;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-pressed', String(active));
  });
}

function populateQualitySelect() {
  if (!currentVideoData) return;
  const selectedFormat = document.querySelector('input[name="format"]:checked')?.value || 'video';
  qualitySelect.innerHTML = '';
  qualityPills.innerHTML = '';

  const items = selectedFormat === 'mp3'
    ? currentVideoData.audioQualities.map((q) => ({ value: q.bitrate, text: q.label, short: `${q.bitrate}k MP3` }))
    : currentVideoData.videoQualities.map((q) => ({
        value: String(q.height),
        text: `${q.label}${formatBytes(q.sizeBytes)}`,
        short: q.height >= 2160 ? '2160p 4K' : q.height >= 1440 ? '1440p 2K' : `${q.height}p`
      }));

  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.text;
    qualitySelect.appendChild(opt);

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'q-pill';
    pill.dataset.value = item.value;
    pill.textContent = item.short;
    pill.addEventListener('click', () => {
      qualitySelect.value = item.value;
      syncQualityPillsActive();
    });
    qualityPills.appendChild(pill);
  }

  syncQualityPillsActive();
}

qualitySelect.addEventListener('change', syncQualityPillsActive);

formatRadios.forEach((radio) => {
  radio.addEventListener('change', populateQualitySelect);
});

async function lookupVideo(rawUrl) {
  const url = rawUrl.trim();
  if (!url) {
    showUrlError('Lütfen bir YouTube bağlantısı girin.');
    urlInput.focus();
    return;
  }
  if (!isYouTubeUrl(url)) {
    showUrlError('Lütfen geçerli bir YouTube bağlantısı girin (youtube.com veya youtu.be).');
    urlInput.focus();
    return;
  }

  fetchBtn.disabled = true;
  fetchBtn.textContent = '...';
  setStatus('Video bilgileri ve mevcut maksimum kalite seçenekleri getiriliyor...');

  try {
    const response = await fetch('/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Video bilgileri alınamadı.');
    }

    currentVideoData = { ...data, url };
    videoThumb.src = data.thumbnail || '';
    videoThumb.alt = data.title;
    maxQualityBadge.textContent = `Maksimum: ${data.maxQuality}`;
    videoTitle.textContent = data.title;
    videoUploader.textContent = data.uploader;
    videoDuration.textContent = data.duration;

    specMaxRes.textContent = data.maxQuality;
    specUploader.textContent = data.uploader;
    specDuration.textContent = data.duration;

    populateQualitySelect();
    initClipRangeForVideo(data.durationSeconds);
    dropzone.hidden = true;
    resultCard.hidden = false;
    saveHistoryItem(currentVideoData);
    setStatus('Video hazır! Format ve kaliteyi seçip İndir düğmesine basın.', 'success');
  } catch (err) {
    setStatus(err.message || 'Bir hata oluştu.', 'error');
  } finally {
    fetchBtn.disabled = false;
    fetchBtn.textContent = 'Bul';
  }
}

lookupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  lookupVideo(urlInput.value);
});

// --- Download Handler ---
downloadForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!currentVideoData) return;

  const format = document.querySelector('input[name="format"]:checked')?.value || 'video';
  const quality = qualitySelect.value;

  const params = new URLSearchParams({
    url: currentVideoData.url,
    type: format,
    quality,
    title: currentVideoData.title
  });

  if (clipToggle.checked) {
    if (!syncTextToSliders()) {
      clipStartInput.focus();
      return;
    }
    params.set('start', clipStartInput.value.trim());
    params.set('end', clipEndInput.value.trim());
  }

  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Hazırlanıyor...';
  setStatus('Dosya sunucuda hazırlanıyor ve tarayıcınıza aktarılacak...');

  progressWrap.hidden = false;
  let pct = 14;
  progressBar.style.width = `${pct}%`;
  progressTrack.setAttribute('aria-valuenow', String(pct));
  progressLabel.textContent = 'Akışlar hazırlanıyor...';
  progressMeta.textContent = '8x Çoklu Parça';

  const progressTimer = setInterval(() => {
    if (pct < 86) {
      pct = Math.min(86, pct + Math.floor(Math.random() * 14 + 6));
      progressBar.style.width = `${pct}%`;
      progressTrack.setAttribute('aria-valuenow', String(pct));
      progressLabel.textContent = pct < 55 ? 'Medya indiriliyor...' : 'Format birleştiriliyor...';
      progressMeta.textContent = `${pct}% • Maksimum Hız`;
    }
  }, 650);

  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.src = `/api/download?${params.toString()}`;
  document.body.appendChild(iframe);

  setTimeout(() => {
    clearInterval(progressTimer);
    progressBar.style.width = '100%';
    progressTrack.setAttribute('aria-valuenow', '100');
    progressLabel.textContent = 'Tarayıcıya aktarıldı';
    progressMeta.textContent = '100% • Tamamlandı';

    downloadBtn.disabled = false;
    downloadBtn.textContent = 'İndir';
    setStatus('İndirme tarayıcınıza gönderildi. İndirme yöneticinizi kontrol edin.', 'success');
    setTimeout(() => {
      iframe.remove();
      progressWrap.hidden = true;
      progressBar.style.width = '0%';
    }, 8000);
  }, 3800);
});

// --- Custom Modern Pointer Cursor ---
(function initCustomCursor() {
  const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cursorEl = document.getElementById('custom-cursor');
  if (!isFinePointer || reducedMotion || !cursorEl) return;

  document.body.classList.add('has-custom-cursor');
  const interactiveSelector = 'a, button, input, select, label, .f-pill, .info-tile, h1, h2, h3';

  function promoteCursorToTopLayer() {
    if (typeof cursorEl.showPopover !== 'function') return;
    try {
      if (cursorEl.matches(':popover-open')) {
        cursorEl.hidePopover();
      }
      cursorEl.showPopover();
    } catch {
      // Ignore if popover cannot be shown
    }
  }

  promoteCursorToTopLayer();
  window.__promoteCustomCursor = promoteCursorToTopLayer;

  // Fallback if browser lacks Popover API: restore native cursor while modal is open
  if (typeof cursorEl.showPopover !== 'function') {
    document.querySelectorAll('dialog').forEach((dlg) => {
      dlg.addEventListener('close', () => document.body.classList.add('has-custom-cursor'));
    });
    const origShowModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function (...args) {
      document.body.classList.remove('has-custom-cursor');
      return origShowModal.apply(this, args);
    };
  }

  window.addEventListener('mousemove', (e) => {
    cursorEl.style.opacity = '1';
    cursorEl.style.transform = `translate3d(${e.clientX - 4}px, ${e.clientY - 3}px, 0)`;

    const isInteractive = Boolean(e.target.closest(interactiveSelector));
    cursorEl.classList.toggle('is-hover', isInteractive);
  });

  window.addEventListener('mousedown', () => cursorEl.classList.add('is-down'));
  window.addEventListener('mouseup', () => cursorEl.classList.remove('is-down'));

  document.addEventListener('mouseleave', () => {
    cursorEl.style.opacity = '0';
  });
})();
