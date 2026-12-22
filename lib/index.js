import { homedir } from "node:os";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";

export const name = "dsh-sandai-video";
export const inject = ["webServer"];

export const ROUTES = {
  health: "/api/dsh-sandai-video/health",
  config: "/api/dsh-sandai-video/config",
  media: "/api/dsh-sandai-video/media",
  generate: "/api/dsh-sandai-video/generate",
  tasks: "/api/dsh-sandai-video/tasks",
  cancelTask: "/api/dsh-sandai-video/tasks/cancel",
  retryTask: "/api/dsh-sandai-video/tasks/retry",
  exportTask: "/api/dsh-sandai-video/tasks/export",
  deleteTask: "/api/dsh-sandai-video/tasks/delete",
  workspaces: "/api/dsh-sandai-video/workspaces",
  workspaceRename: "/api/dsh-sandai-video/workspaces/rename",
  workspaceDelete: "/api/dsh-sandai-video/workspaces/delete",
  pickFolder: "/api/dsh-sandai-video/pick-folder",
  chatModels: "/api/dsh-sandai-video/chat/models",
  chat: "/api/dsh-sandai-video/chat",
  chatCompress: "/api/dsh-sandai-video/chat/compress",
  chatSessions: "/api/dsh-sandai-video/chat/sessions",
  chatImages: "/api/dsh-sandai-video/chat/images",
  deleteChatImage: "/api/dsh-sandai-video/chat/images/delete",
  videoCache: "/api/dsh-sandai-video/video-cache",
  videoCacheDelete: "/api/dsh-sandai-video/video-cache/delete",
  assets: "/api/dsh-sandai-video/assets",
  assetUpdate: "/api/dsh-sandai-video/assets/update",
  assetDelete: "/api/dsh-sandai-video/assets/delete",
  assetGroupSave: "/api/dsh-sandai-video/assets/groups",
  assetGroupDelete: "/api/dsh-sandai-video/assets/groups/delete",
  skills: "/api/dsh-sandai-video/skills",
  deleteSkill: "/api/dsh-sandai-video/skills/delete"
};

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".heic", ".heif"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mov"]);
const AUDIO_EXTENSIONS = new Set([".wav", ".mp3"]);
const ALL_MEDIA_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS]);
const MAX_PROMPT_CHARS = 20000;

const ALLOWED_VIDEO_FOURCCS = new Set(["avc1", "avc3", "hvc1", "hev1"]);
const ALLOWED_MP4_AUDIO_FOURCCS = new Set(["mp4a", ".mp3", "mp3 "]);
const ALLOWED_MOV_AUDIO_FOURCCS = new Set(["mp4a", ".mp3", "mp3 ", "lpcm", "sowt", "twos", "in24", "in32", "fl32", "fl64", "raw ", "NONE"]);

function readIsoBoxes(buf, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      const hi = buf.readUInt32BE(offset + 8);
      const lo = buf.readUInt32BE(offset + 12);
      size = hi * 4294967296 + lo;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (!Number.isFinite(size) || size < headerSize || offset + size > end) break;
    boxes.push({ type, start: offset, dataStart: offset + headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

function inspectIsobmffCodecs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  const videoCodecs = [];
  const audioCodecs = [];
  const topBoxes = readIsoBoxes(buf, 0, buf.length);
  const moov = topBoxes.find((b) => b.type === "moov");
  if (!moov) return null;

  for (const trak of readIsoBoxes(buf, moov.dataStart, moov.end)) {
    if (trak.type !== "trak") continue;
    const mdia = readIsoBoxes(buf, trak.dataStart, trak.end).find((b) => b.type === "mdia");
    if (!mdia) continue;
    const mdiaChildren = readIsoBoxes(buf, mdia.dataStart, mdia.end);
    const hdlr = mdiaChildren.find((b) => b.type === "hdlr");
    const minf = mdiaChildren.find((b) => b.type === "minf");
    if (!hdlr || !minf || hdlr.dataStart + 12 > hdlr.end) continue;
    const handlerType = buf.toString("ascii", hdlr.dataStart + 8, hdlr.dataStart + 12);
    if (handlerType !== "vide" && handlerType !== "soun") continue;

    const stbl = readIsoBoxes(buf, minf.dataStart, minf.end).find((b) => b.type === "stbl");
    if (!stbl) continue;
    const stsd = readIsoBoxes(buf, stbl.dataStart, stbl.end).find((b) => b.type === "stsd");
    if (!stsd || stsd.dataStart + 8 > stsd.end) continue;
    const entryCount = buf.readUInt32BE(stsd.dataStart + 4);
    let pos = stsd.dataStart + 8;
    for (let i = 0; i < entryCount && pos + 8 <= stsd.end; i += 1) {
      const entrySize = buf.readUInt32BE(pos);
      const fourcc = buf.toString("ascii", pos + 4, pos + 8);
      if (entrySize < 8 || pos + entrySize > stsd.end) break;
      if (handlerType === "vide") videoCodecs.push(fourcc);
      else if (handlerType === "soun") audioCodecs.push(fourcc);
      pos += entrySize;
    }
  }
  return { videoCodecs, audioCodecs };
}

function validateVideoCodecSpec(buf, ext, displayName) {
  const lowerExt = String(ext || "").toLowerCase();
  if (!VIDEO_EXTENSIONS.has(lowerExt)) {
    return `视频「${displayName}」格式 (${lowerExt || "未知"}) 不受支持，仅支持 MP4 或 MOV 容器`;
  }
  const info = inspectIsobmffCodecs(buf);
  if (!info) return null; // fail-open if container metadata cannot be parsed
  for (const vc of info.videoCodecs) {
    if (!ALLOWED_VIDEO_FOURCCS.has(vc)) {
      return `视频「${displayName}」视频编码 (${vc}) 不受支持，仅支持 H.264/AVC 或 H.265/HEVC`;
    }
  }
  const allowedAudio = lowerExt === ".mov" ? ALLOWED_MOV_AUDIO_FOURCCS : ALLOWED_MP4_AUDIO_FOURCCS;
  for (const ac of info.audioCodecs) {
    if (!allowedAudio.has(ac)) {
      const specText = lowerExt === ".mov" ? "MOV 音轨仅支持 AAC、MP3、PCM" : "MP4 音轨仅支持 AAC、MP3";
      return `视频「${displayName}」音轨编码 (${ac}) 不受支持，${specText}`;
    }
  }
  return null;
}

function inferMediaType(ext) {
  const e = String(ext || "").toLowerCase();
  if (VIDEO_EXTENSIONS.has(e)) return "video";
  if (AUDIO_EXTENSIONS.has(e)) return "audio";
  return "image";
}

function generateWorkspaceFolderName() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const shortId = randomUUID().replace(/-/g, "").slice(0, 6).toLowerCase();
  return `${y}${m}${d}_${shortId}`;
}

function generateEnglishMediaFileName(mediaType, ext) {
  const prefix = mediaType === "video" ? "vid" : mediaType === "audio" ? "aud" : "img";
  const safeExt = typeof ext === "string" && /^\.[a-z0-9]{1,8}$/i.test(ext) ? ext.toLowerCase() : ".bin";
  const shortId = randomUUID().replace(/-/g, "").slice(0, 6).toLowerCase();
  return `${prefix}_${Date.now()}_${shortId}${safeExt}`;
}

function getMaxBytesForMediaType(mediaType) {
  if (mediaType === "video") return MAX_VIDEO_FILE_BYTES;
  if (mediaType === "audio") return MAX_AUDIO_FILE_BYTES;
  return MAX_IMAGE_FILE_BYTES;
}

async function collectFilesRecursively(inputPath, allowedExts, maxDepth = 6) {
  const results = [];
  const walk = async (curPath, depth) => {
    if (depth > maxDepth || !existsSync(curPath)) return;
    let st;
    try {
      st = await stat(curPath);
    } catch {
      return;
    }
    if (st.isFile()) {
      const ext = extname(curPath).toLowerCase();
      if (!allowedExts || allowedExts.has(ext)) {
        results.push(curPath);
      }
      return;
    }
    if (st.isDirectory()) {
      let entries = [];
      try {
        entries = await readdir(curPath, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        await walk(join(curPath, entry.name), depth + 1);
      }
    }
  };
  await walk(resolve(inputPath), 0);
  return results;
}
const MAX_REFERENCE_IMAGES = 10;
const MAX_REFERENCE_VIDEOS = 5;
const MAX_REFERENCE_AUDIOS = 5;
const MAX_IMAGE_FILE_BYTES = 30_000_000; // < 30,000,000 bytes
const MAX_VIDEO_FILE_BYTES = 200_000_000; // <= 200,000,000 bytes
const MAX_AUDIO_FILE_BYTES = 15_000_000; // <= 15,000,000 bytes
const MIN_CLIP_DURATION_SECONDS = 2;
const MAX_CLIP_DURATION_SECONDS = 30;
const MAX_TOTAL_VIDEO_DURATION_SECONDS = 30;
const MAX_TOTAL_AUDIO_DURATION_SECONDS = 30;
const MAX_TOTAL_PARTS = 21; // 1 text prompt + up to 20 media references
const MAX_DURATION_SECONDS = 30;
const MAX_CONCURRENT_GENERATIONS = 5;
const MAX_BODY_BYTES = 400 * 1024 * 1024; // 400 MB to accommodate up to 200 MB reference video clips
const DEFAULT_POLL_INTERVAL_MS = 10_000;
const MAX_POLL_DURATION_MS = 30 * 60 * 1000; // 30 minutes

const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav"
};

// Strict MIME -> whitelisted extension map (used when an uploaded name lacks a valid extension)
const EXT_BY_MIME = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/pjpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/x-ms-bmp": ".bmp",
  "image/tiff": ".tiff",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/wave": ".wav",
  "audio/vnd.wave": ".wav"
};
const MEDIA_SPEC_HINT = "图片仅支持 JPEG/PNG/WEBP/BMP/TIFF/GIF/HEIC/HEIF，视频仅支持 MP4/MOV，音频仅支持 WAV/MP3";
const IMAGE_SPEC_HINT = "仅支持 JPEG/PNG/WEBP/BMP/TIFF/GIF/HEIC/HEIF";

// ============================================================================
// Security / Trust Fence (loopback, paired device, or admitted host connection)
// ============================================================================

function isIPv4Loopback(v4) {
  const parts = v4.split(".");
  return (
    parts.length === 4 &&
    parts[0] === "127" &&
    parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  );
}

function isLoopbackAddress(address) {
  if (typeof address !== "string") return false;
  const normalized = address.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("::ffff:")) return isIPv4Loopback(normalized.slice(7));
  return isIPv4Loopback(normalized);
}

function isLoopbackHostname(hostname) {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  return isIPv4Loopback(hostname);
}

function isLoopbackRequest(request) {
  if (!isLoopbackAddress(request?.socket?.remoteAddress)) return false;
  if (
    request.headers["cf-connecting-ip"] !== undefined ||
    request.headers["x-forwarded-for"] !== undefined
  ) {
    return false;
  }
  const host = request.headers.host;
  if (typeof host !== "string") return false;
  let hostUrl;
  try {
    hostUrl = new URL("http://" + host);
  } catch {
    return false;
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  if (request.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === hostUrl.host;
  } catch {
    return false;
  }
}

function isRequestAllowed(ctx, request) {
  if (isLoopbackRequest(request)) return true;
  try {
    const pairing = typeof ctx.get === "function" ? ctx.get("remoteWebUiPairing", false) : ctx.remoteWebUiPairing;
    if (pairing && typeof pairing.isPairedDevice === "function" && pairing.isPairedDevice(request) === true) {
      return true;
    }
  } catch {}
  try {
    const connection = typeof ctx.get === "function" ? ctx.get("connection", false) : ctx.connection;
    if (connection && typeof connection.admit === "function") {
      const admission = connection.admit(request);
      if (admission && admission.rejection === undefined && admission.peer !== undefined) return true;
    }
  } catch {}
  return false;
}

// ============================================================================
// HTTP Helpers
// ============================================================================

function writeJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error(`请求体超过上限 (${Math.round(maxBytes / 1024 / 1024)}MB)`);
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function parseQuery(req) {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    return url.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function isPathInside(targetPath, rootDir) {
  if (!targetPath || !rootDir) return false;
  const resolvedTarget = resolve(targetPath);
  const resolvedRoot = resolve(rootDir);
  if (process.platform === "win32") {
    const t = resolvedTarget.toLowerCase();
    const r = resolvedRoot.toLowerCase();
    return t === r || t.startsWith(r.endsWith(sep) ? r : r + sep);
  }
  return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot.endsWith(sep) ? resolvedRoot : resolvedRoot + sep);
}

function maskApiKey(key) {
  if (!key || typeof key !== "string") return "";
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

const BUILTIN_PROVIDER_ID = "sandai-cn";
const DEFAULT_SANDAI_URL = "https://api.sandai.cn";

function parseModelsList(raw, fallback = "magi-2") {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\r\n,，]+/)
      : [];
  const cleaned = [];
  const seen = new Set();
  for (const item of arr) {
    const val = String(item || "").trim();
    if (!val || seen.has(val)) continue;
    seen.add(val);
    cleaned.push(val);
  }
  if (cleaned.length === 0 && fallback) cleaned.push(fallback);
  return cleaned;
}

function normalizeVideoProviders(parsed, fallbackApiKey = "", fallbackBaseUrl = DEFAULT_SANDAI_URL, fallbackModel = "magi-2") {
  const rawList = Array.isArray(parsed?.videoProviders) ? parsed.videoProviders : [];
  const normalized = [];
  const seenIds = new Set();

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `vp_${randomUUID().slice(0, 8)}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const isBuiltin = id === BUILTIN_PROVIDER_ID || item.isBuiltin === true;
    const models = parseModelsList(item.models, isBuiltin ? "magi-2" : (typeof item.activeModel === "string" && item.activeModel.trim()) || "magi-2");
    const activeModel =
      typeof item.activeModel === "string" && item.activeModel.trim()
        ? item.activeModel.trim()
        : models[0] || "magi-2";
    if (!models.includes(activeModel)) models.unshift(activeModel);
    normalized.push({
      id,
      name: (typeof item.name === "string" && item.name.trim()) || (isBuiltin ? "Sand AI 国内站" : "自定义视频 API"),
      baseUrl: normalizeBaseUrl(typeof item.baseUrl === "string" && item.baseUrl.trim() ? item.baseUrl : DEFAULT_SANDAI_URL),
      apiKey: typeof item.apiKey === "string" ? item.apiKey.trim() : "",
      models,
      activeModel,
      isBuiltin
    });
  }

  if (normalized.length === 0) {
    const models = parseModelsList([fallbackModel || "magi-2"], "magi-2");
    normalized.push({
      id: BUILTIN_PROVIDER_ID,
      name: "Sand AI 国内站",
      baseUrl: normalizeBaseUrl(fallbackBaseUrl || DEFAULT_SANDAI_URL),
      apiKey: String(fallbackApiKey || "").trim(),
      models,
      activeModel: models[0] || "magi-2",
      isBuiltin: true
    });
  }

  let activeProviderId = typeof parsed?.activeProviderId === "string" ? parsed.activeProviderId.trim() : "";
  if (!normalized.some((p) => p.id === activeProviderId)) {
    activeProviderId = normalized[0].id;
  }

  return { videoProviders: normalized, activeProviderId };
}

function resolveProviderConfig(cfg, requestedProviderId = "", requestedModel = "") {
  const providers = Array.isArray(cfg?.videoProviders) ? cfg.videoProviders : [];
  let chosen =
    (requestedProviderId && providers.find((p) => p.id === requestedProviderId)) ||
    providers.find((p) => p.id === cfg?.activeProviderId) ||
    providers[0] ||
    null;

  if (!chosen) {
    return {
      id: BUILTIN_PROVIDER_ID,
      name: "Sand AI 国内站",
      baseUrl: normalizeBaseUrl(cfg?.baseUrl || DEFAULT_SANDAI_URL),
      apiKey: String(cfg?.apiKey || "").trim(),
      model: String(requestedModel || cfg?.model || "magi-2").trim() || "magi-2"
    };
  }

  const resolvedModel =
    (typeof requestedModel === "string" && requestedModel.trim()) ||
    chosen.activeModel ||
    (Array.isArray(chosen.models) && chosen.models[0]) ||
    cfg?.model ||
    "magi-2";

  return {
    id: chosen.id,
    name: chosen.name,
    baseUrl: normalizeBaseUrl(chosen.baseUrl || cfg?.baseUrl || DEFAULT_SANDAI_URL),
    apiKey: String(chosen.apiKey || "").trim(),
    model: resolvedModel
  };
}

function serializeConfigForClient(cfg, defaultOutputDir, defaultMediaRootDir) {
  const providers = Array.isArray(cfg.videoProviders) ? cfg.videoProviders : [];
  const active = providers.find((p) => p.id === cfg.activeProviderId) || providers[0];
  const anyHasKey = Boolean(active?.apiKey || cfg.apiKey || providers.some((p) => Boolean(p.apiKey)));
  return {
    hasApiKey: Boolean(active ? active.apiKey : cfg.apiKey),
    hasAnyApiKey: anyHasKey,
    apiKeyPreview: maskApiKey(active ? active.apiKey : cfg.apiKey),
    baseUrl: active ? active.baseUrl : cfg.baseUrl,
    model: active ? active.activeModel : cfg.model,
    activeProviderId: active ? active.id : BUILTIN_PROVIDER_ID,
    videoProviders: providers.map((p) => ({
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      hasApiKey: Boolean(p.apiKey),
      apiKeyPreview: maskApiKey(p.apiKey),
      models: Array.isArray(p.models) ? p.models : ["magi-2"],
      activeModel: p.activeModel || "magi-2",
      isBuiltin: Boolean(p.isBuiltin)
    })),
    sceneDirs: cfg.sceneDirs,
    mediaRootDir: cfg.mediaRootDir || defaultMediaRootDir,
    defaultMediaRootDir,
    projectLibDir: join(cfg.mediaRootDir || defaultMediaRootDir, "历史工程库"),
    autoArchiveOnStart: cfg.autoArchiveOnStart !== false,
    outputDir: cfg.outputDir,
    defaultOutputDir,
    defaultDuration: cfg.defaultDuration,
    defaultAspectRatio: cfg.defaultAspectRatio,
    defaultResolution: cfg.defaultResolution,
    defaultGenerateAudio: cfg.defaultGenerateAudio,
    defaultEnhancePrompt: cfg.defaultEnhancePrompt,
    agentEnabled: cfg.agentEnabled === true
  };
}

// ============================================================================
// Persistent Store (~/.dsh/sandai-video)
// ============================================================================

function createStore(dataDir) {
  const rootDir = resolve(dataDir);
  const configFile = join(rootDir, "config.json");
  const tasksFile = join(rootDir, "tasks.json");
  const batchesFile = join(rootDir, "batches.json");
  const cacheFile = join(rootDir, "asset-cache.json");
  const skillsFile = join(rootDir, "skills.json");
  const assetsLibFile = join(rootDir, "assets-library.json");
  const workspacesFile = join(rootDir, "workspaces.json");
  const uploadsDir = join(rootDir, "uploads");
  const chatImagesDir = join(rootDir, "chat-images");
  const legacyDefaultOutputDir = join(rootDir, "outputs");
  const defaultOutputDir = join(homedir(), "Desktop");
  const defaultMediaRootDir = process.platform === "win32" && existsSync("D:\\") ? "D:\\Movies" : join(rootDir, "Movies");

  function getMediaRootDir() {
    if (existsSync(configFile)) {
      try {
        const parsed = JSON.parse(readFileSync(configFile, "utf8"));
        if (typeof parsed?.mediaRootDir === "string" && parsed.mediaRootDir.trim() !== "") {
          return resolve(parsed.mediaRootDir.trim());
        }
      } catch {}
    }
    return defaultMediaRootDir;
  }

  function getProjectsRootDir() {
    return join(getMediaRootDir(), "projects");
  }

  function sanitizeWorkspaceFolderId(workspaceId) {
    const raw = typeof workspaceId === "string" ? workspaceId.trim() : "";
    if (!raw) return "";
    return raw.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "").slice(0, 64);
  }

  function getWorkspaceDir(workspaceId) {
    const safe = sanitizeWorkspaceFolderId(workspaceId);
    if (!safe) return "";
    const dir = join(getProjectsRootDir(), safe);
    return isPathInside(dir, getProjectsRootDir()) ? dir : "";
  }

  function getWorkspaceContentDir(workspaceId) {
    const wsDir = getWorkspaceDir(workspaceId);
    return wsDir ? join(wsDir, "content") : "";
  }

  function getWorkspaceProjectFile(workspaceId) {
    const contentDir = getWorkspaceContentDir(workspaceId);
    return contentDir ? join(contentDir, "project.json") : "";
  }

  function getWorkspaceAgentChatDir(workspaceId) {
    const wsDir = getWorkspaceDir(workspaceId);
    return wsDir ? join(wsDir, "agent_chat") : chatImagesDir;
  }

  function getWorkspaceAgentCacheDir(workspaceId) {
    return getWorkspaceAgentChatDir(workspaceId);
  }

  function getWorkspaceChatSessionsFile(workspaceId) {
    const wsDir = getWorkspaceDir(workspaceId);
    return wsDir ? join(wsDir, "agent_chat", "sessions.json") : "";
  }

  function getWorkspaceVideoCacheDir(workspaceId) {
    const contentDir = getWorkspaceContentDir(workspaceId);
    return contentDir ? join(contentDir, "video_cache") : uploadsDir;
  }

  function getWorkspaceOutputsDir(workspaceId) {
    const contentDir = getWorkspaceContentDir(workspaceId);
    return contentDir ? join(contentDir, "outputs") : defaultOutputDir;
  }

  function getWorkspaceAssetsDir(workspaceId) {
    const wsDir = getWorkspaceDir(workspaceId);
    return wsDir ? join(wsDir, "assets") : "";
  }

  function getWorkspaceAssetsLibFile(workspaceId) {
    const assetsDir = getWorkspaceAssetsDir(workspaceId);
    return assetsDir ? join(assetsDir, "library.json") : "";
  }

  function ensureWorkspaceDirs(workspaceId) {
    const wsDir = getWorkspaceDir(workspaceId);
    if (!wsDir) return null;
    const contentDir = join(wsDir, "content");
    const agentChatDir = join(wsDir, "agent_chat");
    const videoCacheDir = join(contentDir, "video_cache");
    const outputsDir = join(contentDir, "outputs");
    const assetsDir = join(wsDir, "assets");
    mkdirSync(getProjectsRootDir(), { recursive: true });
    mkdirSync(contentDir, { recursive: true });
    mkdirSync(agentChatDir, { recursive: true });
    mkdirSync(videoCacheDir, { recursive: true });
    mkdirSync(outputsDir, { recursive: true });
    mkdirSync(assetsDir, { recursive: true });
    const libFile = join(assetsDir, "library.json");
    if (!existsSync(libFile)) {
      writeFileSync(libFile, JSON.stringify({ items: [], groups: [] }, null, 2), "utf8");
    }
    const sessionsFile = join(agentChatDir, "sessions.json");
    if (!existsSync(sessionsFile)) {
      writeFileSync(sessionsFile, JSON.stringify({ sessions: [], activeSessionId: "", updatedAt: "" }, null, 2), "utf8");
    }
    return {
      wsDir,
      contentDir,
      agentChatDir,
      agentCacheDir: agentChatDir,
      videoCacheDir,
      outputsDir,
      assetsDir,
      libFile,
      sessionsFile
    };
  }

  function normalizeChatSessionsPayload(raw) {
    const rawSessions = Array.isArray(raw?.sessions) ? raw.sessions : [];
    const sessions = rawSessions
      .filter((s) => s && typeof s === "object")
      .slice(0, 20)
      .map((s, idx) => {
        const rawMsgs = Array.isArray(s.messages) ? s.messages : [];
        const messages = rawMsgs
          .filter((m) => m && typeof m === "object")
          .slice(-80)
          .map((m) => {
            const cleanMsg = {
              id: typeof m.id === "string" && m.id.trim() ? m.id.trim() : `msg_${Date.now().toString(36)}_${idx}`,
              role: typeof m.role === "string" ? m.role : "user",
              text: typeof m.text === "string" ? m.text : ""
            };
            if (m.isSummary) cleanMsg.isSummary = true;
            if (Number.isFinite(Number(m.compressedCount)) && Number(m.compressedCount) > 0) {
              cleanMsg.compressedCount = Number(m.compressedCount);
            }
            if (typeof m.extractedPrompt === "string" && m.extractedPrompt) {
              cleanMsg.extractedPrompt = m.extractedPrompt;
            }
            if (typeof m.modelLabel === "string" && m.modelLabel) {
              cleanMsg.modelLabel = m.modelLabel;
            }
            if (m.createdAt) cleanMsg.createdAt = m.createdAt;
            if (Array.isArray(m.images) && m.images.length > 0) {
              const cleanImages = m.images
                .filter((im) => im && typeof im === "object")
                .slice(0, 12)
                .map((im) => {
                  const existingPath = typeof im.existingPath === "string" ? im.existingPath.trim() : "";
                  const previewUrl =
                    existingPath && typeof im.previewUrl === "string" && !im.previewUrl.startsWith("data:")
                      ? im.previewUrl
                      : existingPath
                        ? `api/dsh-sandai-video/media?kind=chat&path=${encodeURIComponent(existingPath)}`
                        : undefined;
                  return {
                    name: typeof im.name === "string" ? im.name : "image.png",
                    ...(previewUrl ? { previewUrl } : {}),
                    ...(existingPath ? { existingPath } : {})
                  };
                })
                .filter((im) => im.existingPath || im.previewUrl);
              if (cleanImages.length > 0) cleanMsg.images = cleanImages;
            }
            return cleanMsg;
          });
        return {
          id: typeof s.id === "string" && s.id.trim() ? s.id.trim() : `sess_${Date.now().toString(36)}_${idx}`,
          title: typeof s.title === "string" && s.title.trim() ? s.title.trim().slice(0, 80) : "新会话",
          customTitle: Boolean(s.customTitle),
          createdAt: Number(s.createdAt) || Number(s.updatedAt) || Date.now(),
          updatedAt: Number(s.updatedAt) || Date.now(),
          messages
        };
      });
    const rawActive = typeof raw?.activeSessionId === "string" ? raw.activeSessionId.trim() : "";
    const activeSessionId = sessions.some((s) => s.id === rawActive) ? rawActive : (sessions[0]?.id || "");
    const updatedAt = typeof raw?.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString();
    return { sessions, activeSessionId, updatedAt };
  }

  function getWorkspaceChatSessions(workspaceId) {
    const safeId = sanitizeWorkspaceFolderId(workspaceId);
    if (!safeId) {
      return { exists: false, sessions: [], activeSessionId: "", updatedAt: "", chatDir: "", sessionsFile: "" };
    }
    const chatDir = getWorkspaceAgentChatDir(safeId);
    const sessionsFile = getWorkspaceChatSessionsFile(safeId);
    if (!sessionsFile || !existsSync(sessionsFile)) {
      return { exists: false, sessions: [], activeSessionId: "", updatedAt: "", chatDir, sessionsFile };
    }
    try {
      const parsed = JSON.parse(readFileSync(sessionsFile, "utf8"));
      const normalized = normalizeChatSessionsPayload(parsed);
      return {
        exists: true,
        ...normalized,
        chatDir,
        sessionsFile
      };
    } catch {
      return { exists: false, sessions: [], activeSessionId: "", updatedAt: "", chatDir, sessionsFile };
    }
  }

  function saveWorkspaceChatSessions(workspaceId, payload) {
    const safeId = sanitizeWorkspaceFolderId(workspaceId);
    if (!safeId) throw new Error("无效的工程 ID");
    const dirs = ensureWorkspaceDirs(safeId);
    if (!dirs?.sessionsFile) throw new Error("无法创建工程对话存储目录");
    const normalized = normalizeChatSessionsPayload({
      sessions: payload?.sessions,
      activeSessionId: payload?.activeSessionId,
      updatedAt: new Date().toISOString()
    });
    writeFileSync(dirs.sessionsFile, JSON.stringify(normalized, null, 2), "utf8");
    return {
      ...normalized,
      chatDir: dirs.agentChatDir,
      sessionsFile: dirs.sessionsFile
    };
  }

  function getAssetLibDir() {
    return getProjectsRootDir();
  }

  function getProjectAssetDir(projectId) {
    const wsAssets = getWorkspaceAssetsDir(projectId);
    return wsAssets || getProjectsRootDir();
  }

  function getSceneLibDir() {
    return join(getMediaRootDir(), "public");
  }

  function getPublicLibDirs(root = getMediaRootDir()) {
    return [join(root, "public")];
  }

  function getProjectLibDir() {
    return getProjectsRootDir();
  }

  function ensureMediaLibraryDirs() {
    mkdirSync(getMediaRootDir(), { recursive: true });
    mkdirSync(getProjectsRootDir(), { recursive: true });
  }

  mkdirSync(rootDir, { recursive: true });
  ensureMediaLibraryDirs();

  function defaultConfig() {
    const initialKey = process.env.SAND_API_KEY || "";
    return {
      apiKey: initialKey,
      baseUrl: DEFAULT_SANDAI_URL,
      model: "magi-2",
      activeProviderId: BUILTIN_PROVIDER_ID,
      videoProviders: [
        {
          id: BUILTIN_PROVIDER_ID,
          name: "Sand AI 国内站",
          baseUrl: DEFAULT_SANDAI_URL,
          apiKey: initialKey,
          models: ["magi-2"],
          activeModel: "magi-2",
          isBuiltin: true
        }
      ],
      mediaRootDir: defaultMediaRootDir,
      sceneDirs: getPublicLibDirs(defaultMediaRootDir),
      autoArchiveOnStart: true,
      outputDir: defaultOutputDir,
      defaultDuration: 5,
      defaultAspectRatio: "9:16",
      defaultResolution: "1080p",
      defaultGenerateAudio: true,
      defaultEnhancePrompt: false,
      agentEnabled: false
    };
  }

  function loadConfig() {
    const base = defaultConfig();
    if (!existsSync(configFile)) return base;
    try {
      const parsed = JSON.parse(readFileSync(configFile, "utf8"));
      const { videoProviders, activeProviderId } = normalizeVideoProviders(
        parsed,
        typeof parsed.apiKey === "string" ? parsed.apiKey : base.apiKey,
        typeof parsed.baseUrl === "string" ? parsed.baseUrl : base.baseUrl,
        typeof parsed.model === "string" ? parsed.model : base.model
      );
      const active = videoProviders.find((p) => p.id === activeProviderId) || videoProviders[0];
      const resolvedMediaRoot =
        typeof parsed.mediaRootDir === "string" && parsed.mediaRootDir.trim() !== ""
          ? resolve(parsed.mediaRootDir.trim())
          : defaultMediaRootDir;
      return {
        ...base,
        ...parsed,
        apiKey: active ? active.apiKey : (parsed.apiKey || base.apiKey),
        baseUrl: active ? active.baseUrl : (parsed.baseUrl || base.baseUrl),
        model: active ? active.activeModel : (parsed.model || base.model),
        videoProviders,
        activeProviderId,
        mediaRootDir: resolvedMediaRoot,
        sceneDirs: getPublicLibDirs(resolvedMediaRoot),
        outputDir:
          typeof parsed.outputDir === "string" &&
          parsed.outputDir.trim() !== "" &&
          resolve(parsed.outputDir.trim()).toLowerCase() !== resolve(legacyDefaultOutputDir).toLowerCase()
            ? parsed.outputDir.trim()
            : base.outputDir
      };
    } catch {
      return base;
    }
  }

  function saveConfig(next) {
    mkdirSync(rootDir, { recursive: true });
    if (next.outputDir) mkdirSync(next.outputDir, { recursive: true });
    writeFileSync(configFile, JSON.stringify(next, null, 2), "utf8");
  }

  function loadTasks() {
    if (!existsSync(tasksFile)) return [];
    try {
      const parsed = JSON.parse(readFileSync(tasksFile, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveTasks(tasks) {
    mkdirSync(rootDir, { recursive: true });
    writeFileSync(tasksFile, JSON.stringify(tasks, null, 2), "utf8");
  }

  function loadBatches() {
    if (!existsSync(batchesFile)) return [];
    try {
      const parsed = JSON.parse(readFileSync(batchesFile, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveBatches(batches) {
    mkdirSync(rootDir, { recursive: true });
    writeFileSync(batchesFile, JSON.stringify(batches, null, 2), "utf8");
  }

  function loadAssetCache() {
    if (!existsSync(cacheFile)) return {};
    try {
      const parsed = JSON.parse(readFileSync(cacheFile, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveAssetCache(cache) {
    mkdirSync(rootDir, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(cache, null, 2), "utf8");
  }

  function sortSkills(list) {
    if (!Array.isArray(list)) return [];
    return [...list].sort((a, b) => {
      const pinA = a?.pinned ? 1 : 0;
      const pinB = b?.pinned ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      if (pinA && pinB) {
        const pa = Date.parse(a?.pinnedAt || "") || 0;
        const pb = Date.parse(b?.pinnedAt || "") || 0;
        if (pa !== pb) return pb - pa;
      }
      const ta = Date.parse(a?.lastUsedAt || a?.createdAt || a?.updatedAt || "") || 0;
      const tb = Date.parse(b?.lastUsedAt || b?.createdAt || b?.updatedAt || "") || 0;
      return tb - ta;
    });
  }

  function loadSkills() {
    if (!existsSync(skillsFile)) {
      return [];
    }
    try {
      const parsed = JSON.parse(readFileSync(skillsFile, "utf8"));
      return Array.isArray(parsed)
        ? sortSkills(parsed.filter((s) => s && s.id !== "skill_product_studio" && s.id !== "skill_timeline_camera"))
        : [];
    } catch {
      return [];
    }
  }

  function saveSkills(skills) {
    mkdirSync(rootDir, { recursive: true });
    writeFileSync(skillsFile, JSON.stringify(sortSkills(skills), null, 2), "utf8");
  }

  function loadWorkspaceAssetsLibrary(workspaceId) {
    const safeId = sanitizeWorkspaceFolderId(workspaceId);
    if (!safeId) return { items: [], groups: [] };
    const assetsDir = getWorkspaceAssetsDir(safeId);
    const libFile = getWorkspaceAssetsLibFile(safeId);
    if (!libFile || !existsSync(libFile)) return { items: [], groups: [] };
    try {
      const parsed = JSON.parse(readFileSync(libFile, "utf8"));
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const rawGroups = Array.isArray(parsed?.groups) ? parsed.groups : [];
      const items = rawItems
        .filter((it) => it && it.id)
        .map((it) => {
          const fileName = typeof it.fileName === "string" && it.fileName.trim() ? it.fileName.trim() : "";
          const resolvedSource = fileName
            ? join(assetsDir, fileName)
            : typeof it.sourcePath === "string"
              ? it.sourcePath
              : "";
          return {
            ...it,
            workspaceId: safeId,
            projectId: safeId,
            fileName: fileName || (resolvedSource ? basename(resolvedSource) : ""),
            sourcePath: resolvedSource
          };
        });
      const groups = rawGroups
        .filter((g) => g && g.id)
        .map((g) => ({
          ...g,
          workspaceId: safeId,
          projectId: safeId
        }));
      return { items, groups };
    } catch {
      return { items: [], groups: [] };
    }
  }

  function saveWorkspaceAssetsLibrary(workspaceId, lib) {
    const safeId = sanitizeWorkspaceFolderId(workspaceId);
    if (!safeId) return;
    const dirs = ensureWorkspaceDirs(safeId);
    if (!dirs) return;
    const rawItems = Array.isArray(lib?.items) ? lib.items : [];
    const rawGroups = Array.isArray(lib?.groups) ? lib.groups : [];
    const serializedItems = rawItems
      .filter((it) => it && it.id)
      .map((it) => {
        const fileName =
          typeof it.fileName === "string" && it.fileName.trim()
            ? it.fileName.trim()
            : typeof it.sourcePath === "string" && it.sourcePath.trim()
              ? basename(it.sourcePath.trim())
              : "";
        return {
          id: it.id,
          workspaceId: safeId,
          projectId: safeId,
          name: it.name || basename(fileName, extname(fileName)) || "asset",
          mediaType: it.mediaType || inferMediaType(extname(fileName).toLowerCase()),
          fileName,
          groupId: it.groupId || null,
          ...(it.angle ? { angle: it.angle } : {}),
          createdAt: it.createdAt || new Date().toISOString(),
          updatedAt: it.updatedAt || new Date().toISOString()
        };
      });
    const serializedGroups = rawGroups
      .filter((g) => g && g.id)
      .map((g) => ({
        id: g.id,
        workspaceId: safeId,
        projectId: safeId,
        name: g.name || "Group",
        createdAt: g.createdAt || new Date().toISOString(),
        updatedAt: g.updatedAt || new Date().toISOString()
      }));
    writeFileSync(
      dirs.libFile,
      JSON.stringify({ items: serializedItems, groups: serializedGroups }, null, 2),
      "utf8"
    );
  }

  function loadAssetsLibrary(scopeId = "") {
    const sid = sanitizeWorkspaceFolderId(scopeId);
    if (sid) return loadWorkspaceAssetsLibrary(sid);
    const items = [];
    const groups = [];
    const projectsRoot = getProjectsRootDir();
    if (!existsSync(projectsRoot)) return { items, groups };
    try {
      const entries = readdirSync(projectsRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const wsLib = loadWorkspaceAssetsLibrary(entry.name);
        if (wsLib.items.length) items.push(...wsLib.items);
        if (wsLib.groups.length) groups.push(...wsLib.groups);
      }
    } catch {}
    return { items, groups };
  }

  function saveAssetsLibrary(lib, scopeId = "") {
    const sid = sanitizeWorkspaceFolderId(scopeId);
    if (sid) {
      saveWorkspaceAssetsLibrary(sid, lib);
      return;
    }
    // Group by workspaceId if no explicit scopeId was passed
    const byWs = new Map();
    for (const it of Array.isArray(lib?.items) ? lib.items : []) {
      const wid = sanitizeWorkspaceFolderId(it?.workspaceId || it?.projectId);
      if (!wid) continue;
      if (!byWs.has(wid)) byWs.set(wid, { items: [], groups: [] });
      byWs.get(wid).items.push(it);
    }
    for (const g of Array.isArray(lib?.groups) ? lib.groups : []) {
      const wid = sanitizeWorkspaceFolderId(g?.workspaceId || g?.projectId);
      if (!wid) continue;
      if (!byWs.has(wid)) byWs.set(wid, { items: [], groups: [] });
      byWs.get(wid).groups.push(g);
    }
    for (const [wid, wsLib] of byWs.entries()) {
      saveWorkspaceAssetsLibrary(wid, wsLib);
    }
  }

  function findAssetWorkspaceById(assetId) {
    if (!assetId) return "";
    const projectsRoot = getProjectsRootDir();
    if (!existsSync(projectsRoot)) return "";
    try {
      const entries = readdirSync(projectsRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const wsLib = loadWorkspaceAssetsLibrary(entry.name);
        if (wsLib.items.some((it) => it && it.id === assetId)) return entry.name;
      }
    } catch {}
    return "";
  }

  function findGroupWorkspaceById(groupId) {
    if (!groupId) return "";
    const projectsRoot = getProjectsRootDir();
    if (!existsSync(projectsRoot)) return "";
    try {
      const entries = readdirSync(projectsRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const wsLib = loadWorkspaceAssetsLibrary(entry.name);
        if (wsLib.groups.some((g) => g && g.id === groupId)) return entry.name;
      }
    } catch {}
    return "";
  }

  function isRegisteredAssetPath(candidatePath) {
    if (!candidatePath) return false;
    const norm = resolve(candidatePath).toLowerCase();
    if (isPathInside(norm, getProjectsRootDir())) return true;
    const lib = loadAssetsLibrary();
    return lib.items.some((it) => it && typeof it.sourcePath === "string" && resolve(it.sourcePath).toLowerCase() === norm);
  }

  function loadWorkspaces() {
    const projectsRoot = getProjectsRootDir();
    if (!existsSync(projectsRoot)) return [];
    const result = [];
    try {
      const entries = readdirSync(projectsRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const folderName = entry.name;
        const projectFile = join(projectsRoot, folderName, "content", "project.json");
        if (!existsSync(projectFile)) continue;
        try {
          const parsed = JSON.parse(readFileSync(projectFile, "utf8"));
          if (!parsed || typeof parsed !== "object") continue;
          result.push({
            ...parsed,
            id: folderName,
            folderName
          });
        } catch {}
      }
    } catch {}
    return result;
  }

  function saveWorkspaceFile(ws) {
    if (!ws || !ws.id) return;
    const dirs = ensureWorkspaceDirs(ws.id);
    if (!dirs) return;
    const projectFile = join(dirs.contentDir, "project.json");
    writeFileSync(
      projectFile,
      JSON.stringify(
        {
          id: ws.id,
          folderName: ws.folderName || ws.id,
          name: ws.name || "未命名",
          createdAt: ws.createdAt || new Date().toISOString(),
          updatedAt: ws.updatedAt || new Date().toISOString(),
          canvasState: ws.canvasState !== undefined ? ws.canvasState : null
        },
        null,
        2
      ),
      "utf8"
    );
  }

  function computeWorkspaceCover(ws, allTasks, assetsLib) {
    const nodes = Array.isArray(ws?.canvasState?.projects) ? ws.canvasState.projects : [];
    const nodeIds = new Set(nodes.map((n) => n?.id).filter(Boolean));
    const taskIds = new Set(nodes.map((n) => n?.taskId).filter(Boolean));
    const wsDir = getWorkspaceDir(ws.id);
    const wsAssetsDir = getWorkspaceAssetsDir(ws.id);

    // 1. Prefer latest succeeded video generated in this workspace
    const matchedTasks = (allTasks || [])
      .filter((t) => {
        if (!t || t.status !== "succeeded") return false;
        const vidPath =
          (typeof t.localVideoPath === "string" && t.localVideoPath.trim()) ||
          (typeof t.outputFilePath === "string" && t.outputFilePath.trim()) ||
          "";
        if (!vidPath || !existsSync(vidPath)) return false;
        return (
          t.workspaceId === ws.id ||
          nodeIds.has(t.projectId) ||
          taskIds.has(t.id) ||
          (wsDir && isPathInside(vidPath, wsDir))
        );
      })
      .sort((a, b) => (Date.parse(b.completedAt || b.updatedAt || b.createdAt || "") || 0) - (Date.parse(a.completedAt || a.updatedAt || a.createdAt || "") || 0));

    if (matchedTasks.length > 0) {
      const top = matchedTasks[0];
      const vidPath = top.localVideoPath || top.outputFilePath;
      return {
        coverType: "video",
        coverUrl: `api/dsh-sandai-video/media?kind=output&path=${encodeURIComponent(vidPath)}`
      };
    }

    // 2. Fallback to added image in workspace nodes (productImages / selectedScenePaths)
    for (const node of nodes) {
      const prodImgs = Array.isArray(node?.productImages) ? node.productImages : [];
      for (const im of prodImgs) {
        const p = typeof im?.existingPath === "string" ? im.existingPath.trim() : "";
        if (!p || !existsSync(p)) continue;
        const kind = wsAssetsDir && isPathInside(p, wsAssetsDir) ? "asset" : "upload";
        return {
          coverType: "image",
          coverUrl: `api/dsh-sandai-video/media?kind=${kind}&path=${encodeURIComponent(p)}`
        };
      }
      const scenePaths = Array.isArray(node?.selectedScenePaths) ? node.selectedScenePaths : [];
      for (const sp of scenePaths) {
        if (typeof sp === "string" && sp.trim() && existsSync(sp)) {
          return {
            coverType: "image",
            coverUrl: `api/dsh-sandai-video/media?kind=scene&path=${encodeURIComponent(sp)}`
          };
        }
      }
    }

    // 3. Fallback to first image in this workspace's asset library
    const wsImages = (assetsLib?.items || []).filter(
      (it) =>
        it &&
        (it.workspaceId === ws.id || it.projectId === ws.id) &&
        (it.mediaType || "image") === "image" &&
        typeof it.sourcePath === "string" &&
        existsSync(it.sourcePath)
    );
    if (wsImages.length > 0) {
      return {
        coverType: "image",
        coverUrl: `api/dsh-sandai-video/media?kind=asset&id=${encodeURIComponent(wsImages[0].id)}&workspaceId=${encodeURIComponent(ws.id)}`
      };
    }

    return { coverType: "none", coverUrl: "" };
  }

  function listEnrichedWorkspaces() {
    const list = loadWorkspaces();
    const allTasks = loadTasks();
    return list
      .map((ws) => {
        const wsAssets = loadWorkspaceAssetsLibrary(ws.id);
        return {
          ...ws,
          ...computeWorkspaceCover(ws, allTasks, wsAssets)
        };
      })
      .sort((a, b) => (Date.parse(b.updatedAt || b.createdAt || "") || 0) - (Date.parse(a.updatedAt || a.createdAt || "") || 0));
  }

  function upsertWorkspace(payload) {
    const now = new Date().toISOString();
    const requestedId = typeof payload?.id === "string" ? sanitizeWorkspaceFolderId(payload.id) : "";
    let id = requestedId;
    let prev = null;
    if (id) {
      const existingFile = getWorkspaceProjectFile(id);
      if (existingFile && existsSync(existingFile)) {
        try {
          prev = JSON.parse(readFileSync(existingFile, "utf8"));
        } catch {}
      }
    }
    if (!id || (!prev && !/^\d{8}_[a-f0-9]{6}$/i.test(id))) {
      let candidate = generateWorkspaceFolderName();
      while (existsSync(getWorkspaceDir(candidate))) {
        candidate = generateWorkspaceFolderName();
      }
      id = candidate;
    }
    const rawName = typeof payload?.name === "string" ? payload.name.trim() : "";
    const next = {
      id,
      folderName: id,
      name: rawName || prev?.name || "未命名",
      createdAt: prev?.createdAt || payload?.createdAt || now,
      updatedAt: payload?.touchUpdatedAt === false && prev?.updatedAt ? prev.updatedAt : now,
      canvasState: payload?.canvasState !== undefined ? payload.canvasState : (prev?.canvasState || null)
    };
    saveWorkspaceFile(next);
    return next;
  }

  function renameWorkspace(id, nextName) {
    const clean = String(nextName || "").trim();
    const safeId = sanitizeWorkspaceFolderId(id);
    if (!safeId || !clean) return null;
    const projectFile = getWorkspaceProjectFile(safeId);
    if (!projectFile || !existsSync(projectFile)) return null;
    let prev = null;
    try {
      prev = JSON.parse(readFileSync(projectFile, "utf8"));
    } catch {
      return null;
    }
    // Only update display name in project.json; folder name and paths remain permanently fixed
    const updated = {
      ...prev,
      id: safeId,
      folderName: safeId,
      name: clean.slice(0, 60),
      updatedAt: new Date().toISOString()
    };
    saveWorkspaceFile(updated);
    return updated;
  }

  function deleteWorkspace(id) {
    const safeId = sanitizeWorkspaceFolderId(id);
    if (!safeId) return { removed: false, assetCleanup: { removedItems: 0, removedGroups: 0 } };
    const wsDir = getWorkspaceDir(safeId);
    const existed = Boolean(wsDir && existsSync(wsDir));
    if (wsDir && isPathInside(wsDir, getProjectsRootDir()) && existsSync(wsDir)) {
      try {
        rmSync(wsDir, { recursive: true, force: true });
      } catch {
        rm(wsDir, { recursive: true, force: true }).catch(() => {});
      }
    }
    // Also remove tasks belonging to this workspace from tasks.json
    const allTasks = loadTasks();
    const remainingTasks = allTasks.filter((t) => {
      if (!t) return false;
      if (t.workspaceId === safeId) return false;
      if (wsDir && t.projectDir && isPathInside(t.projectDir, wsDir)) return false;
      if (wsDir && t.localVideoPath && isPathInside(t.localVideoPath, wsDir)) return false;
      return true;
    });
    if (remainingTasks.length !== allTasks.length) {
      saveTasks(remainingTasks);
    }
    return { removed: existed, assetCleanup: { removedItems: 0, removedGroups: 0 } };
  }

  function deleteProjectAssets(projectId, deleteFiles = true) {
    const pid = sanitizeWorkspaceFolderId(projectId);
    if (!pid) return { removedItems: 0, removedGroups: 0 };
    const lib = loadWorkspaceAssetsLibrary(pid);
    const assetsDir = getWorkspaceAssetsDir(pid);
    if (deleteFiles && assetsDir && existsSync(assetsDir)) {
      for (const it of lib.items) {
        if (typeof it.sourcePath === "string" && isPathInside(it.sourcePath, assetsDir)) {
          try {
            if (existsSync(it.sourcePath)) unlinkSync(it.sourcePath);
          } catch {}
        }
      }
    }
    const removedItems = lib.items.length;
    const removedGroups = lib.groups.length;
    if (removedItems > 0 || removedGroups > 0) {
      saveWorkspaceAssetsLibrary(pid, { items: [], groups: [] });
    }
    return { removedItems, removedGroups };
  }

  async function cloneProjectAssets(fromProjectId, toProjectId) {
    const srcPid = typeof fromProjectId === "string" ? fromProjectId.trim() : "";
    const dstPid = typeof toProjectId === "string" ? toProjectId.trim() : "";
    if (!srcPid || !dstPid || srcPid === dstPid) return { clonedItems: 0, clonedGroups: 0 };
    const lib = loadAssetsLibrary();
    const srcGroups = lib.groups.filter((g) => g && g.projectId === srcPid);
    const srcItems = lib.items.filter((it) => it && it.projectId === srcPid);
    if (srcGroups.length === 0 && srcItems.length === 0) return { clonedItems: 0, clonedGroups: 0 };
    ensureMediaLibraryDirs();
    const dstDir = getProjectAssetDir(dstPid);
    await mkdir(dstDir, { recursive: true });
    const now = new Date().toISOString();
    const groupMap = new Map();
    const newGroups = [];
    for (const g of srcGroups) {
      const nextGid = `grp_${Date.now()}_${randomUUID().slice(0, 6)}`;
      groupMap.set(g.id, nextGid);
      newGroups.push({
        ...g,
        id: nextGid,
        projectId: dstPid,
        createdAt: now,
        updatedAt: now
      });
    }
    const newItems = [];
    for (const it of srcItems) {
      let nextSourcePath = it.sourcePath;
      if (typeof it.sourcePath === "string" && existsSync(it.sourcePath)) {
        const ext = extname(it.sourcePath).toLowerCase();
        const base = basename(it.sourcePath, ext).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 80) || `asset_${Date.now()}`;
        let candidate = join(dstDir, `${base}${ext}`);
        let idx = 1;
        while (existsSync(candidate)) {
          candidate = join(dstDir, `${base}_${idx}${ext}`);
          idx += 1;
        }
        try {
          await copyFile(it.sourcePath, candidate);
          nextSourcePath = candidate;
        } catch {}
      }
      newItems.push({
        ...it,
        id: `ast_${Date.now()}_${randomUUID().slice(0, 6)}`,
        projectId: dstPid,
        groupId: it.groupId && groupMap.has(it.groupId) ? groupMap.get(it.groupId) : null,
        sourcePath: nextSourcePath,
        createdAt: now,
        updatedAt: now
      });
    }
    lib.groups = [...newGroups, ...lib.groups];
    lib.items = [...newItems, ...lib.items];
    saveAssetsLibrary(lib);
    return { clonedItems: newItems.length, clonedGroups: newGroups.length };
  }

  function sanitizeProjectFileName(rawName, fallback = "未命名工程") {
    const cleaned = String(rawName || "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 80);
    return cleaned || fallback;
  }

  function scanRawArchivedProjectFiles() {
    const dir = getProjectLibDir();
    if (!existsSync(dir)) return [];
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const records = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
      const filePath = join(dir, entry.name);
      try {
        const parsed = JSON.parse(readFileSync(filePath, "utf8"));
        if (!parsed || typeof parsed !== "object") continue;
        const fallbackName = entry.name.replace(/\.json$/i, "");
        const id = typeof parsed.id === "string" && parsed.id.trim() ? parsed.id.trim() : `proj_${createHash("md5").update(entry.name).digest("hex").slice(0, 10)}`;
        records.push({
          ...parsed,
          id,
          name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : fallbackName,
          fileName: entry.name,
          filePath
        });
      } catch {}
    }
    return records;
  }

  function hydrateArchivedProjectRecord(rec, allTasks) {
    const liveTasks = allTasks.filter((t) => t && (t.projectId === rec.id));
    const embeddedTasks = Array.isArray(rec.tasks) ? rec.tasks.filter((t) => t && typeof t === "object" && t.id) : [];
    const mergedMap = new Map();
    for (const t of embeddedTasks) mergedMap.set(t.id, t);
    for (const t of liveTasks) mergedMap.set(t.id, t);
    const mergedTasks = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    const missingAssets = [];
    const checkPath = (p, label) => {
      if (typeof p === "string" && p.trim() && !existsSync(p)) {
        missingAssets.push({ path: p, name: label || basename(p) });
      }
    };
    const scenePaths = Array.isArray(rec.selectedScenePaths) ? rec.selectedScenePaths.filter((s) => typeof s === "string" && s.trim()) : [];
    for (const sp of scenePaths) checkPath(sp, basename(sp));
    const productImages = Array.isArray(rec.productImages)
      ? rec.productImages
          .filter((im) => im && typeof im === "object")
          .map((im) => {
            const p = typeof im.existingPath === "string" ? im.existingPath : "";
            const missing = Boolean(p && !existsSync(p));
            if (missing) missingAssets.push({ path: p, name: im.name || basename(p) });
            return {
              id: im.id || `p_${randomUUID().slice(0, 8)}`,
              name: im.name || (p ? basename(p) : "图片"),
              existingPath: p,
              angle: im.angle || "",
              mediaType: im.mediaType || "image",
              missing,
              previewUrl: p && !missing ? `api/dsh-sandai-video/media?path=${encodeURIComponent(p)}` : ""
            };
          })
      : [];
    const referenceVideos = Array.isArray(rec.referenceVideos)
      ? rec.referenceVideos
          .filter((v) => v && typeof v === "object")
          .map((v) => {
            const p = typeof v.existingPath === "string" ? v.existingPath : "";
            const missing = Boolean(p && !existsSync(p));
            if (missing) missingAssets.push({ path: p, name: v.name || basename(p) });
            return {
              id: v.id || `v_${randomUUID().slice(0, 8)}`,
              name: v.name || (p ? basename(p) : "视频"),
              existingPath: p,
              durationSec: Number(v.durationSec) || 0,
              missing
            };
          })
      : [];
    const referenceAudios = Array.isArray(rec.referenceAudios)
      ? rec.referenceAudios
          .filter((a) => a && typeof a === "object")
          .map((a) => {
            const p = typeof a.existingPath === "string" ? a.existingPath : "";
            const missing = Boolean(p && !existsSync(p));
            if (missing) missingAssets.push({ path: p, name: a.name || basename(p) });
            return {
              id: a.id || `a_${randomUUID().slice(0, 8)}`,
              name: a.name || (p ? basename(p) : "音频"),
              existingPath: p,
              durationSec: Number(a.durationSec) || 0,
              missing
            };
          })
      : [];

    const succeededTask = mergedTasks.find((t) => t.status === "succeeded" && t.outputFilePath && existsSync(t.outputFilePath));
    let coverUrl = "";
    let coverKind = "";
    if (succeededTask) {
      coverUrl = `api/dsh-sandai-video/media?path=${encodeURIComponent(succeededTask.outputFilePath)}`;
      coverKind = "video";
    } else {
      const firstImg = productImages.find((im) => im.previewUrl);
      if (firstImg) {
        coverUrl = firstImg.previewUrl;
        coverKind = "image";
      } else {
        const firstScene = scenePaths.find((sp) => existsSync(sp));
        if (firstScene) {
          coverUrl = `api/dsh-sandai-video/media?path=${encodeURIComponent(firstScene)}`;
          coverKind = "image";
        }
      }
    }

    return {
      id: rec.id,
      name: rec.name,
      seq: Number(rec.seq) || 1,
      fileName: rec.fileName,
      filePath: rec.filePath,
      prompt: typeof rec.prompt === "string" ? rec.prompt : "",
      aspectRatio: typeof rec.aspectRatio === "string" && rec.aspectRatio ? rec.aspectRatio : "9:16",
      durationInput: String(rec.durationInput || rec.duration || 5),
      selectedProviderId: typeof rec.selectedProviderId === "string" ? rec.selectedProviderId : "",
      selectedModel: typeof rec.selectedModel === "string" ? rec.selectedModel : "",
      resolution: typeof rec.resolution === "string" && rec.resolution ? rec.resolution : "1080p",
      selectedScenePaths: scenePaths,
      productImages,
      referenceVideos,
      referenceAudios,
      activeTaskId: rec.activeTaskId || mergedTasks[0]?.id || null,
      pinned: Boolean(rec.pinned || mergedTasks.some((t) => t.pinned)),
      pinnedAt: rec.pinnedAt || mergedTasks.find((t) => t.pinnedAt)?.pinnedAt || null,
      createdAt: rec.createdAt || rec.archivedAt || new Date().toISOString(),
      updatedAt: rec.updatedAt || rec.archivedAt || new Date().toISOString(),
      archivedAt: rec.archivedAt || rec.updatedAt || new Date().toISOString(),
      tasks: mergedTasks,
      taskCount: mergedTasks.length,
      succeededCount: mergedTasks.filter((t) => t.status === "succeeded").length,
      missingAssets,
      coverUrl,
      coverKind
    };
  }

  function loadArchivedProjects() {
    ensureMediaLibraryDirs();
    const raw = scanRawArchivedProjectFiles();
    const allTasks = loadTasks();
    return raw
      .map((rec) => hydrateArchivedProjectRecord(rec, allTasks))
      .sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        if (a.pinned && b.pinned) {
          const d = new Date(b.pinnedAt || 0).getTime() - new Date(a.pinnedAt || 0).getTime();
          if (d !== 0) return d;
        }
        return new Date(b.archivedAt || b.updatedAt || 0).getTime() - new Date(a.archivedAt || a.updatedAt || 0).getTime();
      });
  }

  function saveArchivedProject(payload) {
    ensureMediaLibraryDirs();
    const dir = getProjectLibDir();
    const existing = scanRawArchivedProjectFiles();
    const projId = typeof payload?.id === "string" && payload.id.trim() ? payload.id.trim() : `proj_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    const prev = existing.find((r) => r.id === projId) || null;
    const desiredName =
      typeof payload?.name === "string" && payload.name.trim()
        ? payload.name.trim()
        : prev?.name || `视频工程 ${Number(payload?.seq) || 1}`;
    const safeBase = sanitizeProjectFileName(desiredName, `视频工程_${projId.slice(-6)}`);

    // Resolve unique filename (reuse prev's filename if same base, avoid colliding with other project IDs)
    const usedByOthers = new Set(
      existing.filter((r) => r.id !== projId).map((r) => r.fileName.toLowerCase())
    );
    let targetFileName = `${safeBase}.json`;
    let suffix = 2;
    while (usedByOthers.has(targetFileName.toLowerCase())) {
      targetFileName = `${safeBase} (${suffix}).json`;
      suffix += 1;
    }
    const targetFilePath = join(dir, targetFileName);

    const allTasks = loadTasks();
    const liveTasks = allTasks.filter((t) => t && t.projectId === projId);
    const prevTasks = Array.isArray(prev?.tasks) ? prev.tasks : [];
    const payloadTasks = Array.isArray(payload?.tasks) ? payload.tasks : [];
    const taskMap = new Map();
    for (const t of prevTasks) if (t?.id) taskMap.set(t.id, t);
    for (const t of payloadTasks) if (t?.id) taskMap.set(t.id, t);
    for (const t of liveTasks) if (t?.id) taskMap.set(t.id, t);
    const mergedTasks = Array.from(taskMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    const nowIso = new Date().toISOString();
    const recordToWrite = {
      id: projId,
      name: desiredName,
      seq: Number(payload?.seq) || prev?.seq || 1,
      prompt: typeof payload?.prompt === "string" ? payload.prompt : prev?.prompt || "",
      aspectRatio: typeof payload?.aspectRatio === "string" && payload.aspectRatio ? payload.aspectRatio : prev?.aspectRatio || "9:16",
      durationInput: String(payload?.durationInput || payload?.duration || prev?.durationInput || 5),
      selectedProviderId: typeof payload?.selectedProviderId === "string" ? payload.selectedProviderId : prev?.selectedProviderId || "",
      selectedModel: typeof payload?.selectedModel === "string" ? payload.selectedModel : prev?.selectedModel || "",
      resolution: typeof payload?.resolution === "string" && payload.resolution ? payload.resolution : prev?.resolution || "1080p",
      selectedScenePaths: Array.isArray(payload?.selectedScenePaths)
        ? payload.selectedScenePaths.filter((s) => typeof s === "string" && s.trim())
        : Array.isArray(prev?.selectedScenePaths)
          ? prev.selectedScenePaths
          : [],
      productImages: Array.isArray(payload?.productImages)
        ? payload.productImages
            .filter((im) => im && typeof im === "object" && typeof im.existingPath === "string" && im.existingPath.trim())
            .map((im) => ({
              id: im.id || `p_${randomUUID().slice(0, 8)}`,
              name: im.name || basename(im.existingPath),
              existingPath: im.existingPath,
              angle: im.angle || "",
              mediaType: im.mediaType || "image"
            }))
        : Array.isArray(prev?.productImages)
          ? prev.productImages
          : [],
      referenceVideos: Array.isArray(payload?.referenceVideos)
        ? payload.referenceVideos
            .filter((v) => v && typeof v === "object" && typeof v.existingPath === "string" && v.existingPath.trim())
            .map((v) => ({
              id: v.id || `v_${randomUUID().slice(0, 8)}`,
              name: v.name || basename(v.existingPath),
              existingPath: v.existingPath,
              durationSec: Number(v.durationSec) || 0
            }))
        : Array.isArray(prev?.referenceVideos)
          ? prev.referenceVideos
          : [],
      referenceAudios: Array.isArray(payload?.referenceAudios)
        ? payload.referenceAudios
            .filter((a) => a && typeof a === "object" && typeof a.existingPath === "string" && a.existingPath.trim())
            .map((a) => ({
              id: a.id || `a_${randomUUID().slice(0, 8)}`,
              name: a.name || basename(a.existingPath),
              existingPath: a.existingPath,
              durationSec: Number(a.durationSec) || 0
            }))
        : Array.isArray(prev?.referenceAudios)
          ? prev.referenceAudios
          : [],
      activeTaskId: payload?.activeTaskId || mergedTasks[0]?.id || prev?.activeTaskId || null,
      pinned: payload?.pinned !== undefined ? Boolean(payload.pinned) : Boolean(prev?.pinned || mergedTasks.some((t) => t.pinned)),
      pinnedAt: payload?.pinnedAt !== undefined ? payload.pinnedAt : prev?.pinnedAt || mergedTasks.find((t) => t.pinnedAt)?.pinnedAt || null,
      createdAt: payload?.createdAt || prev?.createdAt || nowIso,
      updatedAt: nowIso,
      archivedAt: payload?.archivedAt || nowIso,
      tasks: mergedTasks
    };

    writeFileSync(targetFilePath, JSON.stringify(recordToWrite, null, 2), "utf8");
    if (prev && prev.filePath && resolve(prev.filePath).toLowerCase() !== resolve(targetFilePath).toLowerCase()) {
      try {
        if (existsSync(prev.filePath)) unlinkSync(prev.filePath);
      } catch {}
    }

    return hydrateArchivedProjectRecord(
      { ...recordToWrite, fileName: targetFileName, filePath: targetFilePath },
      allTasks
    );
  }

  function renameArchivedProject(id, newName) {
    const existing = scanRawArchivedProjectFiles();
    const prev = existing.find((r) => r.id === id);
    if (!prev) return null;
    const cleanName = String(newName || "").trim();
    if (!cleanName) return null;
    return saveArchivedProject({
      ...prev,
      name: cleanName,
      archivedAt: prev.archivedAt || prev.updatedAt || new Date().toISOString()
    });
  }

  function pinArchivedProject(id, pinned) {
    const existing = scanRawArchivedProjectFiles();
    const prev = existing.find((r) => r.id === id);
    const pinnedAt = pinned ? new Date().toISOString() : null;
    // Sync pin flag on matching tasks too
    const tasks = loadTasks();
    let tasksChanged = false;
    const nextTasks = tasks.map((t) => {
      if (t && (t.projectId || t.id) === id) {
        tasksChanged = true;
        return { ...t, pinned: Boolean(pinned), pinnedAt };
      }
      return t;
    });
    if (tasksChanged) saveTasks(nextTasks);
    if (!prev) return null;
    return saveArchivedProject({
      ...prev,
      pinned: Boolean(pinned),
      pinnedAt,
      archivedAt: prev.archivedAt || prev.updatedAt || new Date().toISOString()
    });
  }

  function deleteArchivedProject(id, deleteFiles = false) {
    const existing = scanRawArchivedProjectFiles();
    const prev = existing.find((r) => r.id === id);
    const removedOutputFiles = [];
    if (prev && prev.filePath && existsSync(prev.filePath)) {
      try {
        unlinkSync(prev.filePath);
      } catch {}
    }
    const tasks = loadTasks();
    const toRemove = tasks.filter((t) => t && (t.projectId === id || t.id === id));
    const embeddedToRemove = Array.isArray(prev?.tasks) ? prev.tasks : [];
    if (deleteFiles) {
      const seenPaths = new Set();
      for (const t of [...toRemove, ...embeddedToRemove]) {
        if (t?.outputFilePath && !seenPaths.has(t.outputFilePath) && existsSync(t.outputFilePath)) {
          seenPaths.add(t.outputFilePath);
          try {
            unlinkSync(t.outputFilePath);
            removedOutputFiles.push(t.outputFilePath);
          } catch {}
        }
      }
    }
    if (toRemove.length > 0) {
      const removeSet = new Set(toRemove.map((t) => t.id));
      saveTasks(tasks.filter((t) => !removeSet.has(t.id)));
    }
    const assetCleanup = deleteProjectAssets(id, deleteFiles);
    return { removed: Boolean(prev || toRemove.length > 0 || assetCleanup.removedItems > 0), removedTaskCount: toRemove.length, removedOutputFiles, assetCleanup };
  }

  function syncArchivedProjectTasks(projectId) {
    if (!projectId) return;
    const existing = scanRawArchivedProjectFiles();
    const prev = existing.find((r) => r.id === projectId);
    if (!prev) return;
    saveArchivedProject({
      ...prev,
      archivedAt: prev.archivedAt || prev.updatedAt || new Date().toISOString()
    });
  }

  return {
    rootDir,
    uploadsDir,
    chatImagesDir,
    defaultOutputDir,
    defaultMediaRootDir,
    get mediaRootDir() {
      return getMediaRootDir();
    },
    get projectsDir() {
      return getProjectsRootDir();
    },
    sanitizeWorkspaceFolderId,
    getWorkspaceDir,
    getWorkspaceContentDir,
    getWorkspaceProjectFile,
    getWorkspaceAgentChatDir,
    getWorkspaceAgentCacheDir,
    getWorkspaceChatSessionsFile,
    getWorkspaceChatSessions,
    saveWorkspaceChatSessions,
    getWorkspaceVideoCacheDir,
    getWorkspaceOutputsDir,
    getWorkspaceAssetsDir,
    getWorkspaceAssetsLibFile,
    ensureWorkspaceDirs,
    loadWorkspaceAssetsLibrary,
    saveWorkspaceAssetsLibrary,
    findAssetWorkspaceById,
    findGroupWorkspaceById,
    get assetLibDir() {
      return getAssetLibDir();
    },
    getProjectAssetDir,
    get sceneLibDir() {
      return getSceneLibDir();
    },
    getPublicLibDirs,
    get projectLibDir() {
      return getProjectLibDir();
    },
    ensureMediaLibraryDirs,
    loadConfig,
    saveConfig,
    loadTasks,
    saveTasks,
    loadBatches,
    saveBatches,
    loadAssetCache,
    saveAssetCache,
    loadSkills,
    saveSkills,
    loadAssetsLibrary,
    saveAssetsLibrary,
    isRegisteredAssetPath,
    deleteProjectAssets,
    cloneProjectAssets,
    loadArchivedProjects,
    saveArchivedProject,
    renameArchivedProject,
    pinArchivedProject,
    deleteArchivedProject,
    syncArchivedProjectTasks,
    loadWorkspaces,
    saveWorkspaceFile,
    listEnrichedWorkspaces,
    upsertWorkspace,
    renameWorkspace,
    deleteWorkspace
  };
}

function pickNativeImageFiles({ multiple = true, title = "选择素材文件", allowMedia = false } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (process.platform !== "win32") {
      rejectPromise(new Error("当前系统暂不支持原生文件选择器，请直接拖拽或手动输入文件路径"));
      return;
    }
    const safeTitle = String(title || "选择文件").replace(/'/g, "''");
    const filterStr = allowMedia
      ? "媒体文件(图片/视频/音频)|*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tif;*.tiff;*.gif;*.heic;*.heif;*.mp4;*.mov;*.wav;*.mp3|图片文件|*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tif;*.tiff;*.gif;*.heic;*.heif|视频文件|*.mp4;*.mov|音频文件|*.wav;*.mp3|所有文件|*.*"
      : "图片文件|*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tif;*.tiff;*.gif;*.heic;*.heif|所有文件|*.*";
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = '${safeTitle}'
$dlg.Filter = '${filterStr}'
$dlg.Multiselect = $${multiple ? "true" : "false"}
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$res = $dlg.ShowDialog($form)
$form.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
  $arr = @($dlg.FileNames)
  ConvertTo-Json -InputObject $arr -Compress
} else {
  '[]'
}
`;
    execFile(
      "powershell.exe",
      ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          rejectPromise(err);
          return;
        }
        try {
          const text = String(stdout || "").trim() || "[]";
          const parsed = JSON.parse(text);
          resolvePromise(Array.isArray(parsed) ? parsed.filter((p) => typeof p === "string" && p.trim()) : []);
        } catch (parseErr) {
          rejectPromise(parseErr);
        }
      }
    );
  });
}

function pickNativeFolder({ title = "选择视频导出目录", initialDir = "" } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (process.platform !== "win32") {
      rejectPromise(new Error("当前系统暂不支持原生文件夹选择器，请手动输入目录路径"));
      return;
    }
    const safeTitle = String(title || "选择文件夹").replace(/'/g, "''");
    const safeInit = String(initialDir || "").replace(/'/g, "''");
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '${safeTitle}'
$dlg.ShowNewFolderButton = $true
if ('${safeInit}' -ne '' -and (Test-Path '${safeInit}')) {
  $dlg.SelectedPath = '${safeInit}'
}
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$res = $dlg.ShowDialog($form)
$form.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
  ConvertTo-Json -InputObject $dlg.SelectedPath -Compress
} else {
  '""'
}
`;
    execFile(
      "powershell.exe",
      ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          rejectPromise(err);
          return;
        }
        try {
          const text = String(stdout || "").trim() || '""';
          const parsed = JSON.parse(text);
          resolvePromise(typeof parsed === "string" ? parsed.trim() : "");
        } catch (parseErr) {
          rejectPromise(parseErr);
        }
      }
    );
  });
}

// ============================================================================
// Local Scene Library Scanner
// ============================================================================

async function scanSceneDirectories(sceneDirs, maxDepth = 4) {
  const results = [];
  const seen = new Set();

  async function walk(rootDir, currentDir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(rootDir, fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (!IMAGE_EXTENSIONS.has(ext)) continue;
        const normKey = process.platform === "win32" ? fullPath.toLowerCase() : fullPath;
        if (seen.has(normKey)) continue;
        seen.add(normKey);
        try {
          const info = await stat(fullPath);
          const rel = relative(rootDir, fullPath);
          const parts = rel.split(/[\\/]/);
          const category = parts.length > 1 ? parts.slice(0, -1).join("/") : basename(rootDir);
          results.push({
            path: fullPath,
            name: entry.name,
            category,
            rootDir,
            size: info.size,
            mtimeMs: info.mtimeMs,
            url: `api/dsh-sandai-video/media?kind=scene&path=${encodeURIComponent(fullPath)}`
          });
        } catch {}
      }
    }
  }

  for (const dir of sceneDirs) {
    const resolved = resolve(dir);
    if (!existsSync(resolved)) continue;
    await walk(resolved, resolved, 0);
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results;
}

// ============================================================================
// Sand AI API Client (MAGI-2 Native REST)
// ============================================================================

function normalizeBaseUrl(baseUrl) {
  return (baseUrl || "https://api.sandai.cn").trim().replace(/\/+$/, "");
}

function extractExactId(rawText, parsedJson, fallbackField = "assetId") {
  // Preserve 64-bit integer IDs (e.g. Snowflake IDs > Number.MAX_SAFE_INTEGER)
  // that JavaScript's JSON.parse would otherwise silently round.
  if (typeof rawText === "string") {
    const numMatch = /"id"\s*:\s*(\d+)/.exec(rawText);
    if (numMatch) return numMatch[1];
    const strMatch = /"id"\s*:\s*"([^"]+)"/.exec(rawText);
    if (strMatch) return strMatch[1];
  }
  const val = parsedJson?.id ?? parsedJson?.[fallbackField] ?? parsedJson?.data?.id;
  if (val === undefined || val === null || String(val).trim() === "") return null;
  return String(val);
}

async function uploadAssetFile(baseUrl, apiKey, filePath) {
  const buffer = await readFile(filePath);
  const ext = extname(filePath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || "application/octet-stream";
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mime }), basename(filePath));

  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v1/assets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    body: form
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    throw new Error(`上传素材失败 (${basename(filePath)}): ${msg}`);
  }
  const assetId = extractExactId(text, json, "assetId");
  if (!assetId) {
    throw new Error(`上传素材成功但未返回 assetId (${basename(filePath)})`);
  }
  return assetId;
}

async function getOrUploadAsset(store, baseUrl, apiKey, filePath, useCache = true) {
  const buffer = await readFile(filePath);
  const hash = createHash("sha256").update(buffer).digest("hex");
  const cacheKey = `${normalizeBaseUrl(baseUrl)}::${hash}`;
  const cache = store.loadAssetCache();

  if (useCache && cache[cacheKey]?.assetId) {
    return { assetId: String(cache[cacheKey].assetId), cacheKey, fromCache: true };
  }

  const assetId = await uploadAssetFile(baseUrl, apiKey, filePath);
  cache[cacheKey] = {
    assetId,
    filename: basename(filePath),
    uploadedAt: new Date().toISOString()
  };
  store.saveAssetCache(cache);
  return { assetId, cacheKey, fromCache: false };
}

async function createSandAiGeneration(baseUrl, apiKey, payload) {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v2/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    const err = new Error(`创建视频任务失败: ${msg}`);
    err.statusCode = res.status;
    err.rawBody = text;
    throw err;
  }

  const generationId = extractExactId(text, json, "generationId");
  if (!generationId) {
    throw new Error(`创建任务成功但响应中缺少任务 id: ${text}`);
  }
  return { id: generationId, status: json?.status || "queued", raw: json };
}

async function querySandAiGeneration(baseUrl, apiKey, generationId) {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v2/generations/${encodeURIComponent(generationId)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`
    }
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    throw new Error(`查询任务状态失败 (${res.status}): ${msg}`);
  }
  return json;
}

function normalizeCompletionWindowHours(raw, fallback = 2) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(168, n);
}

async function createSandAiBatch(baseUrl, apiKey, { customId, body, completionWindowHours = 2, idempotencyKey = "" }) {
  const hours = normalizeCompletionWindowHours(completionWindowHours, 2);
  const jsonlLine = `${JSON.stringify({ custom_id: String(customId), body })}\n`;
  const form = new FormData();
  form.append("file", new Blob([Buffer.from(jsonlLine, "utf8")], { type: "application/x-ndjson" }), "input.jsonl");
  form.append("completionWindow", `${hours}h`);

  const headers = {
    Authorization: `Bearer ${apiKey}`
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v2/batches`, {
    method: "POST",
    headers,
    body: form
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    const err = new Error(`创建离线批次失败: ${msg}`);
    err.statusCode = res.status;
    err.rawBody = text;
    throw err;
  }

  const batchId = extractExactId(text, json, "batchId");
  if (!batchId) {
    throw new Error(`创建离线批次成功但响应中缺少批次 id: ${text}`);
  }
  const expiresAt =
    json?.expiresAt ||
    json?.expires_at ||
    new Date(Date.now() + hours * 3600 * 1000).toISOString();
  return {
    id: batchId,
    status: String(json?.status || "queued").toLowerCase(),
    expiresAt,
    completionWindowHours: hours,
    raw: json
  };
}

async function querySandAiBatch(baseUrl, apiKey, batchId) {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v2/batches/${encodeURIComponent(batchId)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`
    }
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    const err = new Error(`查询离线批次状态失败 (${res.status}): ${msg}`);
    err.statusCode = res.status;
    throw err;
  }
  return json;
}

async function fetchSandAiBatchResult(baseUrl, apiKey, batchId) {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/v2/batches/${encodeURIComponent(batchId)}/result`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`
    }
  });

  const text = await res.text();
  if (!res.ok) {
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    const msg = json?.error?.message || json?.message || json?.error || text || `HTTP ${res.status}`;
    const err = new Error(`拉取离线批次结果失败 (${res.status}): ${msg}`);
    err.statusCode = res.status;
    throw err;
  }

  const rows = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === "object") rows.push(parsed);
    } catch {}
  }
  return rows;
}

async function downloadVideoFile(videoUrl, destinationPath) {
  const res = await fetch(videoUrl);
  if (!res.ok) {
    throw new Error(`下载视频失败 (HTTP ${res.status})`);
  }
  const arrayBuffer = await res.arrayBuffer();
  await mkdir(resolve(destinationPath, ".."), { recursive: true });
  await writeFile(destinationPath, Buffer.from(arrayBuffer));
}

function decodeDataUrl(dataUrl, fallbackName = "") {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl || "");
  if (!match) {
    throw new Error("无效的文件数据格式（需要 Base64 Data URL）");
  }
  const mime = match[1].toLowerCase();
  const extFromName = extname(fallbackName || "").toLowerCase();
  const extByMime = {
    "image/png": ".png",
    "image/webp": ".webp",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/ogg": ".ogg",
    "audio/aac": ".aac",
    "audio/flac": ".flac"
  };
  const ext = extByMime[mime] || (MIME_BY_EXT[extFromName] ? extFromName : ".bin");
  return {
    mime,
    ext,
    buffer: Buffer.from(match[2], "base64")
  };
}

// ============================================================================
// DeepSeek Harness Built-in LLM Helpers (Prompt Assistant Chat)
// ============================================================================

function getOptionalService(ctx, serviceName) {
  try {
    if (typeof ctx.get === "function") return ctx.get(serviceName, false) ?? ctx.get(serviceName);
    return ctx[serviceName];
  } catch {
    return undefined;
  }
}

function getDefaultDshModel(ctx) {
  try {
    const adm = getOptionalService(ctx, "agentDefaultModel");
    const sel = typeof adm?.currentSelection === "function" ? adm.currentSelection() : undefined;
    if (sel && typeof sel.provider === "string" && sel.provider && typeof sel.model === "string" && sel.model) {
      return { provider: sel.provider, model: sel.model };
    }
  } catch {}
  return null;
}

async function listDshLlmModels(ctx) {
  const llm = getOptionalService(ctx, "llm");
  const defaultRoute = getDefaultDshModel(ctx);
  if (!llm) {
    return { available: false, defaultRoute, models: [] };
  }

  const models = [];
  try {
    const providersRaw = typeof llm.listProviders === "function" ? await Promise.resolve(llm.listProviders()) : [];
    const providers = Array.isArray(providersRaw) ? providersRaw : [];
    for (const p of providers) {
      const providerId = typeof p === "string" ? p : p?.id || p?.provider || p?.name;
      const providerLabel = typeof p === "string" ? p : p?.displayName || p?.name || p?.label || providerId;
      if (!providerId) continue;
      let listed = [];
      try {
        if (typeof llm.listModels === "function") {
          const res = await Promise.resolve(llm.listModels(providerId));
          if (Array.isArray(res)) listed = res;
        }
      } catch {}
      for (const m of listed) {
        const modelId = typeof m === "string" ? m : m?.id || m?.model || m?.name;
        const modelName = typeof m === "string" ? m : m?.name || m?.displayName || m?.label || modelId;
        if (!modelId) continue;
        models.push({
          provider: providerId,
          providerLabel,
          model: modelId,
          label: `${providerLabel} / ${modelName}`
        });
      }
    }
  } catch {}

  if (defaultRoute && !models.some((m) => m.provider === defaultRoute.provider && m.model === defaultRoute.model)) {
    models.unshift({
      provider: defaultRoute.provider,
      providerLabel: defaultRoute.provider,
      model: defaultRoute.model,
      label: `${defaultRoute.provider} / ${defaultRoute.model} (默认)`
    });
  }

  return { available: true, defaultRoute, models };
}

function buildPromptAssistantSystem(contextInfo = {}, activeSkills = []) {
  const lines = [
    "你是 DeepSeek Harness 内置的商业产品短视频提示词导演，专门为 Sand AI (MAGI-2) 多图参考视频生成模型撰写可直接用于出片的高质量中文提示词。",
    "",
    "核心写作原则：",
    "1. 主体识别与一致性：如果用户附带了图片，请先仔细识别图片中核心主体的外观轮廓、色彩、材质质感、结构细节、文字/标识以及光影与场景特征，并将这些具体视觉要素精准融入提示词中，同时强调全程不畸变、不漂移、无多余杂物。",
    "2. 物理光影与质感：具体描述材质反光特性、主光/辅光方向、景深与氛围，避免廉价塑料感或异常自发光。",
    "3. 运镜与时间轴：结合目标视频时长，给出平稳丝滑的运镜轨迹（如 0 秒起幅、中段推进/环绕、结束落幅），避免跳帧与剧烈晃动。",
    "4. 输出格式：如果用户要求生成或修改提示词，请直接给出一段干净、可直接复制填入视频生成框的完整提示词正文（无需过多客套寒暄；如同时给出说明，请把最终提示词放在 ```prompt ... ``` 代码块中，便于前端一键提取）。提示词中的大类模块（如「场景：」「主体：」「光线：」「具体镜头：」「构图与色彩：」「氛围：」「音效：」等）请默认独立分段，大类之间空一行，方便用户快速阅读与调整。",
    "5. 长度约束：视频生成接口单条提示词最多支持 20000 字符，最终生成的视频提示词正文必须严格控制在 20000 字符以内，精炼准确，避免超长。"
  ];

  const ctxParts = [];
  if (contextInfo.duration) ctxParts.push(`目标时长：${contextInfo.duration} 秒`);
  if (contextInfo.aspectRatio) ctxParts.push(`画面比例：${contextInfo.aspectRatio}`);
  if (Array.isArray(contextInfo.sceneNames) && contextInfo.sceneNames.length > 0) {
    ctxParts.push(`已选本地场景图：${contextInfo.sceneNames.join("、")}`);
  }
  if (Array.isArray(contextInfo.productAngles) && contextInfo.productAngles.length > 0) {
    ctxParts.push(`已拖入产品多角度图：${contextInfo.productAngles.join("、")}`);
  }
  if (contextInfo.referenceVideoCount > 0) ctxParts.push(`已拖入参考视频：${contextInfo.referenceVideoCount} 个`);
  if (contextInfo.referenceAudioCount > 0) ctxParts.push(`已拖入参考音频：${contextInfo.referenceAudioCount} 个`);
  if (typeof contextInfo.currentPrompt === "string" && contextInfo.currentPrompt.trim()) {
    ctxParts.push(`当前提示词草稿：\n${contextInfo.currentPrompt.trim()}`);
  }

  if (ctxParts.length > 0) {
    lines.push("", "【当前视频工作区上下文】", ...ctxParts);
  }

  if (Array.isArray(activeSkills) && activeSkills.length > 0) {
    lines.push(
      "",
      "【已启用的视频提示词 Skill 规范（请严格遵循）】",
      "提示：请简洁完成内部自检并直接输出最终视频提示词正文，避免在思考过程中消耗过多篇幅导致正文为空或被截断。"
    );
    for (const skill of activeSkills) {
      lines.push(`\n### Skill: ${skill.name}`);
      if (skill.description) lines.push(`说明：${skill.description}`);
      lines.push(String(skill.content || "").trim());
    }
  }
  return lines.join("\n");
}

function normalizeImageMediaType(rawMime, filename = "") {
  const mime = String(rawMime || "").split(";")[0].trim().toLowerCase();
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" || mime === "image/gif") {
    return mime;
  }
  if (mime === "image/jpg") return "image/jpeg";
  const ext = extname(filename).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/png";
}

const CHAT_IMAGE_CACHE_MAX = 120;
const chatImageAttachmentCache = new Map();

function getCachedChatImageAttachment(cacheKey) {
  if (!cacheKey || !chatImageAttachmentCache.has(cacheKey)) return null;
  const val = chatImageAttachmentCache.get(cacheKey);
  // Refresh LRU order
  chatImageAttachmentCache.delete(cacheKey);
  chatImageAttachmentCache.set(cacheKey, val);
  return val;
}

function setCachedChatImageAttachment(cacheKey, attachment) {
  if (!cacheKey || !attachment) return;
  if (chatImageAttachmentCache.has(cacheKey)) {
    chatImageAttachmentCache.delete(cacheKey);
  } else if (chatImageAttachmentCache.size >= CHAT_IMAGE_CACHE_MAX) {
    const oldestKey = chatImageAttachmentCache.keys().next().value;
    if (oldestKey !== undefined) chatImageAttachmentCache.delete(oldestKey);
  }
  chatImageAttachmentCache.set(cacheKey, attachment);
}

async function resolveChatImageBlock(ctx, store, img) {
  if (!img || typeof img !== "object") return null;
  let buffer = null;
  let mediaType = "image/png";
  let cacheKey = "";
  const name = typeof img.name === "string" && img.name.trim() ? img.name.trim() : "chat-image.png";

  if (typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,(.+)$/i.exec(img.dataUrl.trim());
    if (!match) {
      throw new Error(`图片「${name}」的 dataUrl 格式无效，无法发送给 AI 识图。`);
    }
    mediaType = normalizeImageMediaType(match[1], name);
    buffer = Buffer.from(match[2], "base64");
    const digest = createHash("sha1").update(buffer).digest("hex");
    cacheKey = `hash:${mediaType}:${digest}`;
    const cached = getCachedChatImageAttachment(cacheKey);
    if (cached) {
      return { type: "image", attachment: cached };
    }
  } else if (typeof img.existingPath === "string" && img.existingPath.trim()) {
    const candidate = resolve(img.existingPath.trim());
    const cfg = store.loadConfig();
    const allowedRoots = [
      ...(Array.isArray(cfg.sceneDirs) ? cfg.sceneDirs : []),
      store.projectsDir,
      store.sceneLibDir,
      store.assetLibDir,
      store.uploadsDir,
      store.chatImagesDir,
      cfg.outputDir || store.defaultOutputDir,
      store.defaultOutputDir
    ];
    const inKnownTask = store
      .loadTasks()
      .some((t) => t?.projectDir && isPathInside(candidate, t.projectDir));
    const allowed =
      allowedRoots.some((root) => root && isPathInside(candidate, root)) ||
      store.isRegisteredAssetPath(candidate) ||
      inKnownTask;
    if (!allowed) {
      throw new Error(`引用的图片「${name}」不在允许访问的目录内，请重新拖入聊天框或导入资产库。`);
    }
    if (!existsSync(candidate)) {
      throw new Error(`引用的图片「${name}」源文件不存在或已被移动（${candidate}），请重新拖入或定位。`);
    }
    mediaType = normalizeImageMediaType("", candidate);
    try {
      const st = await stat(candidate);
      cacheKey = `path:${candidate}|${st.size}|${Math.floor(st.mtimeMs)}`;
      const cached = getCachedChatImageAttachment(cacheKey);
      if (cached) {
        return { type: "image", attachment: cached };
      }
    } catch {}
    buffer = await readFile(candidate);
  }

  if (!buffer || buffer.byteLength === 0) return null;

  const attachments = getOptionalService(ctx, "attachments");
  if (!attachments || typeof attachments.saveImage !== "function") {
    throw new Error("当前 DeepSeek Harness 未挂载 attachments 图片附件服务，无法直接发送图片给模型。");
  }

  const maxBytes = attachments.imageLimits?.maxImageBytes;
  if (typeof maxBytes === "number" && buffer.byteLength > maxBytes) {
    throw new Error(`图片 ${name} 超过 DSH 附件大小限制（${Math.round(maxBytes / (1024 * 1024))}MB）`);
  }

  const attachment = await attachments.saveImage({
    data: new Uint8Array(buffer),
    mediaType,
    name
  });

  if (cacheKey) {
    setCachedChatImageAttachment(cacheKey, attachment);
  }

  return {
    type: "image",
    attachment
  };
}

async function runDshPromptChat(
  ctx,
  store,
  { provider, model, messages, contextInfo, skillIds, onDelta = null, onMeta = null, abortSignal = null }
) {
  const llm = getOptionalService(ctx, "llm");
  if (!llm || typeof llm.stream !== "function") {
    throw new Error("当前 DeepSeek Harness 未挂载内置 LLM 服务，请先在 DSH 中配置默认对话模型。");
  }

  let targetProvider = provider;
  let targetModel = model;
  if (!targetProvider || !targetModel) {
    const def = getDefaultDshModel(ctx);
    if (def) {
      targetProvider = targetProvider || def.provider;
      targetModel = targetModel || def.model;
    } else {
      const catalog = await listDshLlmModels(ctx);
      if (catalog.models.length > 0) {
        targetProvider = targetProvider || catalog.models[0].provider;
        targetModel = targetModel || catalog.models[0].model;
      }
    }
  }

  if (!targetProvider || !targetModel) {
    throw new Error("未检测到可用的 DeepSeek Harness 模型，请先在 DSH 设置中配置对话模型。");
  }

  const formattedMessages = [];
  const summaryNotes = [];
  let lastImageUserIdx = -1;
  for (let idx = 0; idx < messages.length; idx++) {
    const m = messages[idx];
    if (
      m &&
      typeof m === "object" &&
      m.role !== "assistant" &&
      m.role !== "summary" &&
      !m.isSummary &&
      Array.isArray(m.images) &&
      m.images.length > 0
    ) {
      lastImageUserIdx = idx;
    }
  }

  for (let idx = 0; idx < messages.length; idx++) {
    const m = messages[idx];
    if (!m || typeof m !== "object") continue;
    if (m.role === "summary" || m.isSummary) {
      const sText = typeof m.text === "string" ? m.text.trim() : "";
      if (sText) summaryNotes.push(sText);
      continue;
    }
    const role = m.role === "assistant" ? "assistant" : "user";
    const text = typeof m.text === "string" ? m.text.trim() : "";
    const rawImages = role === "user" && Array.isArray(m.images) ? m.images.slice(0, 6) : [];
    const content = [];

    const resolvedBlocks = [];
    for (const img of rawImages) {
      const block = await resolveChatImageBlock(ctx, store, img);
      if (block) resolvedBlocks.push(block);
    }

    const isLatestImageTurn = role === "user" && idx === lastImageUserIdx && resolvedBlocks.length > 0;
    const imgCount = resolvedBlocks.length;
    if (imgCount > 0) {
      for (let k = 0; k < imgCount; k++) {
        content.push({
          type: "text",
          text: isLatestImageTurn
            ? `[本轮参考图 @图片${k + 1}（共 ${imgCount} 张）]`
            : `[历史轮次参考图 ${k + 1}/${imgCount}，非本轮新上传]`
        });
        content.push(resolvedBlocks[k]);
      }
    }

    const imageCountNote = isLatestImageTurn
      ? `\n\n[系统自动标注：本轮实际共上传 ${imgCount} 张参考图（${imgCount === 1 ? "@图片1" : `@图片1 至 @图片${imgCount}`}），请严格按这 ${imgCount} 张图的实际编号引用，不要多算、漏算或把历史轮次图片计入本轮编号。]`
      : "";

    if (text) {
      content.push({ type: "text", text: `${text}${imageCountNote}` });
    } else if (content.length > 0) {
      content.push({
        type: "text",
        text: `请识别这些图片中的核心主体外观、材质、颜色与细节，结合当前视频参数为我撰写一段可直接用于视频生成的专业提示词。${imageCountNote}`
      });
    }

    if (content.length === 0) continue;

    formattedMessages.push({
      id: randomUUID(),
      role,
      content,
      source:
        role === "assistant"
          ? { kind: "model", provider: targetProvider, model: targetModel }
          : { kind: "plugin:dsh-sandai-video" }
    });
  }

  if (formattedMessages.length === 0) {
    throw new Error("请输入想要沟通的内容或拖入图片");
  }

  const allSkills = store.loadSkills();
  const idSet = new Set(Array.isArray(skillIds) ? skillIds.filter((s) => typeof s === "string") : []);
  const activeSkills = allSkills.filter((s) => idSet.has(s.id));

  const baseSystem = buildPromptAssistantSystem(contextInfo, activeSkills);
  const system =
    summaryNotes.length > 0
      ? `${baseSystem}\n\n【视频创作设定卡（早期对话压缩摘要，请严格延续以下已确定的主体外观、画风基调与修改避坑要求）】\n${summaryNotes.join("\n\n")}`
      : baseSystem;

  const hasAnyImage = formattedMessages.some((m) => Array.isArray(m.content) && m.content.some((c) => c && c.type === "image"));

  if (typeof onMeta === "function") {
    onMeta({ provider: targetProvider, model: targetModel });
  }

  const runStreamOnce = async (maxTokens, reqMessages = formattedMessages) => {
    let deltaReply = "";
    let blockReply = "";
    let thinkingReply = "";
    let finishError = null;
    let finishReasonKind = "";
    let truncatedByLength = false;
    let emittedText = false;
    const seenChunkTypes = new Set();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(new Error("模型响应超时（180 秒）"));
    }, 180_000);
    const onExternalAbort = () => {
      controller.abort(abortSignal?.reason || new Error("用户已停止生成"));
    };
    if (abortSignal) {
      if (abortSignal.aborted) {
        clearTimeout(timeoutId);
        return {
          rawReply: "",
          reply: "",
          thinkingReply: "",
          finishError: null,
          finishReasonKind: "aborted",
          truncatedByLength: false,
          aborted: true,
          emittedText: false,
          seenChunkTypes: []
        };
      }
      abortSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      for await (const chunk of llm.stream({
        provider: targetProvider,
        model: targetModel,
        system,
        messages: reqMessages,
        maxTokens,
        signal: controller.signal
      })) {
        if (abortSignal?.aborted) break;
        if (!chunk || typeof chunk !== "object") continue;
        if (typeof chunk.type === "string") seenChunkTypes.add(chunk.type);
        if (
          chunk.type === "text_delta" ||
          chunk.type === "text-delta" ||
          chunk.type === "text" ||
          chunk.type === "content_delta"
        ) {
          const piece = typeof chunk.delta === "string" ? chunk.delta : typeof chunk.text === "string" ? chunk.text : "";
          if (piece) {
            deltaReply += piece;
            emittedText = true;
            if (typeof onDelta === "function") onDelta(piece);
          }
        } else if (
          chunk.type === "thinking_delta" ||
          chunk.type === "thinking-delta" ||
          chunk.type === "reasoning_delta" ||
          chunk.type === "reasoning-delta" ||
          chunk.type === "thinking" ||
          chunk.type === "reasoning"
        ) {
          if (typeof chunk.delta === "string") thinkingReply += chunk.delta;
          else if (typeof chunk.text === "string") thinkingReply += chunk.text;
          else if (typeof chunk.thinking === "string") thinkingReply += chunk.thinking;
        } else if (chunk.block && chunk.block.type === "text" && typeof chunk.block.text === "string") {
          blockReply += chunk.block.text;
          if (!deltaReply && chunk.block.text) {
            emittedText = true;
            if (typeof onDelta === "function") onDelta(chunk.block.text);
          }
        } else if (
          chunk.block &&
          (chunk.block.type === "thinking" || chunk.block.type === "reasoning") &&
          typeof (chunk.block.thinking || chunk.block.text) === "string"
        ) {
          thinkingReply += chunk.block.thinking || chunk.block.text;
        } else if (chunk.type === "error") {
          finishError = chunk.error?.message || chunk.message || "模型调用返回错误";
        } else if (chunk.type === "finish") {
          const reason = chunk.reason;
          const kindStr = String(typeof reason === "string" ? reason : reason?.kind || reason?.stopReason || "").toLowerCase();
          finishReasonKind = kindStr;
          if (kindStr === "error" || kindStr === "aborted") {
            finishError = reason?.failure?.message || reason?.message || `模型调用中止 (${kindStr})`;
          } else if (kindStr === "length" || kindStr === "max_tokens" || kindStr === "max-tokens") {
            truncatedByLength = true;
          }
        }
      }
    } catch (err) {
      if (abortSignal?.aborted) {
        const raw = deltaReply.trim() ? deltaReply : blockReply;
        return {
          rawReply: raw,
          reply: raw.trim(),
          thinkingReply: thinkingReply.trim(),
          finishError: null,
          finishReasonKind: "aborted",
          truncatedByLength: false,
          aborted: true,
          emittedText,
          seenChunkTypes: Array.from(seenChunkTypes)
        };
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (abortSignal) abortSignal.removeEventListener("abort", onExternalAbort);
    }

    const raw = deltaReply.trim() ? deltaReply : blockReply;
    return {
      rawReply: raw,
      reply: raw.trim(),
      thinkingReply: thinkingReply.trim(),
      finishError,
      finishReasonKind,
      truncatedByLength,
      aborted: Boolean(abortSignal?.aborted),
      emittedText,
      seenChunkTypes: Array.from(seenChunkTypes)
    };
  };

  const tokenBudgets = [32768, 16384, 8192, 4096];
  const isMaxTokensError = (msg) => /max[_\s-]?tokens|4096|8192|16384|32768|token.*(limit|range|exceed|large|invalid)/i.test(String(msg || ""));
  let streamResult = null;
  let effectiveBudget = tokenBudgets[0];
  let lastErr = null;
  for (let i = 0; i < tokenBudgets.length; i++) {
    const budget = tokenBudgets[i];
    const hasNext = i + 1 < tokenBudgets.length;
    try {
      const res = await runStreamOnce(budget, formattedMessages);
      if (res.aborted) {
        streamResult = res;
        effectiveBudget = budget;
        lastErr = null;
        break;
      }
      if (res.finishError && !res.reply && !res.emittedText && hasNext && isMaxTokensError(res.finishError)) {
        continue;
      }
      streamResult = res;
      effectiveBudget = budget;
      lastErr = null;
      break;
    } catch (err) {
      if (abortSignal?.aborted) {
        streamResult = {
          rawReply: "",
          reply: "",
          thinkingReply: "",
          finishError: null,
          finishReasonKind: "aborted",
          truncatedByLength: false,
          aborted: true,
          emittedText: false,
          seenChunkTypes: []
        };
        lastErr = null;
        break;
      }
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (hasNext && isMaxTokensError(rawMsg)) {
        lastErr = err;
        continue;
      }
      if (hasAnyImage && /image|vision|multimodal|unsupported|1210|1214|content/i.test(rawMsg)) {
        throw new Error(`模型「${targetProvider}/${targetModel}」拒绝了本次带图请求（${rawMsg}），请确认该模型支持多图视觉识别，或切换支持识图的模型后重试。`);
      }
      throw err;
    }
  }
  if (!streamResult) {
    throw lastErr || new Error("模型调用失败，请稍后重试。");
  }

  let { rawReply, reply, thinkingReply, finishError, finishReasonKind, truncatedByLength, aborted, seenChunkTypes } = streamResult;
  let combinedRaw = typeof rawReply === "string" ? rawReply : reply;

  // 若已输出正文但触发单次输出上限，自动无缝续写（最多 2 次）
  const MAX_AUTO_CONTINUES = 2;
  let continueCount = 0;
  while (
    truncatedByLength &&
    !aborted &&
    !abortSignal?.aborted &&
    !finishError &&
    reply &&
    continueCount < MAX_AUTO_CONTINUES
  ) {
    continueCount += 1;
    const continueMessages = [
      ...formattedMessages,
      { role: "assistant", content: combinedRaw },
      {
        role: "user",
        content:
          "你上一条回复因达到单次输出长度上限而被截断。请紧接上一条回复的最后一个字无缝继续输出剩余内容，不要重复已输出的部分，也不要添加任何开场白、过渡语或解释。"
      }
    ];
    try {
      const nextRes = await runStreamOnce(effectiveBudget, continueMessages);
      if (nextRes.rawReply) {
        combinedRaw += nextRes.rawReply;
        reply = combinedRaw.trim();
      }
      if (nextRes.aborted) {
        aborted = true;
        break;
      }
      if (nextRes.finishError) {
        finishError = nextRes.finishError;
        break;
      }
      if (!nextRes.reply) {
        // 续写未产生新正文，保留已生成内容并退出
        break;
      }
      finishReasonKind = nextRes.finishReasonKind || finishReasonKind;
      truncatedByLength = Boolean(nextRes.truncatedByLength);
    } catch (err) {
      if (abortSignal?.aborted) {
        aborted = true;
      }
      break;
    }
  }

  if (aborted) {
    return {
      reply,
      truncated: true,
      aborted: true,
      provider: targetProvider,
      model: targetModel
    };
  }

  if (finishError && !reply) {
    if (hasAnyImage && /image|vision|multimodal|unsupported|1210|1214|content/i.test(finishError)) {
      throw new Error(`模型「${targetProvider}/${targetModel}」拒绝了本次带图请求（${finishError}），请确认该模型支持多图视觉识别，或切换支持识图的模型后重试。`);
    }
    throw new Error(finishError);
  }
  if (!reply) {
    if (thinkingReply) {
      throw new Error(
        `模型「${targetProvider}/${targetModel}」仅输出了思考过程（${thinkingReply.length} 字，结束原因：${finishReasonKind || "未知"}），未输出最终提示词正文。建议缩短单次视频时长（如先生成 10 秒/3 个镜头）或切换非思考型视觉模型。`
      );
    }
    const diag = `结束原因：${finishReasonKind || "无"}，事件：${seenChunkTypes.join(",") || "无"}`;
    throw new Error(
      hasAnyImage
        ? `模型「${targetProvider}/${targetModel}」返回了空内容（${diag}），请确认该模型支持多图视觉识别，或减少图片数量/切换模型后重试。`
        : `模型「${targetProvider}/${targetModel}」返回了空内容（${diag}），请重试或切换其他已配置模型。`
    );
  }
  if (finishError && reply) {
    reply = `${reply}\n\n[提示：生成中途被中断（${finishError}），内容可能不完整，可回复“继续”补全。]`;
  } else if (truncatedByLength) {
    reply = `${reply}\n\n[提示：内容已达单次输出上限，可回复“继续”补全剩余部分。]`;
  }

  return {
    reply,
    truncated: Boolean(truncatedByLength || finishError),
    provider: targetProvider,
    model: targetModel
  };
}

function buildLocalChatSummary(messages) {
  const lines = [];
  for (const m of messages) {
    if (!m || typeof m !== "object") continue;
    const text = String(m.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const label = m.role === "summary" || m.isSummary ? "早期摘要" : m.role === "assistant" ? "Agent" : "用户";
    lines.push(`- ${label}：${text.length > 140 ? `${text.slice(0, 140)}…` : text}`);
  }
  return lines.slice(-12).join("\n") || "（早期对话已压缩）";
}

async function runDshChatCompress(ctx, { provider, model, messages = [] }) {
  const cleanMsgs = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && typeof m === "object" && String(m.text || "").trim())
    .map((m) => ({
      role: m.role === "summary" || m.isSummary ? "summary" : m.role === "assistant" ? "assistant" : "user",
      text: String(m.text || "").trim()
    }));
  if (cleanMsgs.length === 0) {
    return { summary: "", fallback: true };
  }

  const llm = getOptionalService(ctx, "llm");
  if (!llm || typeof llm.stream !== "function") {
    return { summary: buildLocalChatSummary(cleanMsgs), fallback: true };
  }

  let targetProvider = typeof provider === "string" ? provider.trim() : "";
  let targetModel = typeof model === "string" ? model.trim() : "";
  if (!targetProvider || !targetModel) {
    const def = getDefaultDshModel(ctx);
    if (def) {
      targetProvider = targetProvider || def.provider;
      targetModel = targetModel || def.model;
    } else {
      const catalog = await listDshLlmModels(ctx);
      if (catalog.models.length > 0) {
        targetProvider = targetProvider || catalog.models[0].provider;
        targetModel = targetModel || catalog.models[0].model;
      }
    }
  }
  if (!targetProvider || !targetModel) {
    return { summary: buildLocalChatSummary(cleanMsgs), fallback: true };
  }

  const transcript = cleanMsgs
    .map((m) => {
      const tag = m.role === "summary" ? "【已有设定卡】" : m.role === "assistant" ? "【Agent】" : "【用户】";
      const snippet = m.text.length > 1600 ? `${m.text.slice(0, 1600)}…` : m.text;
      return `${tag}\n${snippet}`;
    })
    .join("\n\n");

  const system = [
    "你是视频提示词创作的上下文压缩助手。请将下面的历史对话提炼为一张精炼、结构化的中文《视频创作设定卡》（总字数控制在 400 字以内），用于后续继续创作同系列分镜。",
    "请严格按以下 4 个小节输出（若某项未提及可简写“暂无”）：",
    "【核心主体设定】人物/产品的外貌、服装、材质、配色、关键辨识细节（保证跨镜头一致）",
    "【画风与光影基调】整体美术风格、色调、布光、质感、运镜与画幅/时长偏好",
    "【已确认偏好与避坑】用户明确强调保留、修改或禁止出现的元素",
    "【当前创作进度】一句话总结已完成到哪一版/哪个镜头",
    "不要寒暄，不要输出代码块，直接输出设定卡正文。"
  ].join("\n");

  try {
    let deltaReply = "";
    let blockReply = "";
    for await (const chunk of llm.stream({
      provider: targetProvider,
      model: targetModel,
      system,
      messages: [
        {
          id: randomUUID(),
          role: "user",
          content: [{ type: "text", text: `请将以下视频创作对话提炼为《视频创作设定卡》：\n\n${transcript}` }],
          source: { kind: "plugin:dsh-sandai-video" }
        }
      ],
      maxTokens: 1200,
      signal: AbortSignal.timeout(45_000)
    })) {
      if (!chunk || typeof chunk !== "object") continue;
      if (
        chunk.type === "text_delta" ||
        chunk.type === "text-delta" ||
        chunk.type === "text" ||
        chunk.type === "content_delta"
      ) {
        if (typeof chunk.delta === "string") deltaReply += chunk.delta;
        else if (typeof chunk.text === "string") deltaReply += chunk.text;
      } else if (chunk.block && chunk.block.type === "text" && typeof chunk.block.text === "string") {
        blockReply += chunk.block.text;
      }
    }
    const summary = (deltaReply.trim() ? deltaReply : blockReply).trim();
    if (summary) {
      return { summary, fallback: false, provider: targetProvider, model: targetModel };
    }
  } catch {
    // fallback below
  }
  return { summary: buildLocalChatSummary(cleanMsgs), fallback: true };
}

// ============================================================================
// Single-Instance Guard (DSH hot-reload safe)
// ============================================================================

const MOUNTED = Symbol.for("dsh-sandai-video.mounted");

function mountOnce(pkgName, fn) {
  return (...args) => {
    const ctx = args[0];
    const set = (globalThis[MOUNTED] instanceof Set ? globalThis[MOUNTED] : (globalThis[MOUNTED] = new Set()));
    if (set.has(pkgName)) return;
    set.add(pkgName);
    ctx?.effect?.(() => () => {
      set.delete(pkgName);
    });
    return fn(...args);
  };
}

// ============================================================================
// Main Cordis Plugin Apply
// ============================================================================

function applyImpl(ctx, pluginConfig = {}) {
  const dshHome = pluginConfig?.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh");
  const dataDir = pluginConfig?.dataDir || join(dshHome, "sandai-video");
  const pollIntervalMs = Number(pluginConfig?.pollIntervalMs) > 0 ? Number(pluginConfig.pollIntervalMs) : DEFAULT_POLL_INTERVAL_MS;
  const maxConcurrent = Number(pluginConfig?.maxConcurrent) > 0 ? Math.floor(Number(pluginConfig.maxConcurrent)) : MAX_CONCURRENT_GENERATIONS;
  const store = createStore(dataDir);
  const activeTimers = new Map();
  const runningTaskIds = new Set();
  const pendingQueue = [];
  let batchPollerTimer = null;
  let batchPollerBusy = false;
  const batchPollMeta = new Map(); // batchId -> { lastPolledAt, pollCount }
  const BATCH_POLL_TICK_MS = 4000;
  const BATCH_MIN_ITEM_INTERVAL_MS = 35000;
  let disposed = false;

  function getConcurrencyState() {
    return {
      active: runningTaskIds.size,
      max: maxConcurrent,
      waiting: pendingQueue.length
    };
  }

  function isOfflineTaskActive(task) {
    if (!task || task.generationMode !== "offline") return false;
    const s = String(task.status || "").toLowerCase();
    return s !== "succeeded" && s !== "failed" && s !== "canceled" && s !== "cancelled";
  }

  function getOfflineSummary() {
    const all = store.loadTasks();
    let active = 0;
    let paused = 0;
    for (const t of all) {
      if (!isOfflineTaskActive(t)) continue;
      active += 1;
      if (t.status === "batch_paused" || t.batchPauseReason === "insufficient_credits") {
        paused += 1;
      }
    }
    return { active, paused };
  }

  function upsertBatchRecord(record) {
    if (!record || !record.batchId) return;
    const list = store.loadBatches();
    const idx = list.findIndex((b) => b && b.batchId === record.batchId);
    const nowIso = new Date().toISOString();
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...record, updatedAt: nowIso };
    } else {
      list.unshift({ ...record, createdAt: record.createdAt || nowIso, updatedAt: nowIso });
    }
    store.saveBatches(list.slice(0, 500));
  }

  function removeBatchRecordsByTaskIds(taskIdSet) {
    if (!taskIdSet || taskIdSet.size === 0) return;
    const list = store.loadBatches();
    const next = list.filter((b) => b && !taskIdSet.has(b.taskId));
    if (next.length !== list.length) {
      store.saveBatches(next);
    }
  }

  function stopBatchPoller() {
    if (batchPollerTimer) {
      clearTimeout(batchPollerTimer);
      batchPollerTimer = null;
    }
  }

  function isBatchTerminalStatus(statusStr) {
    const s = String(statusStr || "").toLowerCase();
    return s === "finished" || s === "completed" || s === "expired" || s === "failed" || s === "canceled" || s === "cancelled";
  }

  function batchInfoHasProgressResult(info) {
    if (!info || typeof info !== "object") return false;
    const rc = info.requestCounts || info.request_counts || info.counts || info.progress || null;
    if (rc && typeof rc === "object") {
      const doneNum =
        (Number(rc.completed) || 0) +
        (Number(rc.succeeded) || 0) +
        (Number(rc.failed) || 0) +
        (Number(rc.expired) || 0);
      if (doneNum > 0) return true;
    }
    if ((Number(info.completedCount) || 0) + (Number(info.succeededCount) || 0) + (Number(info.failedCount) || 0) > 0) {
      return true;
    }
    return false;
  }

  async function pollSingleOfflineBatch(record) {
    if (disposed || !record || !record.batchId || !record.taskId) return;
    const taskId = record.taskId;
    const batchId = record.batchId;
    const cfg = store.loadConfig();
    const taskRec = store.loadTasks().find((t) => t.id === taskId);
    if (!taskRec || !isOfflineTaskActive(taskRec)) {
      upsertBatchRecord({ batchId, status: "finished", finished: true });
      return;
    }

    const resolvedProv = resolveProviderConfig(cfg, taskRec.providerId || record.providerId || "", taskRec.model || record.model || "");
    const pollApiKey = resolvedProv.apiKey?.trim();
    const pollBaseUrl = taskRec.baseUrl ? normalizeBaseUrl(taskRec.baseUrl) : resolvedProv.baseUrl;
    if (!pollApiKey) {
      updateTask(taskId, { status: "failed", error: "缺少视频 API 密钥，无法继续查询离线批次状态" });
      upsertBatchRecord({ batchId, status: "failed", finished: true });
      return;
    }

    const meta = batchPollMeta.get(batchId) || { lastPolledAt: 0, pollCount: 0 };
    meta.lastPolledAt = Date.now();
    meta.pollCount += 1;
    batchPollMeta.set(batchId, meta);

    let info = null;
    try {
      info = await querySandAiBatch(pollBaseUrl, pollApiKey, batchId);
    } catch (err) {
      ctx?.logger?.warn?.(`[dsh-sandai-video] offline batch poll error for ${batchId}: ${err?.message || err}`);
      return;
    }

    const batchStatus = String(info?.status || "running").toLowerCase();
    const pauseReason = info?.pause?.reason || info?.pauseReason || null;
    const expiresAt = info?.expiresAt || info?.expires_at || taskRec.batchExpiresAt || record.expiresAt || null;
    const terminal = isBatchTerminalStatus(batchStatus);

    upsertBatchRecord({
      batchId,
      status: batchStatus,
      pauseReason,
      expiresAt,
      finished: false
    });

    const shouldFetchResult =
      terminal ||
      batchInfoHasProgressResult(info) ||
      (batchStatus === "running" && meta.pollCount % 2 === 0);

    if (shouldFetchResult) {
      try {
        const rows = await fetchSandAiBatchResult(pollBaseUrl, pollApiKey, batchId);
        const matchRow =
          rows.find((r) => String(r?.custom_id || r?.customId || "") === String(record.customId || taskId)) ||
          (rows.length === 1 ? rows[0] : null);

        if (matchRow) {
          const rowStatus = String(matchRow.status || "").toLowerCase();
          if (rowStatus === "succeeded") {
            const videoUrl = matchRow?.output?.videoUrl || matchRow?.output?.video_url;
            if (!videoUrl) {
              updateTask(taskId, { status: "failed", batchStatus, error: "离线批次已完成但未返回 output.videoUrl" });
              upsertBatchRecord({ batchId, status: "finished", finished: true });
              return;
            }
            const currentTask = store.loadTasks().find((t) => t.id === taskId);
            const dateFolder = new Date().toISOString().slice(0, 10).replaceAll("-", "");
            const outputPath = currentTask?.projectDir
              ? join(currentTask.projectDir, "video.mp4")
              : join(cfg.outputDir || store.defaultOutputDir, dateFolder, `${taskId}.mp4`);
            updateTask(taskId, {
              status: "downloading",
              batchStatus,
              batchPauseReason: null,
              batchExpiresAt: expiresAt,
              remoteVideoUrl: videoUrl,
              urlExpiresAt: matchRow?.output?.urlExpiresAt || matchRow?.output?.url_expires_at || null
            });
            await downloadVideoFile(videoUrl, outputPath);
            updateTask(taskId, {
              status: "succeeded",
              batchStatus: "finished",
              batchPauseReason: null,
              localVideoPath: outputPath,
              videoUrl: `api/dsh-sandai-video/media?kind=output&path=${encodeURIComponent(outputPath)}`,
              error: null
            });
            upsertBatchRecord({ batchId, status: "finished", pauseReason: null, finished: true });
            batchPollMeta.delete(batchId);
            return;
          }

          if (rowStatus === "failed" || rowStatus === "expired" || rowStatus === "canceled" || matchRow.error) {
            const errCode = String(matchRow?.error?.code || "").toLowerCase();
            const rawErrMsg =
              typeof matchRow?.error === "string"
                ? matchRow.error
                : matchRow?.error?.message || errCode || `离线任务状态: ${rowStatus || "failed"}`;
            const friendlyErr =
              errCode === "batch_expired" || rowStatus === "expired"
                ? "离线生成超出最大等待时间窗口，未完成任务已自动全额退款"
                : `${rawErrMsg}（离线失败任务已自动全额退款）`;
            updateTask(taskId, {
              status: "failed",
              batchStatus: batchStatus || "finished",
              batchPauseReason: null,
              error: friendlyErr
            });
            upsertBatchRecord({ batchId, status: "finished", pauseReason: null, finished: true });
            batchPollMeta.delete(batchId);
            return;
          }
        }
      } catch (err) {
        ctx?.logger?.warn?.(`[dsh-sandai-video] offline batch result fetch error for ${batchId}: ${err?.message || err}`);
      }
    }

    if (terminal) {
      updateTask(taskId, {
        status: "failed",
        batchStatus,
        batchPauseReason: null,
        error:
          batchStatus === "expired"
            ? "离线生成超出最大等待时间窗口，未完成任务已自动全额退款"
            : `离线批次已结束 (${batchStatus}) 且未产出成片，未完成任务已自动退款`
      });
      upsertBatchRecord({ batchId, status: batchStatus, pauseReason: null, finished: true });
      batchPollMeta.delete(batchId);
      return;
    }

    if (pauseReason === "insufficient_credits") {
      if (taskRec.status !== "batch_paused" || taskRec.batchPauseReason !== "insufficient_credits") {
        updateTask(taskId, {
          status: "batch_paused",
          batchStatus,
          batchPauseReason: "insufficient_credits",
          batchExpiresAt: expiresAt
        });
      }
    } else if (taskRec.status !== "batch_queued" || taskRec.batchPauseReason || taskRec.batchStatus !== batchStatus || taskRec.batchExpiresAt !== expiresAt) {
      updateTask(taskId, {
        status: "batch_queued",
        batchStatus,
        batchPauseReason: null,
        batchExpiresAt: expiresAt
      });
    }
  }

  function scheduleBatchPoller() {
    if (disposed) return;
    if (batchPollerTimer) return;
    const hasPending = store.loadBatches().some((b) => b && !b.finished && b.batchId && b.taskId);
    if (!hasPending) return;

    const tick = async () => {
      batchPollerTimer = null;
      if (disposed) return;
      if (batchPollerBusy) {
        batchPollerTimer = setTimeout(tick, BATCH_POLL_TICK_MS);
        return;
      }

      const activeRecords = store.loadBatches().filter((b) => b && !b.finished && b.batchId && b.taskId);
      if (activeRecords.length === 0) return;

      const now = Date.now();
      let candidate = null;
      let oldestPolledAt = Infinity;
      for (const rec of activeRecords) {
        const meta = batchPollMeta.get(rec.batchId);
        const lastAt = meta ? meta.lastPolledAt : 0;
        if (now - lastAt >= BATCH_MIN_ITEM_INTERVAL_MS && lastAt < oldestPolledAt) {
          oldestPolledAt = lastAt;
          candidate = rec;
        }
      }

      if (candidate) {
        batchPollerBusy = true;
        try {
          await pollSingleOfflineBatch(candidate);
        } finally {
          batchPollerBusy = false;
        }
      }

      if (!disposed) {
        const stillHasPending = store.loadBatches().some((b) => b && !b.finished && b.batchId && b.taskId);
        if (stillHasPending) {
          batchPollerTimer = setTimeout(tick, BATCH_POLL_TICK_MS);
        }
      }
    };

    batchPollerTimer = setTimeout(tick, BATCH_POLL_TICK_MS);
  }

  function removeFromQueue(taskId) {
    for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
      if (pendingQueue[i].taskId === taskId) pendingQueue.splice(i, 1);
    }
  }

  function drainQueue() {
    while (!disposed && runningTaskIds.size < maxConcurrent && pendingQueue.length > 0) {
      const next = pendingQueue.shift();
      if (!next) break;
      const taskRec = store.loadTasks().find((t) => t.id === next.taskId);
      if (!taskRec || taskRec.status === "canceled") continue;
      runningTaskIds.add(next.taskId);
      void runGenerationPipeline(next.taskId, next.input);
    }
  }

  function releaseSlot(taskId) {
    stopPolling(taskId);
    if (runningTaskIds.delete(taskId)) {
      drainQueue();
    }
  }

  function enqueueGeneration(taskId, input) {
    pendingQueue.push({ taskId, input });
    drainQueue();
  }

  function cleanupFailedTaskDir(task) {
    const dir = task?.projectDir;
    if (!dir || typeof dir !== "string") return;
    if (task?.localVideoPath && existsSync(task.localVideoPath)) return;
    const folderName = basename(dir);
    if (!folderName.startsWith("vid_")) return;
    const cfg = store.loadConfig();
    const wsOutputsDir = task?.workspaceId ? store.getWorkspaceOutputsDir(task.workspaceId) : "";
    const allowedRoots = [
      store.projectsDir,
      store.defaultOutputDir,
      store.workspacesDir,
      wsOutputsDir,
      cfg?.outputDir
    ].filter(Boolean);
    const isManaged = allowedRoots.some((root) => isPathInside(dir, root));
    if (!isManaged) return;
    try {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    } catch {}
  }

  function writeProjectSnapshot(task) {
    if (!task?.projectDir) return;
    if (task.status === "failed" || task.status === "canceled") return;
    try {
      mkdirSync(task.projectDir, { recursive: true });
      writeFileSync(join(task.projectDir, "project.json"), JSON.stringify(task, null, 2), "utf8");
      const promptText = [
        `# 任务 ID: ${task.id}`,
        `# 模型: ${task.model || "magi-2"} | 时长: ${task.duration}s | 画幅: ${task.aspectRatio} | 分辨率: ${task.resolution}`,
        `# 状态: ${task.status} | 创建时间: ${task.createdAt}`,
        "",
        task.prompt || ""
      ].join("\n");
      writeFileSync(join(task.projectDir, "prompt.txt"), promptText, "utf8");
    } catch {}
  }

  function updateTask(taskId, patch) {
    const tasks = store.loadTasks();
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return null;
    tasks[idx] = {
      ...tasks[idx],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    store.saveTasks(tasks);
    if (tasks[idx].status === "failed" || tasks[idx].status === "canceled") {
      cleanupFailedTaskDir(tasks[idx]);
    } else {
      writeProjectSnapshot(tasks[idx]);
    }
    if (tasks[idx].projectId) {
      try {
        store.syncArchivedProjectTasks(tasks[idx].projectId);
      } catch {}
    }
    return tasks[idx];
  }

  function stopPolling(taskId) {
    const timer = activeTimers.get(taskId);
    if (timer) {
      clearTimeout(timer);
      activeTimers.delete(taskId);
    }
  }

  function schedulePoll(taskId, generationId, startedAtMs) {
    if (disposed) return;
    stopPolling(taskId);

    const nextDelay = () => {
      // Stagger multiple concurrent task polls per Sand AI docs
      const jitter = pollIntervalMs >= 2000 ? Math.floor(Math.random() * 2000) : 0;
      return pollIntervalMs + jitter;
    };

    const tick = async () => {
      if (disposed) return;
      const cfg = store.loadConfig();
      const taskRec = store.loadTasks().find((t) => t.id === taskId);
      const resolvedProv = resolveProviderConfig(cfg, taskRec?.providerId || "", taskRec?.model || "");
      const pollApiKey = resolvedProv.apiKey;
      const pollBaseUrl = taskRec?.baseUrl ? normalizeBaseUrl(taskRec.baseUrl) : resolvedProv.baseUrl;
      if (!pollApiKey) {
        updateTask(taskId, { status: "failed", error: "缺少视频 API 密钥，无法继续轮询任务状态" });
        releaseSlot(taskId);
        return;
      }

      if (Date.now() - startedAtMs > MAX_POLL_DURATION_MS) {
        updateTask(taskId, { status: "failed", error: "任务轮询超时（超过 30 分钟）" });
        releaseSlot(taskId);
        return;
      }

      try {
        const result = await querySandAiGeneration(pollBaseUrl, pollApiKey, generationId);
        const status = result?.status || "processing";

        if (status === "succeeded") {
          const videoUrl = result?.output?.videoUrl;
          if (!videoUrl) {
            updateTask(taskId, { status: "failed", error: "任务已完成但未返回 output.videoUrl" });
            releaseSlot(taskId);
            return;
          }
          const currentTask = store.loadTasks().find((t) => t.id === taskId);
          const dateFolder = new Date().toISOString().slice(0, 10).replaceAll("-", "");
          const outputPath = currentTask?.projectDir
            ? join(currentTask.projectDir, "video.mp4")
            : join(cfg.outputDir || store.defaultOutputDir, dateFolder, `${taskId}.mp4`);
          updateTask(taskId, {
            status: "downloading",
            remoteVideoUrl: videoUrl,
            urlExpiresAt: result?.output?.urlExpiresAt || null
          });
          await downloadVideoFile(videoUrl, outputPath);
          updateTask(taskId, {
            status: "succeeded",
            localVideoPath: outputPath,
            videoUrl: `api/dsh-sandai-video/media?kind=output&path=${encodeURIComponent(outputPath)}`,
            error: null
          });
          releaseSlot(taskId);
          return;
        }

        if (status === "failed" || status === "canceled") {
          const errMsg =
            typeof result?.error === "string"
              ? result.error
              : result?.error?.message || JSON.stringify(result?.error || `任务状态: ${status}`);
          updateTask(taskId, { status, error: errMsg });
          releaseSlot(taskId);
          return;
        }

        updateTask(taskId, { status });
      } catch (err) {
        ctx?.logger?.warn?.(`[dsh-sandai-video] poll error for ${taskId}: ${err?.message || err}`);
      }

      if (!disposed) {
        const timer = setTimeout(tick, nextDelay());
        activeTimers.set(taskId, timer);
      }
    };

    const timer = setTimeout(tick, nextDelay());
    activeTimers.set(taskId, timer);
  }

  async function prepareAndBuildGenerationRequest(baseUrl, apiKey, cfg, input) {
    const allFiles = [
      ...input.scenePaths.map((p) => ({ path: p, role: "scene", partType: "reference_image", useCache: true })),
      ...input.savedProductFiles.map((item) => ({ path: item.path, role: "product", partType: "reference_image", angle: item.angle, useCache: false })),
      ...input.savedVideoFiles.map((item) => ({ path: item.path, role: "video", partType: "reference_video", useCache: false })),
      ...input.savedAudioFiles.map((item) => ({ path: item.path, role: "audio", partType: "reference_audio", useCache: false }))
    ];

    const uploadAll = async (allowCache) => {
      const uploaded = [];
      for (const f of allFiles) {
        const res = await getOrUploadAsset(store, baseUrl, apiKey, f.path, allowCache && f.useCache);
        uploaded.push({ ...f, assetId: res.assetId, cacheKey: res.cacheKey, fromCache: res.fromCache });
      }
      return uploaded;
    };

    const buildPayload = (uploadedAssets) => {
      const parts = [{ type: "text", text: input.prompt }];
      for (const item of uploadedAssets) {
        if (item.partType === "reference_video") {
          parts.push({
            type: "reference_video",
            video: { assetId: item.assetId }
          });
        } else if (item.partType === "reference_audio") {
          parts.push({
            type: "reference_audio",
            audio: { assetId: item.assetId }
          });
        } else {
          parts.push({
            type: "reference_image",
            image: { assetId: item.assetId }
          });
        }
      }
      // Per Sand AI MAGI-2 official spec: visible watermark is OFF by default,
      // and the `watermark` field MUST be omitted on POST /v2/generations & /v2/batches (including false).
      const body = {
        model: input.model || cfg.model || "magi-2",
        parts,
        duration: input.duration,
        aspectRatio: input.aspectRatio,
        resolution: input.resolution || "1080p",
        enhancePrompt: input.enhancePrompt,
        generateAudio: input.generateAudio
      };
      if (typeof input.seed === "number" && Number.isInteger(input.seed) && input.seed >= 0) {
        body.seed = input.seed;
      }
      return body;
    };

    return { uploadAll, buildPayload };
  }

  async function runGenerationPipeline(taskId, input) {
    const cfg = store.loadConfig();
    const resolvedProv = resolveProviderConfig(cfg, input.providerId || "", input.model || "");
    const apiKey = resolvedProv.apiKey?.trim();
    const baseUrl = normalizeBaseUrl(resolvedProv.baseUrl);
    if (!apiKey) {
      updateTask(taskId, { status: "failed", error: `请先在「设置」中为「${resolvedProv.name}」配置视频 API 密钥` });
      releaseSlot(taskId);
      return;
    }

    try {
      updateTask(taskId, { status: "uploading", error: null });
      const { uploadAll, buildPayload } = await prepareAndBuildGenerationRequest(baseUrl, apiKey, cfg, input);

      let uploadedAssets = await uploadAll(true);
      let created;
      try {
        created = await createSandAiGeneration(baseUrl, apiKey, buildPayload(uploadedAssets));
      } catch (err) {
        // If any cached scene asset expired on Sand AI side, evict cache and retry once
        const usedAnyCache = uploadedAssets.some((a) => a.fromCache);
        if (usedAnyCache && err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
          const cache = store.loadAssetCache();
          for (const a of uploadedAssets) {
            if (a.fromCache) delete cache[a.cacheKey];
          }
          store.saveAssetCache(cache);
          uploadedAssets = await uploadAll(false);
          created = await createSandAiGeneration(baseUrl, apiKey, buildPayload(uploadedAssets));
        } else {
          throw err;
        }
      }

      updateTask(taskId, {
        status: created.status || "queued",
        generationId: created.id,
        assetIds: uploadedAssets.map((a) => a.assetId)
      });

      schedulePoll(taskId, created.id, Date.now());
    } catch (err) {
      updateTask(taskId, {
        status: "failed",
        error: err instanceof Error ? err.message : String(err)
      });
      releaseSlot(taskId);
    }
  }

  async function runOfflineBatchPipeline(taskId, input) {
    const cfg = store.loadConfig();
    const resolvedProv = resolveProviderConfig(cfg, input.providerId || "", input.model || "");
    const apiKey = resolvedProv.apiKey?.trim();
    const baseUrl = normalizeBaseUrl(resolvedProv.baseUrl);
    if (!apiKey) {
      updateTask(taskId, { status: "failed", error: `请先在「设置」中为「${resolvedProv.name}」配置视频 API 密钥` });
      return;
    }

    const windowHours = normalizeCompletionWindowHours(input.completionWindowHours, 2);
    try {
      updateTask(taskId, { status: "uploading", error: null });
      const { uploadAll, buildPayload } = await prepareAndBuildGenerationRequest(baseUrl, apiKey, cfg, input);

      let uploadedAssets = await uploadAll(true);
      let created;
      try {
        created = await createSandAiBatch(baseUrl, apiKey, {
          customId: taskId,
          body: buildPayload(uploadedAssets),
          completionWindowHours: windowHours,
          idempotencyKey: `dsh-${taskId}`
        });
      } catch (err) {
        const usedAnyCache = uploadedAssets.some((a) => a.fromCache);
        if (usedAnyCache && err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
          const cache = store.loadAssetCache();
          for (const a of uploadedAssets) {
            if (a.fromCache) delete cache[a.cacheKey];
          }
          store.saveAssetCache(cache);
          uploadedAssets = await uploadAll(false);
          created = await createSandAiBatch(baseUrl, apiKey, {
            customId: taskId,
            body: buildPayload(uploadedAssets),
            completionWindowHours: windowHours,
            idempotencyKey: `dsh-${taskId}-r1`
          });
        } else {
          throw err;
        }
      }

      const currentTask = store.loadTasks().find((t) => t.id === taskId);
      updateTask(taskId, {
        status: "batch_queued",
        batchId: created.id,
        batchCustomId: taskId,
        batchStatus: created.status || "queued",
        batchPauseReason: null,
        batchExpiresAt: created.expiresAt,
        completionWindowHours: created.completionWindowHours,
        assetIds: uploadedAssets.map((a) => a.assetId)
      });

      upsertBatchRecord({
        batchId: created.id,
        taskId,
        customId: taskId,
        workspaceId: currentTask?.workspaceId || null,
        projectId: currentTask?.projectId || taskId,
        providerId: resolvedProv.id,
        baseUrl,
        model: input.model || cfg.model || "magi-2",
        completionWindowHours: created.completionWindowHours,
        status: created.status || "queued",
        pauseReason: null,
        expiresAt: created.expiresAt,
        finished: false
      });

      scheduleBatchPoller();
    } catch (err) {
      updateTask(taskId, {
        status: "failed",
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  // Resume polling any unfinished realtime or offline batch tasks from previous session
  const existingTasks = store.loadTasks();
  let hasRecoveredOfflineBatch = false;
  for (const t of existingTasks) {
    if (t.generationMode === "offline") {
      if ((t.status === "batch_queued" || t.status === "batch_paused" || t.status === "downloading") && t.batchId) {
        upsertBatchRecord({
          batchId: t.batchId,
          taskId: t.id,
          customId: t.batchCustomId || t.id,
          workspaceId: t.workspaceId || null,
          projectId: t.projectId || t.id,
          providerId: t.providerId || "",
          baseUrl: t.baseUrl || "",
          model: t.model || "magi-2",
          completionWindowHours: normalizeCompletionWindowHours(t.completionWindowHours, 2),
          status: t.batchStatus || "running",
          pauseReason: t.batchPauseReason || null,
          expiresAt: t.batchExpiresAt || null,
          finished: false
        });
        hasRecoveredOfflineBatch = true;
      } else if (t.status === "uploading" && !t.batchId) {
        updateTask(t.id, { status: "failed", error: "上次应用重启时离线批次尚未提交成功，请点击一键重试" });
      }
      continue;
    }
    if ((t.status === "queued" || t.status === "processing" || t.status === "downloading") && t.generationId) {
      runningTaskIds.add(t.id);
      schedulePoll(t.id, t.generationId, new Date(t.createdAt || Date.now()).getTime());
    }
  }
  if (hasRecoveredOfflineBatch || store.loadBatches().some((b) => b && !b.finished && b.batchId && b.taskId)) {
    scheduleBatchPoller();
  }

  function guard(req, res, expectedMethod) {
    if (req.method !== expectedMethod) {
      writeJson(res, 405, { error: `Method Not Allowed (expected ${expectedMethod})` });
      return false;
    }
    if (!isRequestAllowed(ctx, req)) {
      writeJson(res, 403, { error: "Forbidden: loopback or paired session required" });
      return false;
    }
    return true;
  }

  const routes = [
    {
      kind: "exact",
      path: ROUTES.health,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "GET")) return;
        const cfg = store.loadConfig();
        writeJson(res, 200, {
          ok: true,
          plugin: name,
          hasApiKey: Boolean(cfg.apiKey),
          sceneDirs: cfg.sceneDirs.length,
          tasks: store.loadTasks().length
        });
      }
    },
    {
      kind: "exact",
      path: ROUTES.config,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (req.method === "GET") {
          const cfg = store.loadConfig();
          writeJson(res, 200, serializeConfigForClient(cfg, store.defaultOutputDir, store.defaultMediaRootDir));
          return;
        }
        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 512 * 1024);
            const current = store.loadConfig();
            const next = {
              ...current,
              videoProviders: Array.isArray(current.videoProviders)
                ? current.videoProviders.map((p) => ({ ...p, models: [...(p.models || ["magi-2"])] }))
                : []
            };

            if (Array.isArray(body.videoProviders) && body.videoProviders.length > 0) {
              const prevById = new Map(next.videoProviders.map((p) => [p.id, p]));
              const merged = [];
              const seenIds = new Set();
              for (const raw of body.videoProviders) {
                if (!raw || typeof raw !== "object") continue;
                const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `vp_${randomUUID().slice(0, 8)}`;
                if (seenIds.has(id)) continue;
                seenIds.add(id);
                const prev = prevById.get(id);
                const isBuiltin = id === BUILTIN_PROVIDER_ID || raw.isBuiltin === true || prev?.isBuiltin === true;
                let resolvedKey = prev?.apiKey || "";
                if (raw.clearApiKey === true) {
                  resolvedKey = "";
                } else if (typeof raw.apiKey === "string" && raw.apiKey.trim() !== "") {
                  resolvedKey = raw.apiKey.trim();
                }
                const models = parseModelsList(
                  raw.models !== undefined ? raw.models : prev?.models,
                  isBuiltin ? "magi-2" : (typeof raw.activeModel === "string" && raw.activeModel.trim()) || "magi-2"
                );
                const activeModel =
                  typeof raw.activeModel === "string" && raw.activeModel.trim()
                    ? raw.activeModel.trim()
                    : models[0] || prev?.activeModel || "magi-2";
                if (!models.includes(activeModel)) models.unshift(activeModel);
                merged.push({
                  id,
                  name: (typeof raw.name === "string" && raw.name.trim()) || prev?.name || (isBuiltin ? "Sand AI 国内站" : "自定义视频 API"),
                  baseUrl: normalizeBaseUrl(
                    typeof raw.baseUrl === "string" && raw.baseUrl.trim() ? raw.baseUrl : prev?.baseUrl || DEFAULT_SANDAI_URL
                  ),
                  apiKey: resolvedKey,
                  models,
                  activeModel,
                  isBuiltin
                });
              }
              if (merged.length > 0) {
                next.videoProviders = merged;
              }
            }

            if (typeof body.activeProviderId === "string" && body.activeProviderId.trim() !== "") {
              if (next.videoProviders.some((p) => p.id === body.activeProviderId.trim())) {
                next.activeProviderId = body.activeProviderId.trim();
              }
            }
            if (!next.videoProviders.some((p) => p.id === next.activeProviderId) && next.videoProviders.length > 0) {
              next.activeProviderId = next.videoProviders[0].id;
            }

            const activeIdx = next.videoProviders.findIndex((p) => p.id === next.activeProviderId);
            const activeProv = activeIdx >= 0 ? next.videoProviders[activeIdx] : null;

            if (typeof body.apiKey === "string" && body.apiKey.trim() !== "") {
              next.apiKey = body.apiKey.trim();
              if (activeProv) activeProv.apiKey = next.apiKey;
            }
            if (body.clearApiKey === true) {
              next.apiKey = "";
              if (activeProv) activeProv.apiKey = "";
            }
            if (typeof body.baseUrl === "string" && body.baseUrl.trim() !== "") {
              next.baseUrl = normalizeBaseUrl(body.baseUrl);
              if (activeProv) activeProv.baseUrl = next.baseUrl;
            }
            if (typeof body.model === "string" && body.model.trim() !== "") {
              next.model = body.model.trim();
              if (activeProv) {
                activeProv.activeModel = next.model;
                if (!activeProv.models.includes(next.model)) activeProv.models.unshift(next.model);
              }
            }

            // Always keep top-level fields synced with active provider
            if (activeProv) {
              next.apiKey = activeProv.apiKey;
              next.baseUrl = activeProv.baseUrl;
              next.model = activeProv.activeModel || activeProv.models[0] || "magi-2";
            }

            if (Array.isArray(body.sceneDirs)) {
              next.sceneDirs = body.sceneDirs
                .filter((d) => typeof d === "string" && d.trim() !== "")
                .map((d) => d.trim());
            }
            if (typeof body.mediaRootDir === "string" && body.mediaRootDir.trim() !== "") {
              next.mediaRootDir = resolve(body.mediaRootDir.trim());
              next.sceneDirs = store.getPublicLibDirs(next.mediaRootDir);
            }
            if (typeof body.outputDir === "string" && body.outputDir.trim() !== "") {
              next.outputDir = body.outputDir.trim();
            }
            if (Number.isInteger(Number(body.defaultDuration)) && Number(body.defaultDuration) >= 1 && Number(body.defaultDuration) <= 30) {
              next.defaultDuration = Number(body.defaultDuration);
            }
            if (typeof body.defaultAspectRatio === "string" && body.defaultAspectRatio.trim() !== "") {
              next.defaultAspectRatio = body.defaultAspectRatio.trim();
            }
            if (typeof body.defaultResolution === "string" && body.defaultResolution.trim() !== "") {
              next.defaultResolution = body.defaultResolution.trim();
            }
            if (typeof body.defaultGenerateAudio === "boolean") {
              next.defaultGenerateAudio = body.defaultGenerateAudio;
            }
            if (typeof body.defaultEnhancePrompt === "boolean") {
              next.defaultEnhancePrompt = body.defaultEnhancePrompt;
            }
            if (typeof body.autoArchiveOnStart === "boolean") {
              next.autoArchiveOnStart = body.autoArchiveOnStart;
            }
            if (typeof body.agentEnabled === "boolean") {
              next.agentEnabled = body.agentEnabled;
            }

            store.saveConfig(next);
            store.ensureMediaLibraryDirs();
            writeJson(res, 200, {
              ok: true,
              ...serializeConfigForClient(next, store.defaultOutputDir, store.defaultMediaRootDir)
            });
          } catch (err) {
            writeJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.media,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "GET")) return;
        try {
          const query = parseQuery(req);
          const kind = query.get("kind") || "";
          const rawPath = query.get("path") || "";
          const assetId = query.get("id") || "";
          let targetPath = rawPath;
          if (kind === "wallpaper") {
            targetPath = fileURLToPath(new URL("../assets/home-wallpaper.jpg", import.meta.url));
          } else if (kind === "asset" && assetId) {
            const scopeId = query.get("workspaceId") || "";
            const lib = store.loadAssetsLibrary(scopeId);
            const found = lib.items.find((it) => it && it.id === assetId);
            if (!found || !found.sourcePath) {
              writeJson(res, 404, { error: "未找到资产记录" });
              return;
            }
            targetPath = found.sourcePath;
          }
          if (!targetPath) {
            writeJson(res, 400, { error: "缺少 path 参数" });
            return;
          }
          const resolvedPath = resolve(targetPath);
          const cfg = store.loadConfig();

          let allowed = false;
          const isInsideKnownTaskDir = () => {
            const allTasks = store.loadTasks();
            return allTasks.some(
              (t) =>
                (t?.projectDir && isPathInside(resolvedPath, t.projectDir)) ||
                (t?.localVideoPath && resolve(t.localVideoPath).toLowerCase() === resolvedPath.toLowerCase())
            );
          };
          if (kind === "wallpaper") {
            allowed = true;
          } else if (kind === "scene") {
            allowed = isPathInside(resolvedPath, store.sceneLibDir) || cfg.sceneDirs.some((dir) => isPathInside(resolvedPath, dir));
          } else if (kind === "upload") {
            allowed =
              isPathInside(resolvedPath, store.projectsDir) ||
              isPathInside(resolvedPath, store.uploadsDir) ||
              isPathInside(resolvedPath, store.assetLibDir) ||
              isPathInside(resolvedPath, store.sceneLibDir) ||
              isPathInside(resolvedPath, store.chatImagesDir) ||
              isPathInside(resolvedPath, cfg.outputDir || store.defaultOutputDir) ||
              isPathInside(resolvedPath, store.defaultOutputDir) ||
              store.isRegisteredAssetPath(resolvedPath) ||
              isInsideKnownTaskDir();
          } else if (kind === "chat") {
            allowed = isPathInside(resolvedPath, store.projectsDir) || isPathInside(resolvedPath, store.chatImagesDir);
          } else if (kind === "asset") {
            allowed = isPathInside(resolvedPath, store.projectsDir) || store.isRegisteredAssetPath(resolvedPath) || isPathInside(resolvedPath, store.assetLibDir);
          } else if (kind === "output") {
            allowed =
              isPathInside(resolvedPath, store.projectsDir) ||
              isPathInside(resolvedPath, cfg.outputDir || store.defaultOutputDir) ||
              isPathInside(resolvedPath, store.defaultOutputDir) ||
              isInsideKnownTaskDir();
          }

          if (!allowed) {
            writeJson(res, 403, { error: "禁止访问配置目录之外的文件" });
            return;
          }
          if (!existsSync(resolvedPath)) {
            writeJson(res, 404, { error: "文件不存在" });
            return;
          }

          const info = await stat(resolvedPath);
          const ext = extname(resolvedPath).toLowerCase();
          const mime = MIME_BY_EXT[ext] || "application/octet-stream";
          const range = req.headers.range;

          if (range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(range);
            if (!match) {
              res.writeHead(416, { "content-range": `bytes */${info.size}` });
              res.end();
              return;
            }
            const start = match[1] ? Number(match[1]) : 0;
            const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
            if (start >= info.size || end < start) {
              res.writeHead(416, { "content-range": `bytes */${info.size}` });
              res.end();
              return;
            }
            res.writeHead(206, {
              "content-type": mime,
              "content-length": end - start + 1,
              "content-range": `bytes ${start}-${end}/${info.size}`,
              "accept-ranges": "bytes",
              "cache-control": "private, max-age=3600"
            });
            createReadStream(resolvedPath, { start, end }).pipe(res);
            return;
          }

          res.writeHead(200, {
            "content-type": mime,
            "content-length": info.size,
            "accept-ranges": "bytes",
            "cache-control": "private, max-age=3600"
          });
          createReadStream(resolvedPath).pipe(res);
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.generate,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req);
          const cfg = store.loadConfig();
          const requestedProviderId = typeof body.providerId === "string" ? body.providerId.trim() : "";
          const requestedModel = typeof body.model === "string" ? body.model.trim() : "";
          const resolvedProv = resolveProviderConfig(cfg, requestedProviderId, requestedModel);

          if (!resolvedProv.apiKey) {
            writeJson(res, 400, { error: `请先在「设置」中为「${resolvedProv.name}」配置视频 API 密钥` });
            return;
          }

          const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
          const allowEmptyPrompt = body.allowEmptyPrompt === true;
          if (!prompt && !allowEmptyPrompt) {
            writeJson(res, 400, { error: "请输入视频生成提示词（Prompt）" });
            return;
          }
          if (prompt.length > MAX_PROMPT_CHARS) {
            writeJson(res, 400, { error: `视频提示词长度（${prompt.length} 字符）超出上限，最多支持 ${MAX_PROMPT_CHARS} 字符` });
            return;
          }

          const scenePaths = Array.isArray(body.scenePaths)
            ? body.scenePaths.filter((p) => typeof p === "string" && p.trim() !== "").map((p) => resolve(p))
            : [];

          for (const sp of scenePaths) {
            const insideAllowed = cfg.sceneDirs.some((dir) => isPathInside(sp, dir));
            if (!insideAllowed || !existsSync(sp)) {
              writeJson(res, 400, { error: `场景图路径无效或不存在: ${basename(sp)}` });
              return;
            }
          }

          const productImages = Array.isArray(body.productImages) ? body.productImages : [];
          const referenceVideos = Array.isArray(body.referenceVideos) ? body.referenceVideos : [];
          const referenceAudios = Array.isArray(body.referenceAudios) ? body.referenceAudios : [];

          const totalImageRefs = scenePaths.length + productImages.length;
          const totalMediaRefs = totalImageRefs + referenceVideos.length + referenceAudios.length;

          if (totalImageRefs > MAX_REFERENCE_IMAGES) {
            writeJson(res, 400, { error: `参考图片总数（场景图 + 产品图）不能超过 ${MAX_REFERENCE_IMAGES} 张（当前 ${totalImageRefs} 张）` });
            return;
          }
          if (referenceVideos.length > MAX_REFERENCE_VIDEOS) {
            writeJson(res, 400, { error: `参考视频最多 ${MAX_REFERENCE_VIDEOS} 个（当前 ${referenceVideos.length} 个）` });
            return;
          }
          if (referenceAudios.length > MAX_REFERENCE_AUDIOS) {
            writeJson(res, 400, { error: `参考音频最多 ${MAX_REFERENCE_AUDIOS} 个（当前 ${referenceAudios.length} 个）` });
            return;
          }
          if (totalMediaRefs + 1 > MAX_TOTAL_PARTS) {
            writeJson(res, 400, { error: `参考素材总数不能超过 ${MAX_TOTAL_PARTS - 1} 个（当前 ${totalMediaRefs} 个）` });
            return;
          }

          // Validate reported clip durations per Sand AI spec (2–30s each, total <= 30s)
          const validateClipDurations = (list, label, maxTotalSec) => {
            let totalSec = 0;
            for (const item of list) {
              const dur = Number(item?.durationSec);
              if (Number.isFinite(dur) && dur > 0) {
                if (dur < MIN_CLIP_DURATION_SECONDS - 0.05 || dur > MAX_CLIP_DURATION_SECONDS + 0.05) {
                  return `${label}「${item?.name || "未命名"}」时长为 ${dur.toFixed(1)} 秒，官方限制单段须为 ${MIN_CLIP_DURATION_SECONDS}–${MAX_CLIP_DURATION_SECONDS} 秒`;
                }
                totalSec += dur;
              }
            }
            if (totalSec > maxTotalSec + 0.05) {
              return `${label}总时长为 ${totalSec.toFixed(1)} 秒，官方限制每个任务合计 ≤ ${maxTotalSec} 秒`;
            }
            return null;
          };
          const videoDurErr = validateClipDurations(referenceVideos, "参考视频", MAX_TOTAL_VIDEO_DURATION_SECONDS);
          if (videoDurErr) {
            writeJson(res, 400, { error: videoDurErr });
            return;
          }
          const audioDurErr = validateClipDurations(referenceAudios, "参考音频", MAX_TOTAL_AUDIO_DURATION_SECONDS);
          if (audioDurErr) {
            writeJson(res, 400, { error: audioDurErr });
            return;
          }

          const parsedDuration = Number(body.duration ?? cfg.defaultDuration);
          if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > MAX_DURATION_SECONDS) {
            writeJson(res, 400, { error: `视频时长必须为 1~${MAX_DURATION_SECONDS} 之间的整数秒` });
            return;
          }
          const duration = parsedDuration;

          const now = new Date();
          const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
          const shortUid = randomUUID().slice(0, 6);
          const taskId = `vid_${stamp}_${shortUid}`;
          const reqWorkspaceId =
            typeof body.workspaceId === "string" && body.workspaceId.trim()
              ? body.workspaceId.trim()
              : "";
          const workspaceOutputsDir = reqWorkspaceId ? store.getWorkspaceOutputsDir(reqWorkspaceId) : "";
          const outputRoot =
            typeof body.outputDir === "string" && body.outputDir.trim()
              ? resolve(body.outputDir.trim())
              : workspaceOutputsDir || cfg.outputDir || store.defaultOutputDir;
          const projectDir = join(outputRoot, taskId);
          const projectAssetsDir = join(projectDir, "assets");
          let pendingProjectDir = projectDir;
          await mkdir(projectAssetsDir, { recursive: true });

          const isAllowedReusablePath = (p) =>
            isPathInside(p, store.projectsDir) ||
            isPathInside(p, store.uploadsDir) ||
            isPathInside(p, store.assetLibDir) ||
            isPathInside(p, store.sceneLibDir) ||
            isPathInside(p, store.chatImagesDir) ||
            isPathInside(p, outputRoot) ||
            isPathInside(p, store.defaultOutputDir) ||
            store.isRegisteredAssetPath(p);

          // Copy scene references into the project's own assets/ folder so the project stays self-contained
          const savedScenes = [];
          for (let i = 0; i < scenePaths.length; i += 1) {
            const sp = scenePaths[i];
            const sceneBuf = await readFile(sp);
            const ext = extname(sp).toLowerCase() || ".png";
            if (!IMAGE_EXTENSIONS.has(ext)) {
              await rm(pendingProjectDir, { recursive: true, force: true }).catch(() => {});
              writeJson(res, 400, { error: `场景图「${basename(sp)}」格式不受支持，仅支持 JPEG/PNG/WebP/BMP/TIFF/GIF/HEIC/HEIF` });
              return;
            }
            if (sceneBuf.byteLength >= MAX_IMAGE_FILE_BYTES) {
              await rm(pendingProjectDir, { recursive: true, force: true }).catch(() => {});
              writeJson(res, 400, { error: `场景图「${basename(sp)}」大小为 ${sceneBuf.byteLength} 字节，须小于 30,000,000 字节` });
              return;
            }
            const safeBase = basename(sp, ext).replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]/g, "_");
            const copyPath = join(projectAssetsDir, `scene_${String(i + 1).padStart(2, "0")}_${safeBase || "scene"}${ext}`);
            await writeFile(copyPath, sceneBuf);
            savedScenes.push({
              path: sp,
              projectAssetPath: copyPath,
              name: basename(sp),
              url: `api/dsh-sandai-video/media?kind=upload&path=${encodeURIComponent(copyPath)}`
            });
          }

          const badRequest = (msg) => {
            const err = new Error(msg);
            err.statusCode = 400;
            return err;
          };

          const saveUploadedList = async (items, prefix) => {
            const saved = [];
            for (let i = 0; i < items.length; i += 1) {
              const item = items[i];
              if (!item) continue;

              let buffer;
              let ext;
              if (typeof item.existingPath === "string" && item.existingPath.trim() !== "") {
                const resolvedExisting = resolve(item.existingPath.trim());
                if (!isAllowedReusablePath(resolvedExisting) || !existsSync(resolvedExisting)) {
                  throw badRequest(`历史上传素材不存在或路径无效: ${item.name || basename(resolvedExisting)}`);
                }
                buffer = await readFile(resolvedExisting);
                ext = extname(resolvedExisting).toLowerCase() || ".bin";
              } else if (typeof item.dataUrl === "string") {
                const decoded = decodeDataUrl(item.dataUrl, item.name || "");
                buffer = decoded.buffer;
                ext = decoded.ext;
              } else {
                continue;
              }

              const displayName = item.name || `${prefix}_${i + 1}`;
              if (prefix === "img") {
                if (!IMAGE_EXTENSIONS.has(ext)) {
                  throw badRequest(`图片「${displayName}」格式 (${ext}) 不受支持，官方仅支持 JPEG/PNG/WebP/BMP/TIFF/GIF/HEIC/HEIF`);
                }
                if (buffer.byteLength >= MAX_IMAGE_FILE_BYTES) {
                  throw badRequest(`图片「${displayName}」大小 (${buffer.byteLength} 字节) 超限，官方要求小于 30,000,000 字节`);
                }
              } else if (prefix === "vid") {
                if (!VIDEO_EXTENSIONS.has(ext)) {
                  throw badRequest(`视频「${displayName}」格式 (${ext}) 不受支持，官方仅支持 MP4 或 MOV 容器（H.264/AVC 或 H.265/HEVC）`);
                }
                const codecErr = validateVideoCodecSpec(buffer, ext, displayName);
                if (codecErr) {
                  throw badRequest(codecErr);
                }
                if (buffer.byteLength > MAX_VIDEO_FILE_BYTES) {
                  throw badRequest(`视频「${displayName}」大小 (${buffer.byteLength} 字节) 超限，官方要求 ≤ 200,000,000 字节`);
                }
              } else if (prefix === "aud") {
                if (!AUDIO_EXTENSIONS.has(ext)) {
                  throw badRequest(`音频「${displayName}」格式 (${ext}) 不受支持，官方仅支持 WAV / MP3`);
                }
                if (buffer.byteLength > MAX_AUDIO_FILE_BYTES) {
                  throw badRequest(`音频「${displayName}」大小 (${buffer.byteLength} 字节) 超限，官方要求 ≤ 15,000,000 字节`);
                }
              }

              const shortToken = randomUUID().replace(/-/g, "").slice(0, 6).toLowerCase();
              const fileName = `${prefix}_${String(i + 1).padStart(2, "0")}_${shortToken}${ext}`;
              const filePath = join(projectAssetsDir, fileName);
              await writeFile(filePath, buffer);
              const parsedDur = Number(item.durationSec);
              saved.push({
                name: displayName,
                angle: typeof item.angle === "string" ? item.angle : "",
                size: buffer.length,
                ...(Number.isFinite(parsedDur) && parsedDur > 0 ? { durationSec: Number(parsedDur.toFixed(2)) } : {}),
                path: filePath,
                url: `api/dsh-sandai-video/media?kind=upload&path=${encodeURIComponent(filePath)}`
              });
            }
            return saved;
          };

          const savedProductFiles = await saveUploadedList(productImages, "img");
          const savedVideoFiles = await saveUploadedList(referenceVideos, "vid");
          const savedAudioFiles = await saveUploadedList(referenceAudios, "aud");

          const aspectRatio = typeof body.aspectRatio === "string" && body.aspectRatio.trim() ? body.aspectRatio.trim() : cfg.defaultAspectRatio;
          const resolution = typeof body.resolution === "string" && body.resolution.trim() ? body.resolution.trim() : cfg.defaultResolution;
          const generateAudio = typeof body.generateAudio === "boolean" ? body.generateAudio : cfg.defaultGenerateAudio;
          const enhancePrompt = typeof body.enhancePrompt === "boolean" ? body.enhancePrompt : false;
          const generationMode = body.generationMode === "offline" ? "offline" : "realtime";
          const completionWindowHours =
            generationMode === "offline"
              ? normalizeCompletionWindowHours(body.completionWindowHours, 2)
              : null;
          const seed = body.seed !== undefined && body.seed !== "" && body.seed !== null ? Number(body.seed) : undefined;
          const model = resolvedProv.model || "magi-2";

          const initialStatus =
            generationMode === "offline"
              ? "uploading"
              : runningTaskIds.size >= maxConcurrent
                ? "waiting"
                : "uploading";
          const tasks = store.loadTasks();
          const reqProjectId =
            typeof body.projectId === "string" && body.projectId.trim()
              ? body.projectId.trim()
              : taskId;
          const existingPinnedSibling = tasks.find(
            (t) => (t.projectId || t.id) === reqProjectId && t.pinned === true
          );
          const task = {
            id: taskId,
            workspaceId: reqWorkspaceId || null,
            projectId: reqProjectId,
            pinned: Boolean(existingPinnedSibling),
            pinnedAt: existingPinnedSibling?.pinnedAt || null,
            generationMode,
            completionWindowHours,
            generationId: null,
            batchId: null,
            batchCustomId: generationMode === "offline" ? taskId : null,
            batchStatus: null,
            batchPauseReason: null,
            batchExpiresAt: null,
            providerId: resolvedProv.id,
            providerName: resolvedProv.name,
            baseUrl: resolvedProv.baseUrl,
            model,
            status: initialStatus,
            prompt,
            duration,
            aspectRatio,
            resolution,
            generateAudio,
            enhancePrompt,
            projectDir,
            scenes: savedScenes,
            products: savedProductFiles,
            referenceVideos: savedVideoFiles,
            referenceAudios: savedAudioFiles,
            localVideoPath: null,
            videoUrl: null,
            error: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };

          tasks.unshift(task);
          store.saveTasks(tasks);
          writeProjectSnapshot(task);
          pendingProjectDir = "";

          const pipelineInput = {
            prompt,
            scenePaths,
            savedProductFiles,
            savedVideoFiles,
            savedAudioFiles,
            providerId: resolvedProv.id,
            model,
            duration,
            aspectRatio,
            resolution,
            generateAudio,
            enhancePrompt,
            completionWindowHours,
            seed
          };

          if (generationMode === "offline") {
            void runOfflineBatchPipeline(taskId, pipelineInput);
          } else {
            // Enqueue into 5-way concurrency-controlled realtime generation pipeline
            enqueueGeneration(taskId, pipelineInput);
          }

          writeJson(res, 200, { ok: true, task, concurrency: getConcurrencyState(), offline: getOfflineSummary() });
        } catch (err) {
          if (typeof pendingProjectDir === "string" && pendingProjectDir) {
            await rm(pendingProjectDir, { recursive: true, force: true }).catch(() => {});
          }
          const code = Number(err?.statusCode) || 500;
          writeJson(res, code, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.tasks,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "GET")) return;
        writeJson(res, 200, { tasks: store.loadTasks(), concurrency: getConcurrencyState(), offline: getOfflineSummary() });
      }
    },
    {
      kind: "exact",
      path: ROUTES.workspaces,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (req.method === "GET") {
          try {
            writeJson(res, 200, { workspaces: store.listEnrichedWorkspaces() });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 8 * 1024 * 1024);
            const saved = store.upsertWorkspace(body);
            writeJson(res, 200, { ok: true, workspace: saved, workspaces: store.listEnrichedWorkspaces() });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.workspaceRename,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const id = typeof body.id === "string" ? body.id.trim() : "";
          const nextName = typeof body.name === "string" ? body.name.trim() : "";
          if (!id || !nextName) {
            writeJson(res, 400, { error: "缺少工程 id 或名称" });
            return;
          }
          const updated = store.renameWorkspace(id, nextName);
          if (!updated) {
            writeJson(res, 404, { error: "工程不存在" });
            return;
          }
          writeJson(res, 200, { ok: true, workspace: updated, workspaces: store.listEnrichedWorkspaces() });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.workspaceDelete,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const id = typeof body.id === "string" ? body.id.trim() : "";
          if (!id) {
            writeJson(res, 400, { error: "缺少工程 id" });
            return;
          }
          const result = store.deleteWorkspace(id);
          writeJson(res, 200, { ok: true, ...result, workspaces: store.listEnrichedWorkspaces() });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.cancelTask,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const taskId = typeof body.id === "string" ? body.id.trim() : "";
          if (!taskId) {
            writeJson(res, 400, { error: "缺少任务 id" });
            return;
          }
          const tasks = store.loadTasks();
          const target = tasks.find((t) => t.id === taskId);
          if (!target) {
            writeJson(res, 404, { error: "任务不存在" });
            return;
          }
          // Strictly only allow canceling tasks that are still waiting in the local queue
          if (target.status !== "waiting" || runningTaskIds.has(taskId)) {
            writeJson(res, 400, { error: "仅排队等待中的工程可取消，已开始上传或生成的视频不可取消" });
            return;
          }
          removeFromQueue(taskId);
          const updated = updateTask(taskId, { status: "canceled", error: "已取消排队" });
          drainQueue();
          writeJson(res, 200, { ok: true, task: updated, concurrency: getConcurrencyState() });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.retryTask,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const sourceTaskId = typeof body.id === "string" ? body.id.trim() : "";
          if (!sourceTaskId) {
            writeJson(res, 400, { error: "缺少任务 id" });
            return;
          }
          const allTasks = store.loadTasks();
          const src = allTasks.find((t) => t.id === sourceTaskId);
          if (!src) {
            writeJson(res, 404, { error: "原任务不存在" });
            return;
          }
          if (src.status !== "failed" && src.status !== "canceled") {
            writeJson(res, 400, { error: "仅失败或已取消的任务支持一键重试" });
            return;
          }
          const cfg = store.loadConfig();
          const resolvedProv = resolveProviderConfig(cfg, src.providerId, src.model);
          if (!resolvedProv.apiKey) {
            writeJson(res, 400, { error: `请先为「${resolvedProv.name}」配置 API 密钥` });
            return;
          }

          const now = new Date();
          const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
          const newTaskId = `vid_${stamp}_${randomUUID().slice(0, 6)}`;
          const wsOutputsDir = src.workspaceId ? store.getWorkspaceOutputsDir(src.workspaceId) : "";
          const outputRoot = wsOutputsDir || cfg.outputDir || store.defaultOutputDir;
          const projectDir = join(outputRoot, newTaskId);
          await mkdir(projectDir, { recursive: true });

          const scenePaths = (Array.isArray(src.scenes) ? src.scenes : [])
            .map((s) => s?.path)
            .filter((p) => typeof p === "string" && existsSync(p));
          const savedScenes = (Array.isArray(src.scenes) ? src.scenes : [])
            .filter((s) => s && typeof s.path === "string" && existsSync(s.path));
          const savedProductFiles = (Array.isArray(src.products) ? src.products : [])
            .filter((p) => p && typeof p.path === "string" && existsSync(p.path));
          const savedVideoFiles = (Array.isArray(src.referenceVideos) ? src.referenceVideos : [])
            .filter((v) => v && typeof v.path === "string" && existsSync(v.path));
          const savedAudioFiles = (Array.isArray(src.referenceAudios) ? src.referenceAudios : [])
            .filter((a) => a && typeof a.path === "string" && existsSync(a.path));

          const groupKey = src.projectId || src.id;
          const existingPinnedSibling = allTasks.find(
            (t) => (t.projectId || t.id) === groupKey && t.pinned === true
          );
          const retryMode = src.generationMode === "offline" ? "offline" : "realtime";
          const retryWindowHours =
            retryMode === "offline"
              ? normalizeCompletionWindowHours(src.completionWindowHours, 2)
              : null;
          const initialStatus =
            retryMode === "offline"
              ? "uploading"
              : runningTaskIds.size >= maxConcurrent
                ? "waiting"
                : "uploading";
          const newTask = {
            id: newTaskId,
            workspaceId: src.workspaceId || null,
            projectId: groupKey,
            pinned: Boolean(existingPinnedSibling),
            pinnedAt: existingPinnedSibling?.pinnedAt || null,
            generationMode: retryMode,
            completionWindowHours: retryWindowHours,
            generationId: null,
            batchId: null,
            batchCustomId: retryMode === "offline" ? newTaskId : null,
            batchStatus: null,
            batchPauseReason: null,
            batchExpiresAt: null,
            providerId: resolvedProv.id,
            providerName: resolvedProv.name,
            baseUrl: resolvedProv.baseUrl,
            model: resolvedProv.model || src.model || "magi-2",
            status: initialStatus,
            prompt: src.prompt,
            duration: src.duration || 5,
            aspectRatio: src.aspectRatio || "16:9",
            resolution: src.resolution || "1080p",
            generateAudio: src.generateAudio !== false,
            enhancePrompt: src.enhancePrompt === true,
            projectDir,
            scenes: savedScenes,
            products: savedProductFiles,
            referenceVideos: savedVideoFiles,
            referenceAudios: savedAudioFiles,
            localVideoPath: null,
            videoUrl: null,
            error: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };

          allTasks.unshift(newTask);
          store.saveTasks(allTasks);
          writeProjectSnapshot(newTask);

          const retryInput = {
            prompt: newTask.prompt,
            scenePaths,
            savedProductFiles,
            savedVideoFiles,
            savedAudioFiles,
            providerId: resolvedProv.id,
            model: newTask.model,
            duration: newTask.duration,
            aspectRatio: newTask.aspectRatio,
            resolution: newTask.resolution,
            generateAudio: newTask.generateAudio,
            enhancePrompt: newTask.enhancePrompt,
            completionWindowHours: retryWindowHours,
            seed: undefined
          };
          if (retryMode === "offline") {
            void runOfflineBatchPipeline(newTaskId, retryInput);
          } else {
            enqueueGeneration(newTaskId, retryInput);
          }

          writeJson(res, 200, { ok: true, task: newTask, concurrency: getConcurrencyState(), offline: getOfflineSummary() });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.deleteTask,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const taskId = typeof body.id === "string" ? body.id : "";
          const projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
          const deleteGroup = body.deleteGroup === true;
          if (!taskId && !(deleteGroup && projectId)) {
            writeJson(res, 400, { error: "缺少任务 id" });
            return;
          }
          const tasks = store.loadTasks();
          const target = tasks.find((t) => t.id === taskId);
          const groupKey = deleteGroup ? (projectId || target?.projectId || taskId) : "";
          const targets = deleteGroup && groupKey
            ? tasks.filter((t) => (t.projectId || t.id) === groupKey || (taskId && t.id === taskId))
            : tasks.filter((t) => t.id === taskId);
          const targetIdSet = new Set(targets.map((t) => t.id));
          if (taskId) targetIdSet.add(taskId);
          for (const id of targetIdSet) {
            removeFromQueue(id);
            releaseSlot(id);
          }
          removeBatchRecordsByTaskIds(targetIdSet);
          const remaining = tasks.filter((t) => !targetIdSet.has(t.id));
          store.saveTasks(remaining);

          if (targets.length > 0 && body.deleteFiles === true) {
            const cfg = store.loadConfig();
            const outputRoot = cfg.outputDir || store.defaultOutputDir;
            for (const item of targets) {
              if (item.projectDir && (isPathInside(item.projectDir, store.projectsDir) || isPathInside(item.projectDir, outputRoot) || isPathInside(item.projectDir, store.defaultOutputDir)) && existsSync(item.projectDir)) {
                await rm(item.projectDir, { recursive: true, force: true }).catch(() => {});
              }
              const taskUploadDir = join(store.uploadsDir, item.id);
              if (existsSync(taskUploadDir)) await rm(taskUploadDir, { recursive: true, force: true }).catch(() => {});
              if (item.localVideoPath && existsSync(item.localVideoPath)) {
                await rm(item.localVideoPath, { force: true }).catch(() => {});
              }
            }
          }
          writeJson(res, 200, { ok: true, id: taskId, deletedIds: Array.from(targetIdSet) });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.pickFolder,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 16 * 1024);
          const pickedPath = await pickNativeFolder({
            title: typeof body.title === "string" ? body.title : "选择视频导出目录",
            initialDir: typeof body.initialDir === "string" ? body.initialDir : ""
          });
          writeJson(res, 200, { ok: true, path: pickedPath });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.exportTask,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const taskId = typeof body.id === "string" ? body.id.trim() : "";
          const cfg = store.loadConfig();
          const targetDirRaw =
            (typeof body.targetDir === "string" && body.targetDir.trim()) ||
            cfg.outputDir ||
            store.defaultOutputDir;
          if (!taskId) {
            writeJson(res, 400, { error: "缺少任务 id" });
            return;
          }
          if (!targetDirRaw) {
            writeJson(res, 400, { error: "请先选择导出目标目录" });
            return;
          }
          const task = store.loadTasks().find((t) => t.id === taskId);
          if (!task) {
            writeJson(res, 404, { error: "未找到该任务" });
            return;
          }
          if (!task.localVideoPath || !existsSync(task.localVideoPath)) {
            writeJson(res, 400, { error: "该任务尚未生成本地成片文件，无法导出" });
            return;
          }
          const targetDir = resolve(targetDirRaw);
          await mkdir(targetDir, { recursive: true });
          const rawName = typeof body.fileName === "string" && body.fileName.trim() ? body.fileName.trim() : `${task.id}.mp4`;
          const safeName = rawName.replace(/[<>:"/\\|?*]+/g, "_");
          const finalName = safeName.toLowerCase().endsWith(".mp4") ? safeName : `${safeName}.mp4`;
          const destPath = join(targetDir, finalName);
          await copyFile(task.localVideoPath, destPath);
          writeJson(res, 200, { ok: true, id: task.id, exportedPath: destPath });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.chatModels,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "GET")) return;
        try {
          const catalog = await listDshLlmModels(ctx);
          writeJson(res, 200, catalog);
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.chat,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        let body = null;
        try {
          body = await readJsonBody(req, 30 * 1024 * 1024);
        } catch (err) {
          writeJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
          return;
        }
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const skillIds = Array.isArray(body.skillIds) ? body.skillIds : [];
        const wantStream = Boolean(body.stream);

        if (!wantStream) {
          try {
            const result = await runDshPromptChat(ctx, store, {
              provider: typeof body.provider === "string" ? body.provider : "",
              model: typeof body.model === "string" ? body.model : "",
              messages,
              contextInfo: body.contextInfo && typeof body.contextInfo === "object" ? body.contextInfo : {},
              skillIds
            });
            writeJson(res, 200, { ok: true, ...result });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no"
        });
        if (typeof res.flushHeaders === "function") res.flushHeaders();

        const reqAbort = new AbortController();
        const onResClose = () => {
          if (!res.writableEnded) {
            reqAbort.abort(new Error("客户端已中断连接"));
          }
        };
        res.on("close", onResClose);

        const sendEvent = (payload) => {
          if (res.writableEnded || res.destroyed) return;
          try {
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
          } catch {}
        };

        try {
          const result = await runDshPromptChat(ctx, store, {
            provider: typeof body.provider === "string" ? body.provider : "",
            model: typeof body.model === "string" ? body.model : "",
            messages,
            contextInfo: body.contextInfo && typeof body.contextInfo === "object" ? body.contextInfo : {},
            skillIds,
            abortSignal: reqAbort.signal,
            onMeta: (meta) => sendEvent({ type: "meta", ...meta }),
            onDelta: (piece) => sendEvent({ type: "delta", text: piece })
          });
          sendEvent({ type: "done", ...result });
        } catch (err) {
          if (!reqAbort.signal.aborted) {
            sendEvent({ type: "error", error: err instanceof Error ? err.message : String(err) });
          }
        } finally {
          res.off("close", onResClose);
          if (!res.writableEnded) {
            try {
              res.end();
            } catch {}
          }
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.chatCompress,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 10 * 1024 * 1024);
          const messages = Array.isArray(body.messages) ? body.messages : [];
          const result = await runDshChatCompress(ctx, {
            provider: typeof body.provider === "string" ? body.provider : "",
            model: typeof body.model === "string" ? body.model : "",
            messages
          });
          writeJson(res, 200, { ok: true, ...result });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.skills,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (req.method === "GET") {
          writeJson(res, 200, { skills: store.loadSkills() });
          return;
        }
        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 512 * 1024);
            const action = typeof body.action === "string" ? body.action.trim() : "";
            const now = new Date().toISOString();

            if (action === "togglePin") {
              const reqId = typeof body.id === "string" ? body.id.trim() : "";
              if (!reqId) {
                writeJson(res, 400, { error: "缺少 Skill id" });
                return;
              }
              const skills = store.loadSkills();
              const idx = skills.findIndex((s) => s.id === reqId);
              if (idx === -1) {
                writeJson(res, 404, { error: "未找到指定的 Skill" });
                return;
              }
              const nextPinned = !Boolean(skills[idx].pinned);
              const updated = {
                ...skills[idx],
                pinned: nextPinned,
                pinnedAt: nextPinned ? now : null,
                updatedAt: now
              };
              skills[idx] = updated;
              store.saveSkills(skills);
              writeJson(res, 200, { ok: true, skill: updated, skills: store.loadSkills() });
              return;
            }

            if (action === "touch") {
              const rawIds = Array.isArray(body.ids)
                ? body.ids
                : typeof body.id === "string" && body.id.trim()
                  ? [body.id.trim()]
                  : [];
              const idSet = new Set(rawIds.filter((x) => typeof x === "string" && x.trim()));
              const skills = store.loadSkills();
              let changed = false;
              for (let i = 0; i < skills.length; i += 1) {
                if (idSet.has(skills[i].id)) {
                  skills[i] = { ...skills[i], lastUsedAt: now };
                  changed = true;
                }
              }
              if (changed) store.saveSkills(skills);
              writeJson(res, 200, { ok: true, skills: store.loadSkills() });
              return;
            }

            const name = typeof body.name === "string" ? body.name.trim() : "";
            const content = typeof body.content === "string" ? body.content.trim() : "";
            const description = typeof body.description === "string" ? body.description.trim() : "";
            if (!name) {
              writeJson(res, 400, { error: "请输入 Skill 名称" });
              return;
            }
            if (!content) {
              writeJson(res, 400, { error: "请输入 Skill 提示词规范内容" });
              return;
            }
            const skills = store.loadSkills();
            const reqId = typeof body.id === "string" ? body.id.trim() : "";
            const existingIdx = reqId ? skills.findIndex((s) => s.id === reqId) : -1;
            let saved;
            if (existingIdx !== -1) {
              saved = {
                ...skills[existingIdx],
                name,
                description,
                content,
                updatedAt: now
              };
              skills[existingIdx] = saved;
            } else {
              saved = {
                id: `skill_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`,
                name,
                description,
                content,
                pinned: false,
                pinnedAt: null,
                lastUsedAt: now,
                createdAt: now,
                updatedAt: now
              };
              skills.unshift(saved);
            }
            store.saveSkills(skills);
            writeJson(res, 200, { ok: true, skill: saved, skills: store.loadSkills() });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.deleteSkill,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const id = typeof body.id === "string" ? body.id.trim() : "";
          if (!id) {
            writeJson(res, 400, { error: "缺少 Skill id" });
            return;
          }
          const skills = store.loadSkills().filter((s) => s.id !== id);
          store.saveSkills(skills);
          writeJson(res, 200, { ok: true, id, skills });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.chatSessions,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (req.method === "GET") {
          try {
            const urlObj = new URL(req.url || ROUTES.chatSessions, "http://127.0.0.1");
            const workspaceId = (urlObj.searchParams.get("workspaceId") || "").trim();
            const safeId = store.sanitizeWorkspaceFolderId(workspaceId);
            if (!safeId || safeId !== workspaceId) {
              writeJson(res, 400, { error: "缺少或无效的工程 ID" });
              return;
            }
            const data = store.getWorkspaceChatSessions(safeId);
            writeJson(res, 200, { ok: true, workspaceId: safeId, ...data });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 4 * 1024 * 1024);
            const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
            const safeId = store.sanitizeWorkspaceFolderId(workspaceId);
            if (!safeId || safeId !== workspaceId) {
              writeJson(res, 400, { error: "缺少或无效的工程 ID" });
              return;
            }
            const saved = await withMutationLock(() =>
              store.saveWorkspaceChatSessions(safeId, {
                sessions: body.sessions,
                activeSessionId: body.activeSessionId
              })
            );
            writeJson(res, 200, { ok: true, workspaceId: safeId, ...saved });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.chatImages,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (req.method === "GET") {
          try {
            const urlObj = new URL(req.url || ROUTES.chatImages, "http://127.0.0.1");
            const workspaceId = (urlObj.searchParams.get("workspaceId") || "").trim();
            const targetDir = workspaceId ? store.getWorkspaceAgentCacheDir(workspaceId) : store.chatImagesDir;
            await mkdir(targetDir, { recursive: true });
            const entries = await readdir(targetDir, { withFileTypes: true });
            const items = [];
            let totalBytes = 0;
            for (const entry of entries) {
              if (!entry.isFile()) continue;
              const ext = extname(entry.name).toLowerCase();
              if (!IMAGE_EXTENSIONS.has(ext)) continue;
              const fullPath = join(targetDir, entry.name);
              const st = await stat(fullPath);
              totalBytes += st.size;
              items.push({
                name: entry.name,
                fileName: entry.name,
                path: fullPath,
                url: `api/dsh-sandai-video/media?kind=chat&path=${encodeURIComponent(fullPath)}`,
                size: st.size,
                updatedAt: st.mtime.toISOString(),
                mtimeMs: st.mtimeMs
              });
            }
            items.sort((a, b) => b.mtimeMs - a.mtimeMs);
            writeJson(res, 200, {
              cacheDir: targetDir,
              count: items.length,
              totalBytes,
              items
            });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 35 * 1024 * 1024);
            const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
            const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
            const rawName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "image.png";
            const match = /^data:([^;]+);base64,(.+)$/is.exec(dataUrl);
            if (!match) {
              writeJson(res, 400, { error: "无效的图片 dataUrl" });
              return;
            }
            const mime = match[1].toLowerCase();
            const buffer = Buffer.from(match[2], "base64");
            if (buffer.byteLength === 0) {
              writeJson(res, 400, { error: "图片内容为空" });
              return;
            }
            if (buffer.byteLength >= MAX_IMAGE_FILE_BYTES) {
              writeJson(res, 400, { error: "图片大小须小于 30,000,000 字节" });
              return;
            }
            let ext = extname(rawName).toLowerCase();
            if (!IMAGE_EXTENSIONS.has(ext)) {
              const mapped = EXT_BY_MIME[mime];
              if (!mapped || !IMAGE_EXTENSIONS.has(mapped)) {
                writeJson(res, 400, { error: `图片「${rawName}」格式不受支持，${IMAGE_SPEC_HINT}` });
                return;
              }
              ext = mapped;
            }
            const targetDir = workspaceId ? store.getWorkspaceAgentCacheDir(workspaceId) : store.chatImagesDir;
            await mkdir(targetDir, { recursive: true });
            const hash12 = createHash("sha256").update(buffer).digest("hex").slice(0, 12);
            const fileName = `img_${hash12}${ext}`;
            const fullPath = join(targetDir, fileName);
            if (!existsSync(fullPath)) {
              await writeFile(fullPath, buffer);
            }
            const st = await stat(fullPath);
            writeJson(res, 200, {
              ok: true,
              item: {
                name: rawName,
                fileName,
                path: fullPath,
                url: `api/dsh-sandai-video/media?kind=chat&path=${encodeURIComponent(fullPath)}`,
                size: st.size,
                updatedAt: st.mtime.toISOString()
              }
            });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.deleteChatImage,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
          const targetDir = workspaceId ? store.getWorkspaceAgentCacheDir(workspaceId) : store.chatImagesDir;
          if (body.clearAll === true) {
            let removed = 0;
            if (existsSync(targetDir)) {
              const entries = await readdir(targetDir, { withFileTypes: true });
              for (const entry of entries) {
                if (!entry.isFile()) continue;
                const ext = extname(entry.name).toLowerCase();
                if (!IMAGE_EXTENSIONS.has(ext)) continue;
                await rm(join(targetDir, entry.name), { force: true });
                removed += 1;
              }
            }
            writeJson(res, 200, { ok: true, removed });
            return;
          }
          const rawPaths = [];
          if (typeof body.path === "string" && body.path.trim()) rawPaths.push(body.path.trim());
          if (Array.isArray(body.paths)) {
            for (const p of body.paths) {
              if (typeof p === "string" && p.trim()) rawPaths.push(p.trim());
            }
          }
          if (rawPaths.length === 0) {
            writeJson(res, 400, { error: "缺少图片 path" });
            return;
          }
          let removed = 0;
          for (const rawPath of rawPaths) {
            const resolved = resolve(rawPath);
            if (basename(resolved).toLowerCase() === "sessions.json") continue;
            const parentName = basename(resolve(resolved, "..")).toLowerCase();
            const inWsAgentCache =
              isPathInside(resolved, store.projectsDir) &&
              (parentName === "agent_chat" || parentName === "agent_cache");
            const inLegacyCache = isPathInside(resolved, store.chatImagesDir);
            if (!inWsAgentCache && !inLegacyCache) continue;
            if (existsSync(resolved)) {
              await rm(resolved, { force: true });
              removed += 1;
            }
          }
          writeJson(res, 200, { ok: true, removed });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.videoCache,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 260 * 1024 * 1024);
          const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
          if (!workspaceId) {
            writeJson(res, 400, { error: "缺少工程 workspaceId" });
            return;
          }
          const targetDir = store.getWorkspaceVideoCacheDir(workspaceId);
          await mkdir(targetDir, { recursive: true });
          const rawFiles = Array.isArray(body.files)
            ? body.files
            : body.dataUrl || body.sourcePath
              ? [{ name: body.name, dataUrl: body.dataUrl, sourcePath: body.sourcePath }]
              : [];
          const items = [];
          for (const f of rawFiles) {
            if (!f) continue;
            const rawName = (typeof f.name === "string" && f.name.trim()) || "media.bin";
            let buffer = null;
            let ext = extname(rawName).toLowerCase();
            if (typeof f.sourcePath === "string" && f.sourcePath.trim() && existsSync(resolve(f.sourcePath.trim()))) {
              const src = resolve(f.sourcePath.trim());
              if (!ext) ext = extname(src).toLowerCase();
              buffer = await readFile(src);
            } else if (typeof f.dataUrl === "string" && f.dataUrl.startsWith("data:")) {
              const decoded = decodeDataUrl(f.dataUrl, rawName);
              buffer = decoded.buffer;
              if (!ALL_MEDIA_EXTENSIONS.has(ext)) ext = decoded.ext;
            }
            if (!buffer || buffer.byteLength === 0) continue;
            if (!ALL_MEDIA_EXTENSIONS.has(ext)) {
              writeJson(res, 400, { error: `文件「${rawName}」格式不受支持，${MEDIA_SPEC_HINT}` });
              return;
            }
            const mediaType = inferMediaType(ext);
            if (mediaType === "video") {
              const codecErr = validateVideoCodecSpec(buffer, ext, rawName);
              if (codecErr) {
                writeJson(res, 400, { error: codecErr });
                return;
              }
            }
            const maxBytes = getMaxBytesForMediaType(mediaType);
            if (buffer.byteLength > maxBytes) continue;
            const hash12 = createHash("sha256").update(buffer).digest("hex").slice(0, 12);
            const prefix = mediaType === "video" ? "vid" : mediaType === "audio" ? "aud" : "img";
            const fileName = `${prefix}_${hash12}${ext}`;
            const fullPath = join(targetDir, fileName);
            if (!existsSync(fullPath)) {
              await writeFile(fullPath, buffer);
            }
            const st = await stat(fullPath);
            items.push({
              name: rawName,
              fileName,
              mediaType,
              path: fullPath,
              url: `api/dsh-sandai-video/media?kind=upload&path=${encodeURIComponent(fullPath)}`,
              size: st.size
            });
          }
          writeJson(res, 200, { ok: true, items, item: items[0] || null });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.videoCacheDelete,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const rawPaths = [];
          if (typeof body.path === "string" && body.path.trim()) rawPaths.push(body.path.trim());
          if (Array.isArray(body.paths)) {
            for (const p of body.paths) {
              if (typeof p === "string" && p.trim()) rawPaths.push(p.trim());
            }
          }
          let removed = 0;
          for (const rawPath of rawPaths) {
            const resolved = resolve(rawPath);
            const inWsVideoCache =
              isPathInside(resolved, store.projectsDir) &&
              basename(resolve(resolved, "..")).toLowerCase() === "video_cache";
            if (!inWsVideoCache) continue;
            if (existsSync(resolved)) {
              await rm(resolved, { force: true });
              removed += 1;
            }
          }
          writeJson(res, 200, { ok: true, removed });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.assets,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!isRequestAllowed(ctx, req)) {
          writeJson(res, 403, { error: "Forbidden" });
          return;
        }
        const buildEnrichedLibrary = async (lib) => {
          const items = [];
          for (const it of lib.items) {
            if (!it || !it.id) continue;
            const srcPath = typeof it.sourcePath === "string" ? it.sourcePath : "";
            let exists = false;
            let size = 0;
            let mtimeMs = 0;
            if (srcPath && existsSync(srcPath)) {
              try {
                const st = await stat(srcPath);
                if (st.isFile()) {
                  exists = true;
                  size = st.size;
                  mtimeMs = st.mtimeMs;
                }
              } catch {
                exists = false;
              }
            }
            const mType = it.mediaType || inferMediaType(extname(srcPath).toLowerCase());
            const wsQuery = it.workspaceId ? `&workspaceId=${encodeURIComponent(it.workspaceId)}` : "";
            items.push({
              ...it,
              mediaType: mType,
              exists,
              size,
              url: exists ? `api/dsh-sandai-video/media?kind=asset&id=${encodeURIComponent(it.id)}${wsQuery}&v=${Math.floor(mtimeMs)}` : ""
            });
          }
          return { items, groups: lib.groups };
        };

        if (req.method === "GET") {
          try {
            const urlObj = new URL(req.url || ROUTES.assets, "http://127.0.0.1");
            const scopeId = (urlObj.searchParams.get("workspaceId") || urlObj.searchParams.get("projectId") || "").trim();
            const lib = store.loadAssetsLibrary(scopeId);
            writeJson(res, 200, await buildEnrichedLibrary(lib));
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        if (req.method === "POST") {
          try {
            const body = await readJsonBody(req, 260 * 1024 * 1024);
            store.ensureMediaLibraryDirs();
            const scopeId =
              (typeof body.workspaceId === "string" && body.workspaceId.trim()) ||
              (typeof body.projectId === "string" && body.projectId.trim()) ||
              "";
            if (!scopeId) {
              writeJson(res, 400, { error: "缺少工程 workspaceId" });
              return;
            }
            const wsDirs = store.ensureWorkspaceDirs(scopeId);
            if (!wsDirs) {
              writeJson(res, 400, { error: "无效的工程 workspaceId" });
              return;
            }
            const targetAssetDir = wsDirs.assetsDir;
            const lib = store.loadWorkspaceAssetsLibrary(scopeId);
            const now = new Date().toISOString();
            const added = [];
            const rejected = [];

            const rawPaths = Array.isArray(body.paths) ? body.paths : [];
            const rawFiles = Array.isArray(body.files) ? body.files : [];

            const makeUniqueEnglishAssetDest = (mediaType, ext) => {
              let fileName = generateEnglishMediaFileName(mediaType, ext);
              let candidate = join(targetAssetDir, fileName);
              while (existsSync(candidate)) {
                fileName = generateEnglishMediaFileName(mediaType, ext);
                candidate = join(targetAssetDir, fileName);
              }
              return { fileName, dest: candidate };
            };

            const registerStoredFile = (storedPath, customName, groupId) => {
              const resolved = resolve(storedPath);
              const fileName = basename(resolved);
              const ext = extname(resolved).toLowerCase();
              const mediaType = inferMediaType(ext);
              const existing = lib.items.find(
                (x) =>
                  x &&
                  x.sourcePath &&
                  resolve(x.sourcePath).toLowerCase() === resolved.toLowerCase()
              );
              if (existing) {
                added.push(existing);
                return;
              }
              const item = {
                id: `ast_${Date.now()}_${randomUUID().slice(0, 6)}`,
                workspaceId: scopeId,
                projectId: scopeId,
                name: (customName && String(customName).trim()) || basename(resolved, ext),
                mediaType,
                fileName,
                sourcePath: resolved,
                groupId: groupId || null,
                createdAt: now,
                updatedAt: now
              };
              lib.items.unshift(item);
              added.push(item);
            };

            const registerByPath = async (rawPath, customName, groupId) => {
              const resolved = resolve(String(rawPath || "").trim());
              if (!resolved || !existsSync(resolved)) {
                rejected.push(`${rawPath}（文件不存在）`);
                return;
              }
              const expanded = await collectFilesRecursively(resolved, ALL_MEDIA_EXTENSIONS);
              if (expanded.length === 0) {
                rejected.push(`${basename(resolved)}（未找到支持的图片/视频/音频文件）`);
                return;
              }
              for (const filePath of expanded) {
                const ext = extname(filePath).toLowerCase();
                const mediaType = inferMediaType(ext);
                const maxBytes = getMaxBytesForMediaType(mediaType);
                const st = await stat(filePath);
                if (!st.isFile() || st.size <= 0 || st.size > maxBytes) {
                  rejected.push(`${basename(filePath)}（文件大小超出限制）`);
                  continue;
                }
                if (mediaType === "video") {
                  try {
                    const codecErr = validateVideoCodecSpec(await readFile(filePath), ext, basename(filePath));
                    if (codecErr) {
                      rejected.push(codecErr);
                      continue;
                    }
                  } catch {}
                }
                let finalPath = filePath;
                if (!isPathInside(filePath, targetAssetDir)) {
                  const { dest } = makeUniqueEnglishAssetDest(mediaType, ext);
                  await copyFile(filePath, dest);
                  finalPath = dest;
                }
                const displayName = expanded.length === 1 && customName ? basename(String(customName).trim(), extname(String(customName).trim())) : basename(filePath, ext);
                registerStoredFile(finalPath, displayName, groupId);
              }
            };

            for (const p of rawPaths) {
              if (typeof p === "string" && p.trim()) {
                await registerByPath(p, "", body.groupId || null);
              }
            }

            for (const f of rawFiles) {
              if (!f) continue;
              if (typeof f.sourcePath === "string" && f.sourcePath.trim()) {
                await registerByPath(f.sourcePath, f.name, body.groupId || null);
                continue;
              }
              const dataUrl = typeof f.dataUrl === "string" ? f.dataUrl : "";
              const match = /^data:([^;]+);base64,(.+)$/is.exec(dataUrl);
              if (!match) continue;
              const mime = String(match[1] || "").toLowerCase();
              const buf = Buffer.from(match[2], "base64");
              const rawName = (typeof f.name === "string" && f.name.trim()) || "asset.png";
              let ext = extname(rawName).toLowerCase();
              if (!ALL_MEDIA_EXTENSIONS.has(ext)) {
                const mapped = EXT_BY_MIME[mime];
                if (!mapped) {
                  rejected.push(`${rawName}（格式不受支持，${MEDIA_SPEC_HINT}）`);
                  continue;
                }
                ext = mapped;
              }
              const mediaType = inferMediaType(ext);
              const maxBytes = getMaxBytesForMediaType(mediaType);
              if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
                rejected.push(`${f.name || "文件"}（大小不合规）`);
                continue;
              }
              if (mediaType === "video") {
                const codecErr = validateVideoCodecSpec(buf, ext, rawName);
                if (codecErr) {
                  rejected.push(codecErr);
                  continue;
                }
              }
              const { dest } = makeUniqueEnglishAssetDest(mediaType, ext);
              await writeFile(dest, buf);
              registerStoredFile(dest, basename(rawName, extname(rawName)), body.groupId || null);
            }

            store.saveWorkspaceAssetsLibrary(scopeId, lib);
            const enriched = await buildEnrichedLibrary(lib);
            writeJson(res, 200, { ok: true, addedCount: added.length, targetDir: targetAssetDir, rejected, ...enriched });
          } catch (err) {
            writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        writeJson(res, 405, { error: "Method Not Allowed" });
      }
    },
    {
      kind: "exact",
      path: ROUTES.assetUpdate,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const id = typeof body.id === "string" ? body.id.trim() : "";
          if (!id) {
            writeJson(res, 400, { error: "缺少资产 id" });
            return;
          }
          const scopeId =
            (typeof body.workspaceId === "string" && body.workspaceId.trim()) ||
            store.findAssetWorkspaceById(id);
          if (!scopeId) {
            writeJson(res, 404, { error: "未找到该资产" });
            return;
          }
          const lib = store.loadWorkspaceAssetsLibrary(scopeId);
          const idx = lib.items.findIndex((it) => it && it.id === id);
          if (idx === -1) {
            writeJson(res, 404, { error: "未找到该资产" });
            return;
          }
          const cur = lib.items[idx];
          const next = { ...cur, updatedAt: new Date().toISOString() };
          if (typeof body.name === "string" && body.name.trim()) {
            next.name = body.name.trim().slice(0, 60);
          }
          if (typeof body.angle === "string" && body.angle.trim()) {
            next.angle = body.angle.trim().slice(0, 20);
          }
          if (body.groupId !== undefined) {
            next.groupId = body.groupId ? String(body.groupId) : null;
          }
          lib.items[idx] = next;
          store.saveWorkspaceAssetsLibrary(scopeId, lib);
          writeJson(res, 200, { ok: true, item: next });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.assetDelete,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const clearProjectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
          if (clearProjectId && !body.id && !Array.isArray(body.ids)) {
            const result = store.deleteProjectAssets(clearProjectId, body.deleteFiles !== false);
            writeJson(res, 200, { ok: true, ...result });
            return;
          }
          const ids = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
          const removeSet = new Set(ids.filter((x) => typeof x === "string" && x.trim()));
          const explicitWsId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
          const affectedWsIds = new Set();
          if (explicitWsId) {
            affectedWsIds.add(explicitWsId);
          } else {
            for (const aid of removeSet) {
              const wid = store.findAssetWorkspaceById(aid);
              if (wid) affectedWsIds.add(wid);
            }
          }
          let removedCount = 0;
          for (const wid of affectedWsIds) {
            const lib = store.loadWorkspaceAssetsLibrary(wid);
            const wsAssetsDir = store.getWorkspaceAssetsDir(wid);
            for (const it of lib.items) {
              if (it && removeSet.has(it.id)) {
                removedCount += 1;
                if (typeof it.sourcePath === "string" && wsAssetsDir && isPathInside(it.sourcePath, wsAssetsDir)) {
                  try {
                    if (existsSync(it.sourcePath)) await rm(it.sourcePath, { force: true });
                  } catch {}
                }
              }
            }
            lib.items = lib.items.filter((it) => !removeSet.has(it.id));
            store.saveWorkspaceAssetsLibrary(wid, lib);
          }
          writeJson(res, 200, { ok: true, removedCount });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.assetGroupSave,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const rawName = typeof body.name === "string" ? body.name.trim() : "";
          if (!rawName) {
            writeJson(res, 400, { error: "分组名称不能为空" });
            return;
          }
          const now = new Date().toISOString();
          let scopeId =
            (typeof body.workspaceId === "string" && body.workspaceId.trim()) ||
            (typeof body.projectId === "string" && body.projectId.trim()) ||
            "";
          if (!scopeId && typeof body.id === "string" && body.id.trim()) {
            scopeId = store.findGroupWorkspaceById(body.id.trim());
          }
          if (!scopeId && Array.isArray(body.itemIds) && body.itemIds.length > 0) {
            scopeId = store.findAssetWorkspaceById(body.itemIds[0]);
          }
          if (!scopeId) {
            writeJson(res, 400, { error: "缺少工程 workspaceId" });
            return;
          }
          const lib = store.loadWorkspaceAssetsLibrary(scopeId);
          let group;
          if (typeof body.id === "string" && body.id.trim()) {
            const gIdx = lib.groups.findIndex((g) => g && g.id === body.id.trim());
            if (gIdx === -1) {
              writeJson(res, 404, { error: "未找到该分组" });
              return;
            }
            group = { ...lib.groups[gIdx], name: rawName.slice(0, 40), updatedAt: now };
            lib.groups[gIdx] = group;
          } else {
            group = {
              id: `grp_${Date.now()}_${randomUUID().slice(0, 6)}`,
              workspaceId: scopeId,
              projectId: scopeId,
              name: rawName.slice(0, 40),
              createdAt: now,
              updatedAt: now
            };
            lib.groups.unshift(group);
          }
          if (Array.isArray(body.itemIds) && body.itemIds.length > 0) {
            const idSet = new Set(body.itemIds);
            lib.items = lib.items.map((it) => (idSet.has(it.id) ? { ...it, groupId: group.id, updatedAt: now } : it));
          }
          store.saveWorkspaceAssetsLibrary(scopeId, lib);
          writeJson(res, 200, { ok: true, group });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    },
    {
      kind: "exact",
      path: ROUTES.assetGroupDelete,
      auth: "anonymous",
      handler: async (req, res) => {
        if (!guard(req, res, "POST")) return;
        try {
          const body = await readJsonBody(req, 64 * 1024);
          const id = typeof body.id === "string" ? body.id.trim() : "";
          if (!id) {
            writeJson(res, 400, { error: "缺少分组 id" });
            return;
          }
          const scopeId =
            (typeof body.workspaceId === "string" && body.workspaceId.trim()) ||
            store.findGroupWorkspaceById(id);
          if (scopeId) {
            const lib = store.loadWorkspaceAssetsLibrary(scopeId);
            lib.groups = lib.groups.filter((g) => g && g.id !== id);
            lib.items = lib.items.map((it) => (it && it.groupId === id ? { ...it, groupId: null } : it));
            store.saveWorkspaceAssetsLibrary(scopeId, lib);
          }
          writeJson(res, 200, { ok: true, id });
        } catch (err) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    }
  ];

  // Serialize all mutating requests that read-modify-write library.json / project.json / skills.json,
  // so concurrent imports or edits can never overwrite each other (lost-update race).
  const SERIALIZED_ROUTES = new Set([
    ROUTES.assets,
    ROUTES.assetUpdate,
    ROUTES.assetDelete,
    ROUTES.assetGroupSave,
    ROUTES.assetGroupDelete,
    ROUTES.workspaces,
    ROUTES.workspaceRename,
    ROUTES.workspaceDelete,
    ROUTES.skills,
    ROUTES.deleteSkill
  ]);
  let mutationChain = Promise.resolve();
  const withMutationLock = (fn) => {
    const run = mutationChain.then(fn, fn);
    mutationChain = run.catch(() => {});
    return run;
  };
  const wrapRoute = (route) =>
    SERIALIZED_ROUTES.has(route.path)
      ? {
          ...route,
          handler: (req, res) => (req.method === "GET" ? route.handler(req, res) : withMutationLock(() => route.handler(req, res)))
        }
      : route;

  ctx.effect(() => {
    const disposers = routes.map((route) => ctx.webServer.register(wrapRoute(route)));
    return () => {
      disposed = true;
      stopBatchPoller();
      for (const timer of activeTimers.values()) clearTimeout(timer);
      activeTimers.clear();
      for (const dispose of disposers) dispose();
    };
  }, "dsh-sandai-video: routes");
}

export const apply = mountOnce("dsh-sandai-video", applyImpl);
