const PANEL_ID = "sandai-video-studio";
const PANEL_ORDER = 35;
const MAX_REFS = 10;
const MAX_VIDEO_REFS = 5;
const MAX_AUDIO_REFS = 5;
const MIN_DURATION = 4;
const MAX_DURATION = 30;
const MAX_PROMPT_CHARS = 20000;
const MAX_IMAGE_FILE_BYTES = 30_000_000;
const MAX_VIDEO_FILE_BYTES = 200_000_000;
const MAX_AUDIO_FILE_BYTES = 15_000_000;
const MIN_CLIP_DURATION = 2;
const MAX_CLIP_DURATION = 30;
const MAX_TOTAL_VIDEO_DURATION = 30;
const MAX_TOTAL_AUDIO_DURATION = 30;
const ALLOWED_IMAGE_RE = /\.(jpe?g|png|webp|bmp|tiff?|gif|heic|heif)$/i;
const ALLOWED_VIDEO_RE = /\.(mp4|mov)$/i;
const ALLOWED_AUDIO_RE = /\.(wav|mp3)$/i;

const API = {
  config: "api/dsh-sandai-video/config",
  generate: "api/dsh-sandai-video/generate",
  tasks: "api/dsh-sandai-video/tasks",
  cancelTask: "api/dsh-sandai-video/tasks/cancel",
  retryTask: "api/dsh-sandai-video/tasks/retry",
  exportTask: "api/dsh-sandai-video/tasks/export",
  deleteTask: "api/dsh-sandai-video/tasks/delete",
  workspaces: "api/dsh-sandai-video/workspaces",
  workspaceRename: "api/dsh-sandai-video/workspaces/rename",
  workspaceDelete: "api/dsh-sandai-video/workspaces/delete",
  pickFolder: "api/dsh-sandai-video/pick-folder",
  chatModels: "api/dsh-sandai-video/chat/models",
  chat: "api/dsh-sandai-video/chat",
  chatCompress: "api/dsh-sandai-video/chat/compress",
  chatSessions: "api/dsh-sandai-video/chat/sessions",
  chatImages: "api/dsh-sandai-video/chat/images",
  deleteChatImage: "api/dsh-sandai-video/chat/images/delete",
  videoCache: "api/dsh-sandai-video/video-cache",
  videoCacheDelete: "api/dsh-sandai-video/video-cache/delete",
  assets: "api/dsh-sandai-video/assets",
  assetUpdate: "api/dsh-sandai-video/assets/update",
  assetDelete: "api/dsh-sandai-video/assets/delete",
  assetGroupSave: "api/dsh-sandai-video/assets/groups",
  assetGroupDelete: "api/dsh-sandai-video/assets/groups/delete",
  skills: "api/dsh-sandai-video/skills",
  deleteSkill: "api/dsh-sandai-video/skills/delete",
  homeWallpaper: "api/dsh-sandai-video/media?kind=wallpaper&v=2"
};

const CHAT_STORAGE_KEY = "dsh-sandai-video-prompt-chat-v1";
const CHAT_SESSIONS_KEY = "dsh-sandai-video-prompt-sessions-v1";
const CHAT_ACTIVE_SKILLS_KEY = "dsh-sandai-video-active-skills-v1";
const CHAT_MODEL_STORAGE_KEY = "dsh-sandai-video-chat-model-v1";
const CANVAS_PROJECTS_STORAGE_KEY = "dsh-sandai-video-canvas-projects-v1";
const CHAT_CONTEXT_LIMIT = 24;
const CHAT_CONTEXT_TOKEN_BUDGET = 128000;
const CHAT_CONTEXT_AUTO_COMPRESS_RATIO = 0.8;
const CHAT_KEEP_FULL_ASSISTANT_REPLIES = 2;
const CHAT_TOKENS_PER_IMAGE = 1000;
const CHAT_BASE_SYSTEM_TOKENS = 900;
const MAX_CHAT_SESSIONS = 7;
const MAX_CHAT_IMAGES = 6;

const ANGLE_OPTIONS = ["正面", "侧面", "背面", "45°角", "俯视", "细节", "其他"];

const AGENT_MASCOT_RAW_URI = __INLINE_MASCOT_DATA_URI__;
let cachedTransparentMascotUri = null;
let mascotProcessPromise = null;

function processTransparentMascotUri() {
  if (cachedTransparentMascotUri) return Promise.resolve(cachedTransparentMascotUri);
  if (mascotProcessPromise) return mascotProcessPromise;
  mascotProcessPromise = new Promise((resolve) => {
    if (typeof document === "undefined" || typeof Image === "undefined") {
      resolve(AGENT_MASCOT_RAW_URI);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx2d = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx2d) {
          resolve(AGENT_MASCOT_RAW_URI);
          return;
        }
        ctx2d.drawImage(img, 0, 0, size, size);
        const imageData = ctx2d.getImageData(0, 0, size, size);
        const data = imageData.data;
        const visited = new Uint8Array(size * size);
        const queue = new Int32Array(size * size);
        let head = 0;
        let tail = 0;

        const isNearWhite = (idx) => {
          const o = idx * 4;
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          const minC = Math.min(r, g, b);
          const maxC = Math.max(r, g, b);
          return minC >= 232 && (maxC - minC) <= 22;
        };

        const enqueue = (x, y) => {
          if (x < 0 || x >= size || y < 0 || y >= size) return;
          const idx = y * size + x;
          if (visited[idx]) return;
          if (!isNearWhite(idx)) return;
          visited[idx] = 1;
          queue[tail++] = idx;
        };

        for (let x = 0; x < size; x += 1) {
          enqueue(x, 0);
          enqueue(x, size - 1);
        }
        for (let y = 0; y < size; y += 1) {
          enqueue(0, y);
          enqueue(size - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          data[idx * 4 + 3] = 0;
          const x = idx % size;
          const y = (idx - x) / size;
          enqueue(x + 1, y);
          enqueue(x - 1, y);
          enqueue(x, y + 1);
          enqueue(x, y - 1);
        }

        // Smooth 1px anti-alias feather on pixels bordering the removed background
        for (let y = 1; y < size - 1; y += 1) {
          for (let x = 1; x < size - 1; x += 1) {
            const idx = y * size + x;
            if (visited[idx]) continue;
            const touchesBg =
              visited[idx - 1] || visited[idx + 1] || visited[idx - size] || visited[idx + size];
            if (touchesBg) {
              const o = idx * 4;
              const lum = (data[o] + data[o + 1] + data[o + 2]) / 3;
              if (lum > 215) {
                data[o + 3] = Math.max(0, Math.round(((250 - lum) / 35) * 255));
              }
            }
          }
        }

        ctx2d.putImageData(imageData, 0, 0);
        cachedTransparentMascotUri = canvas.toDataURL("image/png");
        resolve(cachedTransparentMascotUri);
      } catch {
        resolve(AGENT_MASCOT_RAW_URI);
      }
    };
    img.onerror = () => resolve(AGENT_MASCOT_RAW_URI);
    img.src = AGENT_MASCOT_RAW_URI;
  });
  return mascotProcessPromise;
}

function useAgentMascotSrc() {
  const [src, setSrc] = useState(() => cachedTransparentMascotUri || AGENT_MASCOT_RAW_URI);
  useEffect(() => {
    let alive = true;
    processTransparentMascotUri().then((uri) => {
      if (alive && uri) setSrc(uri);
    });
    return () => {
      alive = false;
    };
  }, []);
  return src;
}

const STATUS_META = {
  waiting: { label: "本地排队中", color: "#94a3b8", active: true },
  uploading: { label: "上传素材中", color: "#60a5fa", active: true },
  queued: { label: "排队中", color: "#fbbf24", active: true },
  batch_queued: { label: "离线排队中", color: "#c084fc", active: true },
  batch_paused: { label: "离线已暂停", color: "#fbbf24", active: true },
  processing: { label: "生成中", color: "#a78bfa", active: true },
  downloading: { label: "下载成片中", color: "#38bdf8", active: true },
  succeeded: { label: "已完成", color: "#34d399", active: false },
  failed: { label: "失败", color: "#f87171", active: false },
  canceled: { label: "已取消", color: "#9ca3af", active: false }
};

function isTaskInProgress(task) {
  if (!task || !task.status) return false;
  const s = String(task.status).toLowerCase();
  return s !== "succeeded" && s !== "failed" && s !== "canceled" && s !== "cancelled";
}

function isProjectInputInsufficient(proj) {
  const cleanPrompt = String(proj?.prompt || "").trim();
  const hasText = cleanPrompt.length > 0;
  const totalImages = (proj?.selectedScenePaths?.length || 0) + (proj?.productImages?.length || 0);
  const totalVideos = proj?.referenceVideos?.length || 0;
  const totalAudios = proj?.referenceAudios?.length || 0;
  const totalAllMedia = totalImages + totalVideos + totalAudios;
  if (!hasText && totalAllMedia === 0) return true;
  if (!hasText && totalImages === 1 && totalVideos === 0 && totalAudios === 0) return true;
  return false;
}

const MAX_CANVAS_PROJECTS = 20;
const DEFAULT_OFFLINE_WINDOW_HOURS = 2;
const OFFLINE_WINDOW_OPTIONS = [1, 2, 4, 6, 12, 24, 48, 72, 168];
const NODE_SPACING_X = 760;

function sortSkillsList(list) {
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
