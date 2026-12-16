function ensureStyleInjected() {
  if (typeof document === "undefined") return;
  if (document.getElementById("dsh-sandai-video-style")) return;
  const el = document.createElement("style");
  el.id = "dsh-sandai-video-style";
  el.textContent = STYLE_TEXT;
  document.head.appendChild(el);
}

async function apiRequest(url, options = {}) {
  const headers = options.body !== undefined ? { "content-type": "application/json" } : {};
  const res = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isExternalFileDrag(e) {
  const types = Array.from(e.dataTransfer?.types || []);
  if (types.includes("application/x-sv-asset") || types.includes("application/x-sv-scene")) {
    return false;
  }
  return types.includes("Files");
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function collectFilesFromEntries(entry, out = [], depth = 0) {
  if (!entry || depth > 6) return out;
  if (entry.isFile) {
    await new Promise((resolve) => {
      entry.file(
        (file) => {
          if (file) out.push(file);
          resolve();
        },
        () => resolve()
      );
    });
    return out;
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const readBatch = () =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries || []),
          () => resolve([])
        );
      });
    while (true) {
      const batch = await readBatch();
      if (!batch || batch.length === 0) break;
      for (const child of batch) {
        await collectFilesFromEntries(child, out, depth + 1);
      }
    }
  }
  return out;
}

async function extractDroppedMediaPayload(dataTransfer, allowedRegex = null) {
  const files = Array.from(dataTransfer?.files || []);
  const hasNativePaths = files.length > 0 && files.some((f) => typeof f.path === "string" && f.path.trim());
  if (hasNativePaths) {
    return files
      .filter((f) => typeof f.path === "string" && f.path.trim())
      .map((f) => ({ name: f.name, sourcePath: f.path }));
  }
  const items = Array.from(dataTransfer?.items || []);
  const collected = [];
  const entries = items
    .map((it) => (typeof it.webkitGetAsEntry === "function" ? it.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (entries.length > 0) {
    for (const entry of entries) {
      await collectFilesFromEntries(entry, collected, 0);
    }
  } else {
    collected.push(...files);
  }
  const payload = [];
  for (const f of collected) {
    if (!f || !f.name) continue;
    if (allowedRegex && !allowedRegex.test(f.name)) continue;
    if (typeof f.path === "string" && f.path.trim()) {
      payload.push({ name: f.name, sourcePath: f.path });
    } else {
      const dataUrl = await readFileAsDataUrl(f);
      payload.push({ name: f.name, dataUrl });
    }
  }
  return payload;
}

function readMediaDuration(file, kind) {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      resolve(null);
      return;
    }
    const el = document.createElement(kind === "video" ? "video" : "audio");
    el.preload = "metadata";
    const objUrl = URL.createObjectURL(file);
    const cleanup = () => {
      try { URL.revokeObjectURL(objUrl); } catch {}
      el.removeAttribute("src");
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 4000);
    el.onloadedmetadata = () => {
      clearTimeout(timer);
      const dur = Number(el.duration);
      cleanup();
      resolve(Number.isFinite(dur) && dur > 0 ? dur : null);
    };
    el.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    el.src = objUrl;
  });
}

function sanitizeMentionLabel(rawName, fallback = "素材") {
  const base = String(rawName || fallback)
    .replace(/\.[^.]+$/, "")
    .replace(/[()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return base || fallback;
}

function VideoPanelIcon({ size = 16 }) {
  return h(
    "svg",
    {
      "data-dsh-panel-entry": PANEL_ID,
      viewBox: "0 0 16 16",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.35",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true"
    },
    h("rect", { x: "1.5", y: "3.5", width: "9.5", height: "9", rx: "1.8" }),
    h("path", { d: "M11 6.7l3.5-2.1v6.8L11 9.3z" })
  );
}
