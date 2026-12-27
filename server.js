const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const ffmpegPath = process.env.FFMPEG_PATH || require('ffmpeg-static');
const YTDlpWrap = require('yt-dlp-wrap').default;

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const BIN_DIR = path.join(__dirname, 'bin');
const YTDLP_BIN = process.env.YTDLP_PATH || path.join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const COOKIES_FILE = path.join(os.tmpdir(), 'yt-cookies.txt');
let ytdlpReadyPromise = null;

function getCookieArgs() {
  if (process.env.YTDLP_COOKIES && !fs.existsSync(COOKIES_FILE)) {
    fs.writeFileSync(COOKIES_FILE, process.env.YTDLP_COOKIES, 'utf8');
  }
  return fs.existsSync(COOKIES_FILE) ? ['--cookies', COOKIES_FILE] : [];
}

async function ensureYtDlp() {
  if (ytdlpReadyPromise) return ytdlpReadyPromise;
  if (fs.existsSync(YTDLP_BIN)) return YTDLP_BIN;

  ytdlpReadyPromise = (async () => {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const tempBin = `${YTDLP_BIN}.tmp`;
    if (fs.existsSync(tempBin)) fs.unlinkSync(tempBin);
    console.log('yt-dlp ikili dosyası indiriliyor...');
    await YTDlpWrap.downloadFromGithub(tempBin);
    if (process.platform !== 'win32') {
      fs.chmodSync(tempBin, 0o755);
    }
    fs.renameSync(tempBin, YTDLP_BIN);
    console.log('yt-dlp hazır:', YTDLP_BIN);
    return YTDLP_BIN;
  })().catch((err) => {
    ytdlpReadyPromise = null;
    throw err;
  });

  return ytdlpReadyPromise;
}

app.set('trust proxy', 1);

// Security headers (allow YouTube thumbnails)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'https://i.ytimg.com', 'https://*.ytimg.com', 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    }
  })
);

app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Rate limiters for public usage protection
const infoLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Çok fazla istek gönderdiniz. Lütfen bir dakika bekleyin.' }
});

const downloadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'İndirme limitine ulaşıldı. Lütfen birkaç dakika sonra tekrar deneyin.' }
});

const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be'
]);

const ALLOWED_VIDEO_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144];
const ALLOWED_AUDIO_BITRATES = new Set(['320', '256', '192', '128']);

function validateYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  return parsed.toString();
}

function sanitizeFilename(name) {
  return (name || 'youtube-media')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'youtube-media';
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function parseTimeToSeconds(value) {
  if (value === undefined || value === null || value === '') return null;
  const str = String(value).trim();
  if (!/^\d{1,3}(:\d{1,2}){0,2}(\.\d+)?$/.test(str)) return null;
  const parts = str.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) {
    if (parts[1] >= 60) return null;
    return parts[0] * 60 + parts[1];
  }
  if (parts[1] >= 60 || parts[2] >= 60) return null;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function getResolutionLabel(height) {
  switch (height) {
    case 2160: return '2160p (4K UHD)';
    case 1440: return '1440p (2K QHD)';
    case 1080: return '1080p (Full HD)';
    case 720: return '720p (HD)';
    case 480: return '480p (SD)';
    case 360: return '360p';
    case 240: return '240p';
    case 144: return '144p';
    default: return `${height}p`;
  }
}

app.post('/api/info', infoLimiter, async (req, res) => {
  const validUrl = validateYouTubeUrl(req.body?.url);
  if (!validUrl) {
    return res.status(400).json({
      error: 'Lütfen geçerli bir YouTube video bağlantısı girin (youtube.com veya youtu.be).'
    });
  }

  try {
    await ensureYtDlp();
  } catch {
    return res.status(503).json({ error: 'İndirme motoru henüz hazır değil, lütfen tekrar deneyin.' });
  }

  const args = [
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--skip-download',
    '--js-runtimes', 'node',
    ...getCookieArgs(),
    validUrl
  ];

  execFile(YTDLP_BIN, args, { maxBuffer: 15 * 1024 * 1024, timeout: 30000 }, (err, stdout, stderr) => {
    if (err) {
      console.error('yt-dlp info error:', stderr || err.message);
      const msg = (stderr || err.message || '').toLowerCase();
      if (msg.includes('private') || msg.includes('unavailable')) {
        return res.status(404).json({ error: 'Bu video gizli veya artık mevcut değil.' });
      }
      if (msg.includes('sign in') || msg.includes('bot')) {
        return res.status(429).json({
          error: 'YouTube bu sunucu IP adresinden bot doğrulaması istiyor. Render üzerinden YTDLP_COOKIES ekleyerek çözebilirsiniz.'
        });
      }
      return res.status(500).json({ error: 'Video bilgileri alınamadı. Bağlantıyı kontrol edip tekrar deneyin.' });
    }

    try {
      const info = JSON.parse(stdout);
      const formats = Array.isArray(info.formats) ? info.formats : [];

      // Find best audio size for rough total size estimation
      let bestAudioSize = 0;
      for (const f of formats) {
        if (f.vcodec === 'none' && f.acodec !== 'none') {
          const sz = f.filesize || f.filesize_approx || 0;
          if (sz > bestAudioSize) bestAudioSize = sz;
        }
      }

      // Collect actual available video resolutions up to the video's maximum
      const heightMap = new Map();
      for (const f of formats) {
        if (f.vcodec && f.vcodec !== 'none' && typeof f.height === 'number' && f.height >= 144) {
          // Snap slightly odd heights (e.g. 1078) or standard heights
          const matchedHeight = ALLOWED_VIDEO_HEIGHTS.find((h) => Math.abs(f.height - h) <= 20) || f.height;
          if (!ALLOWED_VIDEO_HEIGHTS.includes(matchedHeight)) continue;

          const size = (f.filesize || f.filesize_approx || 0) + (f.acodec === 'none' ? bestAudioSize : 0);
          const prev = heightMap.get(matchedHeight);
          if (!prev || size > prev.sizeBytes) {
            heightMap.set(matchedHeight, {
              height: matchedHeight,
              label: getResolutionLabel(matchedHeight),
              sizeBytes: size
            });
          }
        }
      }

      const videoQualities = Array.from(heightMap.values()).sort((a, b) => b.height - a.height);

      // Fallback if formats list was minimal
      if (videoQualities.length === 0) {
        videoQualities.push({ height: 720, label: '720p (HD)', sizeBytes: 0 });
      }

      res.json({
        id: info.id,
        title: info.title || 'YouTube Videosu',
        uploader: info.uploader || info.channel || 'Bilinmeyen Kanal',
        duration: formatDuration(info.duration),
        durationSeconds: Number.isFinite(info.duration) ? Math.floor(info.duration) : 0,
        thumbnail: info.thumbnail || '',
        maxQuality: videoQualities[0]?.label || '',
        videoQualities,
        audioQualities: [
          { bitrate: '320', label: '320 kbps (En Yüksek Kalite)' },
          { bitrate: '256', label: '256 kbps (Yüksek Kalite)' },
          { bitrate: '192', label: '192 kbps (Standart)' },
          { bitrate: '128', label: '128 kbps (Küçük Boyut)' }
        ]
      });
    } catch {
      res.status(500).json({ error: 'Video verisi işlenirken bir hata oluştu.' });
    }
  });
});

app.get('/api/download', downloadLimiter, async (req, res) => {
  const validUrl = validateYouTubeUrl(req.query.url);
  if (!validUrl) {
    return res.status(400).json({ error: 'Geçersiz YouTube bağlantısı.' });
  }

  try {
    await ensureYtDlp();
  } catch {
    return res.status(503).json({ error: 'İndirme motoru henüz hazır değil, lütfen tekrar deneyin.' });
  }

  const type = req.query.type === 'mp3' ? 'mp3' : 'video';
  const rawStart = parseTimeToSeconds(req.query.start);
  const rawEnd = parseTimeToSeconds(req.query.end);

  if ((req.query.start && rawStart === null) || (req.query.end && rawEnd === null)) {
    return res.status(400).json({ error: 'Geçersiz zaman aralığı biçimi.' });
  }
  if (rawStart !== null && rawEnd !== null && rawEnd <= rawStart) {
    return res.status(400).json({ error: 'Bitiş süresi başlangıç süresinden büyük olmalıdır.' });
  }

  const hasClip = rawStart !== null || rawEnd !== null;
  const startSec = rawStart !== null ? rawStart : 0;
  const sectionArg = hasClip
    ? `*${startSec}-${rawEnd !== null ? rawEnd : 'inf'}`
    : null;

  const clipSuffix = hasClip
    ? ` (${formatDuration(startSec).replace(/:/g, '.')}-${rawEnd !== null ? formatDuration(rawEnd).replace(/:/g, '.') : 'son'})`
    : '';
  const safeTitle = sanitizeFilename(`${req.query.title || 'youtube-media'}${clipSuffix}`);
  const jobId = crypto.randomUUID();
  const tempBase = path.join(os.tmpdir(), `ytdl-${jobId}`);

  let args;
  let expectedExt;
  let contentType;

  if (type === 'mp3') {
    const bitrate = ALLOWED_AUDIO_BITRATES.has(String(req.query.quality))
      ? String(req.query.quality)
      : '320';
    expectedExt = 'mp3';
    contentType = 'audio/mpeg';
    args = [
      '--no-playlist',
      '--no-warnings',
      '-N', '8',
      '--js-runtimes', 'node',
      ...getCookieArgs(),
      '--ffmpeg-location', ffmpegPath,
      ...(sectionArg ? ['--download-sections', sectionArg, '--force-keyframes-at-cuts'] : []),
      '-f', 'bestaudio/best',
      '-x',
      '--audio-format', 'mp3',
      '--audio-quality', `${bitrate}K`,
      '-o', `${tempBase}.%(ext)s`,
      validUrl
    ];
  } else {
    const parsedHeight = Number.parseInt(req.query.quality, 10);
    const height = ALLOWED_VIDEO_HEIGHTS.includes(parsedHeight) ? parsedHeight : 1080;
    expectedExt = 'mp4';
    contentType = 'video/mp4';
    args = [
      '--no-playlist',
      '--no-warnings',
      '-N', '8',
      '--js-runtimes', 'node',
      ...getCookieArgs(),
      '--ffmpeg-location', ffmpegPath,
      ...(sectionArg ? ['--download-sections', sectionArg, '--force-keyframes-at-cuts'] : []),
      '-f', `bestvideo[height<=?${height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=?${height}]+bestaudio/best[height<=?${height}]`,
      '--merge-output-format', 'mp4',
      '-o', `${tempBase}.%(ext)s`,
      validUrl
    ];
  }

  const expectedFile = `${tempBase}.${expectedExt}`;
  let clientClosed = false;

  const child = spawn(YTDLP_BIN, args, { windowsHide: true });

  const cleanup = () => {
    fs.readdir(os.tmpdir(), (err, files) => {
      if (err) return;
      for (const file of files) {
        if (file.startsWith(`ytdl-${jobId}`)) {
          fs.unlink(path.join(os.tmpdir(), file), () => {});
        }
      }
    });
  };

  req.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      child.kill('SIGTERM');
      cleanup();
    }
  });

  let stderrData = '';
  child.stderr.on('data', (chunk) => {
    if (stderrData.length < 4096) stderrData += chunk.toString();
  });

  child.on('error', () => {
    cleanup();
    if (!res.headersSent) {
      res.status(500).json({ error: 'İndirme işlemi başlatılamadı.' });
    }
  });

  child.on('close', (code) => {
    if (clientClosed) return;

    if (code !== 0 || !fs.existsSync(expectedFile)) {
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ error: 'Dosya hazırlanırken bir hata oluştu. Lütfen tekrar deneyin.' });
      }
      return;
    }

    fs.stat(expectedFile, (statErr, stats) => {
      if (statErr) {
        cleanup();
        if (!res.headersSent) {
          res.status(500).json({ error: 'Dosya boyutu okunamadı.' });
        }
        return;
      }

      const encodedName = encodeURIComponent(`${safeTitle}.${expectedExt}`);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', stats.size);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="download.${expectedExt}"; filename*=UTF-8''${encodedName}`
      );
      res.setHeader('Cache-Control', 'no-store');

      // Stream with 1MB buffer for maximum transfer throughput
      const stream = fs.createReadStream(expectedFile, { highWaterMark: 1024 * 1024 });
      stream.on('error', () => {
        cleanup();
        if (!res.headersSent) res.status(500).end();
      });
      res.on('finish', cleanup);
      res.on('close', cleanup);
      stream.pipe(res);
    });
  });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Media Downloader sunucusu http://${HOST}:${PORT} adresinde çalışıyor`);
  ensureYtDlp().catch((err) => console.error('yt-dlp ön yükleme hatası:', err.message));
});

function shutdown(signal) {
  console.log(`${signal} alındı, sunucu kapatılıyor...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
