function DrawerCollapseArrowIcon() {
  return h(
    "svg",
    {
      width: 15,
      height: 15,
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round"
    },
    h("polyline", { points: "11 3.5 6.5 8 11 12.5" }),
    h("polyline", { points: "6.5 3.5 2 8 6.5 12.5" })
  );
}

function AgentMascotAvatar({ className = "sv-agent-orb" }) {
  const src = useAgentMascotSrc();
  return h(
    "span",
    { className },
    h("span", { className: "sv-agent-mascot-shadow" }),
    h("span", { className: "sv-agent-mascot-sparkle s1" }),
    h("span", { className: "sv-agent-mascot-sparkle s2" }),
    h("img", {
      className: "sv-agent-mascot-img",
      src,
      alt: "创作 Agent 小助手",
      draggable: false
    })
  );
}

function localizeErrorMessage(raw) {
  const msg = String(raw instanceof Error ? raw.message : raw || "").trim();
  if (!msg) return "";
  if (/insufficient[\s_-]*balance|insufficient[\s_-]*quota|quota[\s_-]*exceeded|out of credits|credit balance|billing/i.test(msg)) {
    return "账户余额或额度不足，请充值或切换其他可用模型。";
  }
  if (/invalid[\s_-]*api[\s_-]*key|unauthorized|authentication[\s_-]*failed|\b401\b/i.test(msg)) {
    return "API 密钥无效或未授权，请检查设置中的密钥配置。";
  }
  if (/forbidden|access[\s_-]*denied|permission[\s_-]*denied|\b403\b/i.test(msg)) {
    return "没有访问权限，请检查当前 API 密钥的权限设置。";
  }
  if (/rate[\s_-]*limit|too many requests|\b429\b/i.test(msg)) {
    return "请求过于频繁，已触发限流，请稍后再试。";
  }
  if (/timeout|timed out|aborted|aborterror|etimedout/i.test(msg)) {
    return "请求超时，请检查网络连接后重试。";
  }
  if (/failed to fetch|networkerror|network error|econnrefused|enotfound|econnreset|socket hang up/i.test(msg)) {
    return "网络连接失败，请检查网络或代理设置后重试。";
  }
  if (/payload too large|entity too large|request too large|\b413\b/i.test(msg)) {
    return "上传内容体积过大，请减少图片数量或压缩文件后重试。";
  }
  if (/context[\s_-]*length|maximum context|too many tokens|token limit/i.test(msg)) {
    return "对话上下文过长，请新开会话或精简输入内容后重试。";
  }
  if (/model[\s_-]*not[\s_-]*found|invalid[\s_-]*model|unsupported[\s_-]*model/i.test(msg)) {
    return "当前选择的模型不可用，请切换其他对话模型。";
  }
  if (/internal server error|bad gateway|service unavailable|gateway timeout|\b50[0234]\b/i.test(msg)) {
    return "服务端暂时不可用，请稍后重试。";
  }
  if (/not found|\b404\b/i.test(msg) && !/[\u4e00-\u9fa5]/.test(msg)) {
    return "请求的接口或资源不存在，请尝试重启 DeepSeek Harness。";
  }
  if (/bad request|\b400\b/i.test(msg) && !/[\u4e00-\u9fa5]/.test(msg)) {
    return "请求参数有误，请检查输入内容后重试。";
  }
  if (!/[\u4e00-\u9fa5]/.test(msg)) {
    return `请求失败，请稍后重试（${msg}）`;
  }
  return msg;
}

function AutoFadeErrorBanner({ message, onClear, style }) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!message) {
      setFading(false);
      return;
    }
    setFading(false);
    const fadeTimer = setTimeout(() => setFading(true), 4550);
    const clearTimer = setTimeout(() => {
      setFading(false);
      if (onClear) onClear();
    }, 5000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(clearTimer);
    };
  }, [message]);

  if (!message) return null;
  return h(
    "div",
    { className: `sv-error ${fading ? "fading" : ""}`, style },
    localizeErrorMessage(message)
  );
}

const MAJOR_PROMPT_CATEGORIES =
  "(?:场景设定|背景场景|环境场景|场景|主体描述|产品主体|主体|人物|角色|光线与氛围|光影效果|光线|光影|灯光|具体镜头|镜头语言|镜头设计|镜头|运镜方式|运镜|分镜脚本|分镜|画面描述|画面风格|画面|构图与色彩|构图|色彩风格|色彩|色调|材质质感|质感|材质|视觉风格|风格|氛围|细节|动作|动态|节奏|音效|声音|配乐|台词|旁白|时间轴)";

function formatStructuredPrompt(rawText) {
  let text = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  // Ensure major category headings that follow sentence punctuation inline start a new paragraph
  const inlineCatRe = new RegExp(
    `([。！？；.!?;])\\s*((?:(?:\\d+[.、]|[-*•])\\s*)?(?:【${MAJOR_PROMPT_CATEGORIES}】\\s*[：:]?|(?:\\*\\*|#{1,4}\\s*)?${MAJOR_PROMPT_CATEGORIES}(?:\\*\\*)?\\s*[：:]))`,
    "g"
  );
  text = text.replace(inlineCatRe, "$1\n\n$2");

  // Ensure major category headings at the start of a line have a blank line before them
  const lineCatRe = new RegExp(
    `^\\s*(?:(?:\\d+[.、]|[-*•])\\s*)?(?:【${MAJOR_PROMPT_CATEGORIES}】|#{1,4}\\s*${MAJOR_PROMPT_CATEGORIES}(?:\\s|$|[：:])|\\*\\*${MAJOR_PROMPT_CATEGORIES}\\*\\*|(?:\\*\\*)?${MAJOR_PROMPT_CATEGORIES}(?:\\*\\*)?\\s*[：:])`
  );
  const lines = text.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      out.push(line);
      continue;
    }
    const isMajorHeading = lineCatRe.test(line);
    if (isMajorHeading && out.length > 0) {
      const prev = out[out.length - 1];
      if (prev.trim() !== "" && !/^\s*```/.test(prev)) {
        out.push("");
      }
    }
    out.push(line);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function extractPromptFromReply(reply) {
  const text = String(reply || "").trim();
  const blocks = [];
  const fenceRe = /```(?:prompt|text|markdown)?\s*\r?\n([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRe.exec(text)) !== null) {
    const inner = String(m[1] || "").trim();
    if (inner) blocks.push(inner);
  }
  if (blocks.length > 0) {
    return formatStructuredPrompt(blocks.join("\n\n"));
  }
  // Handle unclosed opening fence (e.g. if a model omitted the closing ```)
  const unclosed = /^```(?:prompt|text|markdown)?\s*\r?\n([\s\S]+)$/i.exec(text);
  if (unclosed && unclosed[1].trim()) {
    return formatStructuredPrompt(unclosed[1].trim());
  }
  return formatStructuredPrompt(text);
}

function loadSavedChatMessages() {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-40) : [];
  } catch {
    return [];
  }
}

function loadActiveSkillIds() {
  try {
    const raw = localStorage.getItem(CHAT_ACTIVE_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}
