function createEmptySession(title = "新会话") {
  const now = Date.now();
  return {
    id: `sess_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

function getNextEmptySessionTitle(existingSessions) {
  const used = new Set();
  for (const s of existingSessions || []) {
    const m = /^新会话\s*(\d+)$/.exec(String(s?.title || "").trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n > 0) used.add(n);
    }
  }
  let next = 1;
  while (used.has(next)) next += 1;
  return `新会话 ${next}`;
}

function resolveUniqueSessionTitle(baseTitle, existingSessions, selfId) {
  const base = String(baseTitle || "").trim() || "新会话";
  const otherTitles = new Set(
    (existingSessions || [])
      .filter((s) => s && s.id !== selfId)
      .map((s) => String(s.title || "").trim())
  );
  if (!otherTitles.has(base)) return base;
  let n = 2;
  while (otherTitles.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

function deriveSessionTitle(messages, fallback = "新会话") {
  const firstUser = (messages || []).find((m) => m && m.role === "user" && typeof m.text === "string" && m.text.trim());
  if (!firstUser) return fallback;
  const clean = firstUser.text.replace(/\s+/g, " ").trim();
  return clean.length > 32 ? `${clean.slice(0, 32)}…` : clean;
}

function getWorkspaceChatSessionsKey(workspaceId) {
  const wid = typeof workspaceId === "string" ? workspaceId.trim() : "";
  return wid ? `${CHAT_SESSIONS_KEY}:${wid}` : CHAT_SESSIONS_KEY;
}

function normalizeLoadedSessions(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  return rawList.slice(0, MAX_CHAT_SESSIONS).map((s, idx) => ({
    id: s.id || `sess_${Math.random().toString(36).slice(2, 8)}`,
    title: s.title || deriveSessionTitle(s.messages),
    customTitle: Boolean(s.customTitle),
    createdAt: Number(s.createdAt) || Number(s.updatedAt) || (Date.now() - idx * 1000),
    updatedAt: Number(s.updatedAt) || Date.now(),
    messages: Array.isArray(s.messages) ? s.messages.slice(-80) : []
  }));
}

function loadLegacyLocalSessions(workspaceId = "") {
  const storageKey = getWorkspaceChatSessionsKey(workspaceId);
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      const list = normalizeLoadedSessions(parsed);
      if (list.length > 0) return list;
    }
  } catch {}
  return [];
}

function loadInitialSessions(workspaceId = "") {
  const fromLocal = loadLegacyLocalSessions(workspaceId);
  if (fromLocal.length > 0) return fromLocal;
  if (!workspaceId) {
    // Migrate legacy single-session history if present
    const legacy = loadSavedChatMessages();
    if (legacy.length > 0) {
      return [
        {
          id: `sess_legacy_${Date.now().toString(36)}`,
          title: deriveSessionTitle(legacy, "历史会话"),
          updatedAt: Date.now(),
          messages: legacy
        }
      ];
    }
  }
  return [createEmptySession("新会话 1")];
}

function compactMessagesForStorage(messages) {
  return (messages || []).slice(-80).map((m) => ({
    ...m,
    images: Array.isArray(m.images)
      ? m.images.map((im) => ({
          name: im.name,
          previewUrl: im.existingPath ? im.previewUrl : undefined,
          existingPath: im.existingPath
        }))
      : undefined
  }));
}

function formatShortChars(count) {
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`;
  return String(count);
}

function estimateTextTokens(text) {
  const s = String(text || "");
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk * 0.72 + other * 0.28);
}

function foldAssistantTextForModel(text) {
  const raw = String(text || "").trim();
  if (!raw) return raw;
  const hasFence = /```/.test(raw);
  if (raw.length <= 260 && !hasFence) return raw;
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^```/.test(l));
  const sceneLine = lines.find((l) => /^(?:场景|主体|镜头|画风|画面)[:：]/.test(l));
  const lead = (sceneLine || lines[0] || raw).replace(/\s+/g, " ").trim();
  const preview = lead.length > 90 ? `${lead.slice(0, 90)}…` : lead;
  return `${preview}\n[早期版本长提示词已自动折叠以节省上下文，具体设定以最新一版或视频设定卡为准]`;
}

function prepareMessagesForModel(msgList) {
  const list = Array.isArray(msgList) ? msgList : [];
  const windowed = list.slice(-CHAT_CONTEXT_LIMIT);
  const assistantIndices = [];
  for (let i = 0; i < windowed.length; i += 1) {
    const m = windowed[i];
    if (m && m.role === "assistant" && !m.isSummary) {
      assistantIndices.push(i);
    }
  }
  const keepFullSet = new Set(assistantIndices.slice(-CHAT_KEEP_FULL_ASSISTANT_REPLIES));
  let foldedCount = 0;
  const prepared = windowed.map((m, idx) => {
    if (!m) return m;
    if (m.role === "assistant" && !m.isSummary && !keepFullSet.has(idx)) {
      const folded = foldAssistantTextForModel(m.text);
      if (folded !== String(m.text || "").trim()) {
        foldedCount += 1;
        return { ...m, text: folded };
      }
    }
    return m;
  });
  return {
    prepared,
    foldedCount,
    truncatedCount: Math.max(0, list.length - CHAT_CONTEXT_LIMIT)
  };
}

function computeContextMetrics(msgList, activeSkillsList, pendingImagesCount = 0) {
  const { prepared, foldedCount, truncatedCount } = prepareMessagesForModel(msgList);
  const sentMsgCount = prepared.length;
  const skillsArr = Array.isArray(activeSkillsList) ? activeSkillsList : [];
  const skillChars = skillsArr.reduce((sum, s) => sum + String(s?.content || "").length, 0);
  const skillTokens = skillsArr.reduce((sum, s) => sum + estimateTextTokens(s?.content || ""), 0);
  const msgChars = prepared.reduce((sum, m) => sum + String(m?.text || "").length, 0);
  const msgTokens = prepared.reduce((sum, m) => sum + estimateTextTokens(m?.text || ""), 0);
  const activeImageCount =
    prepared
      .filter((m) => m && m.role === "user" && Array.isArray(m.images) && m.images.some((im) => im.dataUrl || im.existingPath))
      .slice(-2)
      .reduce((sum, m) => sum + m.images.filter((im) => im.dataUrl || im.existingPath).length, 0) +
    Math.max(0, Number(pendingImagesCount) || 0);
  const imageTokens = activeImageCount * CHAT_TOKENS_PER_IMAGE;
  const hasAnyContent = sentMsgCount > 0 || skillsArr.length > 0 || activeImageCount > 0;
  const fixedTokens = hasAnyContent ? CHAT_BASE_SYSTEM_TOKENS + skillTokens : 0;
  const conversationTokens = msgTokens + imageTokens;
  const totalTokens = hasAnyContent ? fixedTokens + conversationTokens : 0;
  const availableForConversation = Math.max(8000, CHAT_CONTEXT_TOKEN_BUDGET - fixedTokens);
  const conversationRatio = conversationTokens / availableForConversation;
  const shouldAutoCompress = conversationRatio >= CHAT_CONTEXT_AUTO_COMPRESS_RATIO;
  const percent = Math.min(100, Math.round((totalTokens / CHAT_CONTEXT_TOKEN_BUDGET) * 100));
  const level =
    shouldAutoCompress || percent >= Math.round(CHAT_CONTEXT_AUTO_COMPRESS_RATIO * 100)
      ? "danger"
      : percent >= 60
        ? "warn"
        : "ok";
  return {
    prepared,
    sentMsgCount,
    truncatedCount,
    foldedCount,
    totalChars: msgChars + skillChars,
    totalTokens,
    skillTokens,
    conversationTokens,
    availableForConversation,
    shouldAutoCompress,
    activeImageCount,
    percent,
    level
  };
}

function buildChatMentionItems(images = []) {
  return (images || []).map((im, idx) => {
    const imgSeq = idx + 1;
    const cleanName = sanitizeMentionLabel(im?.name, `图片${imgSeq}`);
    return {
      id: im?.id || `chat_img_${idx}`,
      kind: "image",
      badge: `Image${imgSeq}`,
      label: cleanName,
      sublabel: `对话参考图 ${imgSeq} · @Image${imgSeq}`,
      thumbUrl: im?.previewUrl || im?.dataUrl || "",
      insertText: `@Image${imgSeq}(${cleanName}) `,
      searchText: `image${imgSeq} 图片${imgSeq} 图${imgSeq} ${imgSeq} ${cleanName}`.toLowerCase()
    };
  });
}

function renderInlineMentionText(text, images = []) {
  const str = String(text || "");
  if (!str) return null;
  const imgList = Array.isArray(images) ? images : [];
  if (imgList.length === 0 || !/@(?:Image|图片|图)\d+/i.test(str)) {
    return str;
  }
  const nodes = [];
  const re = /@(?:Image|图片|图)(\d+)(?:\((?:[^()]|\([^()]*\))*\))?/gi;
  let lastIndex = 0;
  let match;
  let keyIdx = 0;
  while ((match = re.exec(str)) !== null) {
    const start = match.index;
    const full = match[0];
    const idx = Number(match[1]);
    if (start > lastIndex) {
      nodes.push(str.slice(lastIndex, start));
    }
    const matched = Number.isInteger(idx) && idx >= 1 ? imgList[idx - 1] : null;
    const thumbUrl = matched ? (matched.previewUrl || matched.dataUrl || "") : "";
    if (thumbUrl) {
      nodes.push(
        h(
          "span",
          {
            key: `m_${keyIdx++}_${idx}`,
            className: "sv-inline-ref-pill in-editor",
            onMouseEnter: (e) => showGlobalRefPreview(e.currentTarget, thumbUrl),
            onMouseLeave: () => hideGlobalRefPreview()
          },
          h("img", { className: "sv-inline-ref-img", src: thumbUrl, alt: `图片 ${idx}` }),
          h("span", { className: "sv-inline-ref-text" }, `图片 ${idx}`)
        )
      );
    } else {
      nodes.push(full);
    }
    lastIndex = start + full.length;
  }
  if (lastIndex < str.length) {
    nodes.push(str.slice(lastIndex));
  }
  return nodes;
}

function PromptChatDrawer({
  workspaceId = "",
  hidden = false,
  closing = false,
  onClose,
  onSendingChange,
  onApplyPrompt,
  onImportImagesToProject,
  onOpenPromptEditor,
  onOpenSkillEditor,
  syncedChatDraft,
  activeNodeLabel = "视频工程 1",
  projects = [],
  activeProjectId = "",
  onSelectProject
}) {
  const [models, setModels] = useState([]);
  const [selectedModelKey, setSelectedModelKey] = useState(() => {
    try {
      return localStorage.getItem(CHAT_MODEL_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [llmAvailable, setLlmAvailable] = useState(true);
  const [skills, setSkills] = useState([]);
  const [activeSkillIds, setActiveSkillIds] = useState(loadActiveSkillIds);
  const [showSkillModal, setShowSkillModal] = useState(false);
  const [sessions, setSessions] = useState(() => loadInitialSessions(workspaceId));
  const [activeSessionId, setActiveSessionId] = useState(() => loadInitialSessions(workspaceId)[0]?.id || "");
  const [pendingImages, setPendingImages] = useState([]);
  const [draggingChat, setDraggingChat] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingReply, setStreamingReply] = useState(null);
  const chatAbortRef = useRef(null);

  const stopGeneration = useCallback(() => {
    if (chatAbortRef.current) {
      try {
        chatAbortRef.current.abort();
      } catch {}
    }
  }, []);

  useEffect(() => {
    return () => {
      if (chatAbortRef.current) {
        try {
          chatAbortRef.current.abort();
        } catch {}
        chatAbortRef.current = null;
      }
    };
  }, []);
  const [compressing, setCompressing] = useState(false);
  useEffect(() => {
    if (typeof onSendingChange === "function") onSendingChange(sending);
  }, [sending, onSendingChange]);
  const [chatErr, setChatErr] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [slashMenu, setSlashMenu] = useState(null);
  const [sessionDropdownOpen, setSessionDropdownOpen] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState(null);
  const [renamingSessionTitle, setRenamingSessionTitle] = useState("");
  const [msgContextMenu, setMsgContextMenu] = useState(null);
  const [expandedSummaryIds, setExpandedSummaryIds] = useState({});
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [editingImages, setEditingImages] = useState([]);
  const listEndRef = useRef(null);
  const chatImageInputRef = useRef(null);
  const editImageInputRef = useRef(null);
  const agentTextareaRef = useRef(null);
  const editTextareaRef = useRef(null);
  const sessionDropdownRef = useRef(null);

  useEffect(() => {
    if (!sessionDropdownOpen) return;
    const handleDown = (e) => {
      if (sessionDropdownRef.current && !sessionDropdownRef.current.contains(e.target)) {
        setSessionDropdownOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setSessionDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [sessionDropdownOpen]);

  const startRenamingSession = (sess, e = null) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!sess || sending) return;
    setRenamingSessionId(sess.id);
    setRenamingSessionTitle(sess.title || "");
  };

  const commitRenameSession = (sessId, rawTitle) => {
    setRenamingSessionId(null);
    const clean = String(rawTitle || "").trim();
    if (!clean) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === sessId ? { ...s, title: clean, customTitle: true, updatedAt: Date.now() } : s))
    );
  };

  useEffect(() => {
    if (!msgContextMenu) return;
    const closeMenu = () => setMsgContextMenu(null);
    const handleKey = (e) => {
      if (e.key === "Escape") setMsgContextMenu(null);
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("contextmenu", closeMenu, true);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("contextmenu", closeMenu, true);
      window.removeEventListener("keydown", handleKey);
    };
  }, [msgContextMenu]);

  const openMsgContextMenu = (e, msg, msgIdx) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, Math.max(12, window.innerWidth - 200));
    const y = Math.min(e.clientY, Math.max(12, window.innerHeight - 135));
    setMsgContextMenu({ x, y, msg, msgIdx });
  };

  const deleteChatMessage = (msgId) => {
    if (sending) return;
    if (editingMsgId === msgId) cancelEditingUserMessage();
    updateSessionMessages(currentSession.id, (prev) => prev.filter((m) => m.id !== msgId));
    setMsgContextMenu(null);
  };

  const deleteChatMessagesFrom = (msgIdx) => {
    if (sending) return;
    cancelEditingUserMessage();
    updateSessionMessages(currentSession.id, (prev) => prev.slice(0, msgIdx));
    setMsgContextMenu(null);
  };

  useEffect(() => {
    const el = agentTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  useEffect(() => {
    if (syncedChatDraft && typeof syncedChatDraft.text === "string") {
      const text = syncedChatDraft.text.trim();
      if (!text) return;
      setInput((prev) =>
        syncedChatDraft.mode === "append" && prev.trim()
          ? `${prev.trim()}\n${text}`
          : text
      );
      setTimeout(() => {
        const el = agentTextareaRef.current;
        if (el) {
          el.focus();
          el.scrollTop = el.scrollHeight;
        }
      }, 20);
    }
  }, [syncedChatDraft]);

  const quoteUserMessageToChat = (rawText) => {
    const clean = String(rawText || "").trim();
    if (!clean) return;
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
    setTimeout(() => {
      const el = agentTextareaRef.current;
      if (el) {
        el.focus();
        el.scrollTop = el.scrollHeight;
      }
    }, 20);
  };

  const slashCandidates = useMemo(() => {
    if (!slashMenu) return [];
    const q = String(slashMenu.query || "").trim().toLowerCase();
    return skills.filter((sk) => {
      if (!q) return true;
      return (
        String(sk.name || "").toLowerCase().includes(q) ||
        String(sk.description || "").toLowerCase().includes(q)
      );
    });
  }, [slashMenu, skills]);

  const updateSlashMenu = (val, cursorPos) => {
    const pos = typeof cursorPos === "number" ? cursorPos : val.length;
    const before = val.slice(0, pos);
    const m = /(?:^|\s)(\/([^\s/]*))$/.exec(before);
    if (!m) {
      setSlashMenu(null);
      return;
    }
    const token = m[1];
    const query = m[2] || "";
    const start = pos - token.length;
    setSlashMenu((prev) => ({
      start,
      end: pos,
      query,
      activeIndex: prev && prev.query === query ? prev.activeIndex : 0
    }));
  };

  const applySlashSkill = (sk) => {
    if (!sk || !slashMenu) return;
    setActiveSkillIds((prev) => (prev.includes(sk.id) ? prev : [...prev, sk.id]));
    touchSkillsUsed([sk.id]);
    const insertion = `/${sk.name} `;
    const nextVal = input.slice(0, slashMenu.start) + insertion + input.slice(slashMenu.end);
    const nextPos = slashMenu.start + insertion.length;
    setInput(nextVal);
    setSlashMenu(null);
    setTimeout(() => {
      const el = agentTextareaRef.current;
      if (el) {
        el.focus();
        try { el.setSelectionRange(nextPos, nextPos); } catch {}
      }
    }, 0);
  };

  const quoteImageToChat = (im) => {
    if (!im || (!im.dataUrl && !im.existingPath)) {
      setChatErr("该历史图片未保留原图数据，请重新拖入或上传。");
      return;
    }
    setChatErr("");
    setPendingImages((prev) => {
      if (prev.length >= MAX_CHAT_IMAGES) return prev;
      return [
        ...prev,
        {
          id: `quote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: im.name || "引用图片.png",
          dataUrl: im.dataUrl,
          existingPath: im.existingPath,
          previewUrl: im.previewUrl || im.dataUrl
        }
      ];
    });
  };

  const currentSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) || sessions[0] || createEmptySession("新会话 1");
  }, [sessions, activeSessionId]);
  const messages = currentSession.messages || [];

  const updateSessionMessages = useCallback((sessionId, updater) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextMsgs = typeof updater === "function" ? updater(s.messages || []) : updater;
        let nextTitle = s.title;
        if (!s.customTitle && nextMsgs.length > 0) {
          const base = deriveSessionTitle(nextMsgs, "");
          if (base) {
            const cur = String(s.title || "").trim();
            const alreadyDerived = cur === base || (cur.startsWith(`${base} `) && /^\d+$/.test(cur.slice(base.length + 1)));
            if (!alreadyDerived) {
              nextTitle = resolveUniqueSessionTitle(base, prev, s.id);
            }
          }
        }
        return {
          ...s,
          messages: nextMsgs,
          title: nextTitle,
          updatedAt: Date.now()
        };
      })
    );
  }, []);

  const [confirmReplaceOldestSession, setConfirmReplaceOldestSession] = useState(null);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(null);

  const findOldestSession = (list) => {
    if (!Array.isArray(list) || list.length === 0) return null;
    let oldest = list[list.length - 1];
    let oldestTs = Number(oldest.createdAt || oldest.updatedAt || 0);
    for (let i = list.length - 2; i >= 0; i -= 1) {
      const cand = list[i];
      const ts = Number(cand.createdAt || cand.updatedAt || 0);
      if (ts < oldestTs) {
        oldest = cand;
        oldestTs = ts;
      }
    }
    return oldest;
  };

  const createFreshSessionWithList = (baseList) => {
    const fresh = createEmptySession(getNextEmptySessionTitle(baseList));
    setSessions([fresh, ...baseList].slice(0, MAX_CHAT_SESSIONS));
    setActiveSessionId(fresh.id);
    setEditingMsgId(null);
    setEditingText("");
    setEditingImages([]);
    setPendingImages([]);
    setInput("");
    setChatErr("");
  };

  const handleCreateNewSession = () => {
    if (sending) return;
    if (sessions.length >= MAX_CHAT_SESSIONS) {
      const oldest = findOldestSession(sessions);
      setConfirmReplaceOldestSession(oldest || sessions[sessions.length - 1]);
      return;
    }
    createFreshSessionWithList(sessions);
  };

  const handleConfirmReplaceOldestSession = () => {
    if (sending) return;
    const target = confirmReplaceOldestSession || findOldestSession(sessions);
    const remaining = target ? sessions.filter((s) => s.id !== target.id) : sessions.slice(0, MAX_CHAT_SESSIONS - 1);
    setConfirmReplaceOldestSession(null);
    createFreshSessionWithList(remaining);
  };

  const cleanupUnreferencedAgentCache = useCallback((candidatePaths, nextSessions, nextPending, nextEditing) => {
    const raw = (Array.isArray(candidatePaths) ? candidatePaths : [])
      .map((p) => (typeof p === "string" ? p.trim() : ""))
      .filter((p) => p && /[\\/](agent_chat|agent_cache)[\\/]/i.test(p));
    if (raw.length === 0) return;
    const activeRefs = new Set();
    const collect = (imgs) => {
      for (const im of Array.isArray(imgs) ? imgs : []) {
        const p = typeof im?.existingPath === "string" ? im.existingPath.trim() : "";
        if (p) activeRefs.add(p.toLowerCase());
      }
    };
    for (const s of Array.isArray(nextSessions) ? nextSessions : []) {
      for (const m of Array.isArray(s?.messages) ? s.messages : []) {
        collect(m?.images);
      }
    }
    collect(nextPending);
    collect(nextEditing);
    const toDelete = Array.from(new Set(raw.filter((p) => !activeRefs.has(p.toLowerCase()))));
    if (toDelete.length === 0) return;
    apiRequest(API.deleteChatImage, {
      method: "POST",
      body: { workspaceId, paths: toDelete }
    }).catch(() => {});
  }, [workspaceId]);

  const performDeleteCurrentSession = () => {
    const candidatePaths = [];
    for (const m of currentSession.messages || []) {
      for (const im of Array.isArray(m?.images) ? m.images : []) {
        if (im?.existingPath) candidatePaths.push(im.existingPath);
      }
    }
    for (const im of pendingImages) {
      if (im?.existingPath) candidatePaths.push(im.existingPath);
    }
    for (const im of editingImages) {
      if (im?.existingPath) candidatePaths.push(im.existingPath);
    }
    setConfirmDeleteSession(null);
    setEditingMsgId(null);
    setEditingText("");
    setEditingImages([]);
    if (sessions.length <= 1) {
      const fresh = createEmptySession("新会话 1");
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
      setPendingImages([]);
      setInput("");
      setChatErr("");
      cleanupUnreferencedAgentCache(candidatePaths, [fresh], [], []);
      return;
    }
    const remaining = sessions.filter((s) => s.id !== currentSession.id);
    setSessions(remaining);
    setActiveSessionId(remaining[0].id);
    setPendingImages([]);
    setInput("");
    setChatErr("");
    cleanupUnreferencedAgentCache(candidatePaths, remaining, [], []);
  };

  const handleDeleteCurrentSession = () => {
    if (sending) return;
    const hasContent =
      (currentSession.messages || []).length > 0 ||
      input.trim().length > 0 ||
      pendingImages.length > 0;
    if (hasContent) {
      setConfirmDeleteSession(currentSession);
      return;
    }
    performDeleteCurrentSession();
  };

  useEffect(() => {
    if (!selectedModelKey) return;
    try {
      localStorage.setItem(CHAT_MODEL_STORAGE_KEY, selectedModelKey);
    } catch {}
  }, [selectedModelKey]);

  useEffect(() => {
    apiRequest(API.chatModels)
      .then((data) => {
        setLlmAvailable(data?.available !== false);
        const list = Array.isArray(data?.models) ? data.models : [];
        setModels(list);
        let saved = "";
        try {
          saved = localStorage.getItem(CHAT_MODEL_STORAGE_KEY) || "";
        } catch {}
        if (saved && list.some((m) => `${m.provider}::${m.model}` === saved)) {
          setSelectedModelKey(saved);
        } else if (data?.defaultRoute?.provider && data?.defaultRoute?.model) {
          setSelectedModelKey(`${data.defaultRoute.provider}::${data.defaultRoute.model}`);
        } else if (list.length > 0) {
          setSelectedModelKey(`${list[0].provider}::${list[0].model}`);
        }
      })
      .catch((e) => setChatErr(e instanceof Error ? e.message : String(e)));

    apiRequest(API.skills)
      .then((data) => {
        const list = sortSkillsList(Array.isArray(data?.skills) ? data.skills : []);
        setSkills(list);
      })
      .catch(() => {});
  }, []);

  const sessionsHydratedRef = useRef(!workspaceId);
  const sessionsSaveTimerRef = useRef(null);
  const pendingSessionsPayloadRef = useRef(null);

  useEffect(() => {
    if (!workspaceId) {
      sessionsHydratedRef.current = true;
      return;
    }
    let cancelled = false;
    sessionsHydratedRef.current = false;
    apiRequest(`${API.chatSessions}?workspaceId=${encodeURIComponent(workspaceId)}`)
      .then((data) => {
        if (cancelled) return;
        const diskSessions = normalizeLoadedSessions(data?.sessions);
        if (diskSessions.length > 0) {
          setSessions(diskSessions);
          const nextActive =
            data?.activeSessionId && diskSessions.some((s) => s.id === data.activeSessionId)
              ? data.activeSessionId
              : diskSessions[0].id;
          setActiveSessionId(nextActive);
          try {
            localStorage.removeItem(getWorkspaceChatSessionsKey(workspaceId));
          } catch {}
          sessionsHydratedRef.current = true;
          return;
        }
        // One-time seamless migration from legacy localStorage if present
        const legacyLocal = loadLegacyLocalSessions(workspaceId);
        const hasLegacyContent = legacyLocal.some((s) => (s.messages || []).length > 0);
        if (hasLegacyContent) {
          const compactLegacy = legacyLocal.slice(0, MAX_CHAT_SESSIONS).map((s) => ({
            ...s,
            messages: compactMessagesForStorage(s.messages)
          }));
          setSessions(compactLegacy);
          setActiveSessionId(compactLegacy[0].id);
          apiRequest(API.chatSessions, {
            method: "POST",
            body: {
              workspaceId,
              sessions: compactLegacy,
              activeSessionId: compactLegacy[0].id
            }
          })
            .then(() => {
              try {
                localStorage.removeItem(getWorkspaceChatSessionsKey(workspaceId));
              } catch {}
            })
            .catch(() => {});
        } else {
          const fresh = [createEmptySession("新会话 1")];
          setSessions(fresh);
          setActiveSessionId(fresh[0].id);
        }
        sessionsHydratedRef.current = true;
      })
      .catch(() => {
        if (!cancelled) sessionsHydratedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useEffect(() => {
    const compactSessions = sessions.slice(0, MAX_CHAT_SESSIONS).map((s) => ({
      ...s,
      messages: compactMessagesForStorage(s.messages)
    }));
    if (workspaceId) {
      if (sessionsHydratedRef.current) {
        pendingSessionsPayloadRef.current = {
          workspaceId,
          sessions: compactSessions,
          activeSessionId
        };
        if (sessionsSaveTimerRef.current) clearTimeout(sessionsSaveTimerRef.current);
        sessionsSaveTimerRef.current = setTimeout(() => {
          sessionsSaveTimerRef.current = null;
          const payload = pendingSessionsPayloadRef.current;
          pendingSessionsPayloadRef.current = null;
          if (!payload) return;
          apiRequest(API.chatSessions, { method: "POST", body: payload }).catch(() => {});
        }, 260);
      }
    } else {
      try {
        localStorage.setItem(getWorkspaceChatSessionsKey(""), JSON.stringify(compactSessions));
      } catch {}
    }
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [sessions, activeSessionId, sending, workspaceId]);

  useEffect(() => {
    return () => {
      if (sessionsSaveTimerRef.current) {
        clearTimeout(sessionsSaveTimerRef.current);
        sessionsSaveTimerRef.current = null;
      }
      const payload = pendingSessionsPayloadRef.current;
      pendingSessionsPayloadRef.current = null;
      if (payload && payload.workspaceId) {
        apiRequest(API.chatSessions, { method: "POST", body: payload }).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_ACTIVE_SKILLS_KEY, JSON.stringify(activeSkillIds));
    } catch {}
  }, [activeSkillIds]);

  const touchSkillsUsed = useCallback((ids) => {
    const cleanIds = Array.isArray(ids) ? ids.filter((x) => typeof x === "string" && x.trim()) : [];
    if (cleanIds.length === 0) return;
    const now = new Date().toISOString();
    const idSet = new Set(cleanIds);
    setSkills((prev) =>
      sortSkillsList(prev.map((s) => (idSet.has(s.id) ? { ...s, lastUsedAt: now } : s)))
    );
    apiRequest(API.skills, {
      method: "POST",
      body: { action: "touch", ids: cleanIds }
    })
      .then((res) => {
        if (Array.isArray(res?.skills)) {
          setSkills(sortSkillsList(res.skills));
        }
      })
      .catch(() => {});
  }, []);

  const toggleSkill = (id) => {
    const isActivating = !activeSkillIds.includes(id);
    setActiveSkillIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    if (isActivating) {
      touchSkillsUsed([id]);
    }
  };

  const persistChatImageIfNeeded = async (name, dataUrl, existingPath, previewUrl) => {
    if (existingPath) {
      return { existingPath, previewUrl: previewUrl || dataUrl };
    }
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
      return { existingPath: undefined, previewUrl: previewUrl || dataUrl };
    }
    try {
      const saved = await apiRequest(API.chatImages, {
        method: "POST",
        body: { workspaceId, name: name || "pasted-image.png", dataUrl }
      });
      if (saved?.item?.path) {
        return {
          existingPath: saved.item.path,
          previewUrl: saved.item.url || dataUrl
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setChatErr(`图片「${name || "图片"}」未能写入本地缓存（刷新后可能丢失，请确认已重启 DSH）：${msg}`);
    }
    return { existingPath: undefined, previewUrl: previewUrl || dataUrl };
  };

  const addChatImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (files.length === 0) {
      setChatErr("创作 Agent 对话仅支持上传图片用于生成视频提示词");
      return;
    }
    setChatErr("");
    const remaining = MAX_CHAT_IMAGES - pendingImages.length;
    if (remaining <= 0) {
      setChatErr(`单次对话最多附带 ${MAX_CHAT_IMAGES} 张图片`);
      return;
    }
    const batch = files.slice(0, remaining);
    const loaded = [];
    for (const f of batch) {
      const dataUrl = await readFileAsDataUrl(f);
      const persisted = await persistChatImageIfNeeded(f.name || "pasted-image.png", dataUrl, undefined, dataUrl);
      loaded.push({
        id: `ci_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name || "pasted-image.png",
        dataUrl,
        existingPath: persisted.existingPath,
        previewUrl: persisted.previewUrl
      });
    }
    setPendingImages((prev) => [...prev, ...loaded]);
  };

  const addAssetItemsToChat = (rawItems, target = "pending") => {
    const list = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
    if (list.length === 0) return;
    const isImageAsset = (it) => {
      if (!it) return false;
      if (it.mediaType && it.mediaType !== "image") return false;
      if (it.mediaType === "image") return true;
      const p = String(it.sourcePath || it.name || "");
      return !ALLOWED_VIDEO_RE.test(p) && !ALLOWED_AUDIO_RE.test(p);
    };
    const imgItems = list.filter(isImageAsset);
    if (imgItems.length === 0) {
      setChatErr("创作 Agent 对话仅支持上传图片用于生成视频提示词");
      return;
    }
    const skipped = list.length - imgItems.length;
    const currentList = target === "edit" ? editingImages : pendingImages;
    const remaining = MAX_CHAT_IMAGES - currentList.length;
    if (remaining <= 0) {
      setChatErr(`单次对话最多附带 ${MAX_CHAT_IMAGES} 张图片`);
      return;
    }
    const batch = imgItems.slice(0, remaining);
    const loaded = batch
      .map((it, idx) => {
        const srcPath = typeof it.sourcePath === "string" ? it.sourcePath.trim() : "";
        const preview =
          it.url ||
          (srcPath ? `api/dsh-sandai-video/media?kind=asset&path=${encodeURIComponent(srcPath)}` : "");
        if (!srcPath && !preview) return null;
        return {
          id: `${target === "edit" ? "ei" : "ci"}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          name: it.name || "素材图片",
          existingPath: srcPath || undefined,
          previewUrl: preview
        };
      })
      .filter(Boolean);
    if (loaded.length === 0) return;
    if (target === "edit") {
      setEditingImages((prev) => [...prev, ...loaded]);
    } else {
      setPendingImages((prev) => [...prev, ...loaded]);
    }
    if (skipped > 0) {
      setChatErr(`已添加 ${loaded.length} 张图片，已忽略 ${skipped} 个非图片素材（Agent 对话仅支持图片）`);
    } else {
      setChatErr("");
    }
  };

  const parseDraggedAssetItems = (dataTransfer) => {
    const rawAsset = dataTransfer?.getData("application/x-sv-asset");
    if (!rawAsset) return null;
    try {
      const parsed = JSON.parse(rawAsset);
      if (parsed?.kind === "asset" && parsed.item) return [parsed.item];
      if ((parsed?.kind === "assets" || parsed?.kind === "asset-group") && Array.isArray(parsed.items)) {
        return parsed.items;
      }
    } catch {}
    return null;
  };

  const addEditImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (files.length === 0) {
      setChatErr("创作 Agent 对话仅支持上传图片用于生成视频提示词");
      return;
    }
    setChatErr("");
    const remaining = MAX_CHAT_IMAGES - editingImages.length;
    if (remaining <= 0) {
      setChatErr(`单次对话最多附带 ${MAX_CHAT_IMAGES} 张图片`);
      return;
    }
    const batch = files.slice(0, remaining);
    const loaded = [];
    for (const f of batch) {
      const dataUrl = await readFileAsDataUrl(f);
      const persisted = await persistChatImageIfNeeded(f.name || "pasted-image.png", dataUrl, undefined, dataUrl);
      loaded.push({
        id: `ei_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name || "pasted-image.png",
        dataUrl,
        existingPath: persisted.existingPath,
        previewUrl: persisted.previewUrl
      });
    }
    setEditingImages((prev) => [...prev, ...loaded]);
  };

  const startEditingUserMessage = (msg) => {
    if (sending || !msg) return;
    setChatErr("");
    setEditingMsgId(msg.id);
    setEditingText(String(msg.text || ""));
    setEditingImages(
      Array.isArray(msg.images)
        ? msg.images.map((im, idx) => ({
            ...im,
            id: im.id || `em_${Date.now()}_${idx}`
          }))
        : []
    );
  };

  const cancelEditingUserMessage = () => {
    setEditingMsgId(null);
    setEditingText("");
    setEditingImages([]);
  };

  const insertChatImageMention = (target, imgIdx, img) => {
    const cleanName = sanitizeMentionLabel(img?.name, `图片${imgIdx + 1}`);
    const snippet = `@Image${imgIdx + 1}(${cleanName}) `;
    const refEl = target === "edit" ? editTextareaRef.current : agentTextareaRef.current;
    const cur = target === "edit" ? String(editingText || "") : String(input || "");
    const start = refEl && typeof refEl.selectionStart === "number" ? refEl.selectionStart : cur.length;
    const end = refEl && typeof refEl.selectionEnd === "number" ? refEl.selectionEnd : cur.length;
    const nextText = cur.slice(0, start) + snippet + cur.slice(end);
    const nextPos = start + snippet.length;
    if (target === "edit") {
      setEditingText(nextText);
    } else {
      setInput(nextText);
    }
    setTimeout(() => {
      const el = target === "edit" ? editTextareaRef.current : agentTextareaRef.current;
      if (el) {
        el.focus();
        try { el.setSelectionRange(nextPos, nextPos); } catch {}
      }
    }, 0);
  };

  const pendingMentionItems = useMemo(() => buildChatMentionItems(pendingImages), [pendingImages]);
  const editingMentionItems = useMemo(() => buildChatMentionItems(editingImages), [editingImages]);

  const compressHistoryToSettingCard = async ({ targetSessionId, sourceHistory, keepRecentCount, provider, model }) => {
    const list = Array.isArray(sourceHistory) ? sourceHistory : [];
    const keepCount = Math.max(0, Math.min(list.length - 1, Number(keepRecentCount) || 0));
    const splitAt = Math.max(1, list.length - keepCount);
    const toCompress = list.slice(0, splitAt);
    const recentMsgs = list.slice(splitAt);
    if (toCompress.length === 0) return list;
    const prevCompressedCount = toCompress.reduce(
      (acc, m) => acc + (m.isSummary || m.role === "summary" ? Number(m.compressedCount || 1) : 1),
      0
    );
    setCompressing(true);
    let summaryText = "";
    try {
      const cmpRes = await apiRequest(API.chatCompress, {
        method: "POST",
        body: {
          provider,
          model,
          messages: toCompress.map((m) => ({
            role: m.isSummary || m.role === "summary" ? "summary" : m.role,
            isSummary: Boolean(m.isSummary || m.role === "summary"),
            text: m.text
          }))
        }
      });
      summaryText = String(cmpRes?.summary || "").trim();
    } catch {
      summaryText = toCompress
        .map((m) => {
          const t = String(m.text || "").replace(/\s+/g, " ").trim();
          if (!t) return "";
          const label = m.isSummary || m.role === "summary" ? "已有设定卡" : m.role === "assistant" ? "Agent" : "用户";
          return `- ${label}：${t.length > 120 ? `${t.slice(0, 120)}…` : t}`;
        })
        .filter(Boolean)
        .slice(-10)
        .join("\n");
    } finally {
      setCompressing(false);
    }
    if (!summaryText) return list;
    const summaryMsg = {
      id: `sum_${Date.now()}`,
      role: "summary",
      isSummary: true,
      compressedCount: prevCompressedCount,
      text: summaryText
    };
    const nextHistory = [summaryMsg, ...recentMsgs];
    updateSessionMessages(targetSessionId, nextHistory);
    return nextHistory;
  };

  const handleManualCompress = async () => {
    if (sending || compressing) return;
    const nonSummaryCount = messages.filter((m) => m && !m.isSummary && m.role !== "summary").length;
    if (nonSummaryCount < 2) {
      setChatErr("当前对话内容较少，暂无需压缩");
      return;
    }
    setChatErr("");
    const [provider, model] = selectedModelKey.includes("::") ? selectedModelKey.split("::") : ["", ""];
    const keepRecent = messages.length >= 4 ? 2 : 0;
    await compressHistoryToSettingCard({
      targetSessionId: currentSession.id,
      sourceHistory: messages,
      keepRecentCount: keepRecent,
      provider,
      model
    });
  };

  const sendConversationTurn = async ({ baseHistory, text, images, targetSessionId }) => {
    const cleanText = String(text || "").trim();
    const attached = Array.isArray(images) ? images.slice() : [];
    if ((!cleanText && attached.length === 0) || sending) return;
    setChatErr("");
    const displayText = cleanText || "请识别这些图片的主体外观、材质与细节，为我撰写可直接用于 Sand AI (MAGI-2) 的专业视频提示词。";
    const userMsg = {
      id: `u_${Date.now()}`,
      role: "user",
      text: displayText,
      images: attached
    };
    const nextHistory = [...baseHistory, userMsg];
    updateSessionMessages(targetSessionId, nextHistory);
    setSending(true);
    setStreamingReply({ sessionId: targetSessionId, text: "", modelLabel: "" });

    const abortController = new AbortController();
    chatAbortRef.current = abortController;
    let accText = "";
    let finalModelLabel = "";
    let donePayload = null;

    try {
      const [provider, model] = selectedModelKey.includes("::") ? selectedModelKey.split("::") : ["", ""];
      let workingHistory = nextHistory;

      // Auto-compress earlier messages into a structured 视频创作设定卡 when conversation tokens hit 80% of remaining budget (decoupled from fixed Skill size) or message count exceeds limit
      const preMetrics = computeContextMetrics(workingHistory, activeSkills, 0);
      if ((preMetrics.shouldAutoCompress || workingHistory.length > CHAT_CONTEXT_LIMIT) && workingHistory.length > 4) {
        workingHistory = await compressHistoryToSettingCard({
          targetSessionId,
          sourceHistory: workingHistory,
          keepRecentCount: 4,
          provider,
          model
        });
      }
      if (abortController.signal.aborted) return;

      const { prepared: windowed } = prepareMessagesForModel(workingHistory);
      // Only attach raw images for the latest 2 user turns to avoid bloating context & 30MB payload
      const recentUserIdsWithImages = new Set(
        windowed
          .filter((m) => m.role === "user" && Array.isArray(m.images) && m.images.some((im) => im.dataUrl || im.existingPath))
          .slice(-2)
          .map((m) => m.id)
      );
      if (activeSkillIds.length > 0) {
        touchSkillsUsed(activeSkillIds);
      }
      const reqBody = {
        provider,
        model,
        stream: true,
        skillIds: activeSkillIds,
        messages: windowed.map((m) => ({
          role: m.isSummary || m.role === "summary" ? "summary" : m.role,
          isSummary: Boolean(m.isSummary || m.role === "summary"),
          text: m.text,
          images:
            m.role === "user" && recentUserIdsWithImages.has(m.id) && Array.isArray(m.images)
              ? m.images
                  .filter((im) => im.dataUrl || im.existingPath)
                  .map((im) => ({ name: im.name, dataUrl: im.dataUrl, existingPath: im.existingPath }))
              : undefined
        })),
        contextInfo: {}
      };

      const response = await fetch(API.chat, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(reqBody),
        signal: abortController.signal
      });

      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (!response.ok) {
        let errData = null;
        try {
          errData = await response.json();
        } catch {}
        throw new Error(errData?.error || `HTTP ${response.status}`);
      }

      if (contentType.includes("text/event-stream") && response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        const handleSseBlock = (rawBlock) => {
          const dataLines = rawBlock
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim());
          if (dataLines.length === 0) return;
          const jsonStr = dataLines.join("\n");
          if (!jsonStr || jsonStr === "[DONE]") return;
          let ev = null;
          try {
            ev = JSON.parse(jsonStr);
          } catch {
            return;
          }
          if (!ev || typeof ev !== "object") return;
          if (ev.type === "meta") {
            finalModelLabel = ev.provider && ev.model ? `${ev.provider}/${ev.model}` : finalModelLabel;
            setStreamingReply((prev) =>
              prev && prev.sessionId === targetSessionId ? { ...prev, modelLabel: finalModelLabel } : prev
            );
          } else if (ev.type === "delta" && typeof ev.text === "string" && ev.text) {
            accText += ev.text;
            setStreamingReply({ sessionId: targetSessionId, text: accText, modelLabel: finalModelLabel });
            listEndRef.current?.scrollIntoView({ behavior: "auto" });
          } else if (ev.type === "done") {
            donePayload = ev;
            if (ev.provider && ev.model) finalModelLabel = `${ev.provider}/${ev.model}`;
          } else if (ev.type === "error") {
            throw new Error(ev.error || "模型调用失败");
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (value) {
            buffer += decoder.decode(value, { stream: !done });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() || "";
            for (const part of parts) {
              if (part.trim()) handleSseBlock(part);
            }
          }
          if (done) {
            if (buffer.trim()) handleSseBlock(buffer);
            break;
          }
        }
      } else {
        // Fallback for non-streaming JSON backend (e.g., before DSH Desktop restart)
        const data = await response.json();
        donePayload = data;
        if (data?.provider && data?.model) finalModelLabel = `${data.provider}/${data.model}`;
      }

      const finalText =
        typeof donePayload?.reply === "string" && donePayload.reply.trim()
          ? donePayload.reply
          : accText.trim();

      if (finalText) {
        updateSessionMessages(targetSessionId, (prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text: formatStructuredPrompt(finalText),
            modelLabel: finalModelLabel
          }
        ]);
      }
    } catch (e) {
      const isAborted =
        abortController.signal.aborted ||
        (e && typeof e === "object" && (e.name === "AbortError" || e.code === 20));
      if (isAborted) {
        if (accText.trim()) {
          updateSessionMessages(targetSessionId, (prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: "assistant",
              text: `${formatStructuredPrompt(accText.trim())}\n\n[已手动停止生成]`,
              modelLabel: finalModelLabel
            }
          ]);
        }
      } else {
        setChatErr(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (chatAbortRef.current === abortController) {
        chatAbortRef.current = null;
      }
      setStreamingReply(null);
      setCompressing(false);
      setSending(false);
    }
  };

  const sendText = async (rawText) => {
    const text = String(rawText ?? input).trim();
    const attached = pendingImages.slice();
    if ((!text && attached.length === 0) || sending) return;
    const targetSessionId = currentSession.id;
    if (rawText === undefined) setInput("");
    setPendingImages([]);
    await sendConversationTurn({
      baseHistory: messages,
      text,
      images: attached,
      targetSessionId
    });
  };

  const submitEditedUserMessage = async (msgIndex) => {
    const text = String(editingText || "").trim();
    const attached = editingImages.slice();
    if ((!text && attached.length === 0) || sending) return;
    const targetSessionId = currentSession.id;
    const baseHistory = messages.slice(0, msgIndex);
    const droppedMsgs = messages.slice(msgIndex);
    const droppedPaths = [];
    for (const m of droppedMsgs) {
      for (const im of Array.isArray(m?.images) ? m.images : []) {
        if (im?.existingPath) droppedPaths.push(im.existingPath);
      }
    }
    const previewNextSessions = sessions.map((s) =>
      s.id === targetSessionId ? { ...s, messages: [...baseHistory, { role: "user", text, images: attached }] } : s
    );
    cancelEditingUserMessage();
    cleanupUnreferencedAgentCache(droppedPaths, previewNextSessions, pendingImages, []);
    await sendConversationTurn({
      baseHistory,
      text,
      images: attached,
      targetSessionId
    });
  };

  const handleCopy = async (msg) => {
    const clean = extractPromptFromReply(msg.text);
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1500);
    } catch {}
  };

  const activeSkills = skills.filter((s) => activeSkillIds.includes(s.id));
  const activeSkillsCount = activeSkills.length;

  // Live context window monitor metrics (token-based with older long prompt folding)
  const ctxMetrics = useMemo(
    () => computeContextMetrics(messages, activeSkills, pendingImages.length),
    [messages, activeSkills, pendingImages.length]
  );
  const {
    sentMsgCount,
    truncatedCount,
    foldedCount: foldedPromptCount,
    totalTokens: contextTokens,
    activeImageCount,
    percent: contextPercent,
    level: contextLevel
  } = ctxMetrics;
  const ringRadius = 8.5;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - contextPercent / 100);

  return h(
    "div",
    {
      className: `sv-agent-panel ${draggingChat ? "dragging" : ""} ${closing ? "closing" : ""} ${hidden ? "hidden" : ""}`,
      "aria-hidden": hidden ? "true" : undefined,
      onDragOver: (e) => {
        const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types) : [];
        if (types.includes("Files") || types.includes("application/x-sv-asset")) {
          e.preventDefault();
          try {
            e.dataTransfer.dropEffect = "copy";
          } catch {}
          setDraggingChat(true);
        }
      },
      onDragLeave: (e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget)) {
          setDraggingChat(false);
        }
      },
      onDrop: (e) => {
        e.preventDefault();
        setDraggingChat(false);
        const draggedAssets = parseDraggedAssetItems(e.dataTransfer);
        if (draggedAssets && draggedAssets.length > 0) {
          addAssetItemsToChat(draggedAssets, editingMsgId ? "edit" : "pending");
          return;
        }
        if (e.dataTransfer?.files?.length) {
          if (editingMsgId) {
            addEditImageFiles(e.dataTransfer.files);
          } else {
            addChatImageFiles(e.dataTransfer.files);
          }
        }
      }
    },
    // Top Header (Reference style: session switcher + icon actions)
    h(
      "div",
      { className: "sv-agent-head" },
      h(
        "div",
        { className: "sv-session-picker", ref: sessionDropdownRef },
        renamingSessionId === currentSession.id && !sessionDropdownOpen
          ? h("input", {
              className: "sv-session-rename-input",
              type: "text",
              autoFocus: true,
              value: renamingSessionTitle,
              onChange: (e) => setRenamingSessionTitle(e.target.value),
              onBlur: () => commitRenameSession(currentSession.id, renamingSessionTitle),
              onKeyDown: (e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRenameSession(currentSession.id, renamingSessionTitle);
                } else if (e.key === "Escape") {
                  setRenamingSessionId(null);
                }
              }
            })
          : h(
              "button",
              {
                type: "button",
                className: `sv-session-trigger ${sessionDropdownOpen ? "open" : ""}`,
                disabled: sending,
                title: `${currentSession.title}（点击切换对话，双击重命名）`,
                onClick: () => setSessionDropdownOpen((v) => !v),
                onDoubleClick: (e) => {
                  setSessionDropdownOpen(false);
                  startRenamingSession(currentSession, e);
                }
              },
              h("span", { className: "sv-session-trigger-text" }, currentSession.title),
              h("span", { className: "sv-session-trigger-arrow" }, sessionDropdownOpen ? "▴" : "▾")
            ),
        sessionDropdownOpen
          ? h(
              "div",
              { className: "sv-session-dropdown-menu" },
              sessions.map((s) => {
                const isActive = s.id === currentSession.id;
                return h(
                  "div",
                  {
                    key: s.id,
                    className: `sv-session-dropdown-item ${isActive ? "active" : ""}`,
                    title: s.title,
                    onClick: () => {
                      setActiveSessionId(s.id);
                      setSessionDropdownOpen(false);
                      cancelEditingUserMessage();
                      setPendingImages([]);
                      setChatErr("");
                    }
                  },
                  h("span", { className: "sv-session-dropdown-text" }, s.title)
                );
              })
            )
          : null
      ),
      h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 } },
        h(
          "button",
          {
            className: "sv-btn sm danger",
            type: "button",
            disabled: sending,
            title: "删除当前对话",
            style: { padding: "3px 7px", fontSize: "11px" },
            onClick: handleDeleteCurrentSession
          },
          "删除对话"
        ),
        h(
          "button",
          {
            className: "sv-btn sm",
            type: "button",
            disabled: sending,
            title: "新建对话",
            style: { padding: "3px 7px", fontSize: "11px" },
            onClick: handleCreateNewSession
          },
          "新建对话"
        ),
        h(
          "button",
          {
            className: "sv-icon-btn",
            type: "button",
            title: "收起创作 Agent 面板",
            onClick: onClose
          },
          "─"
        )
      )
    ),

    // Body: Welcome Orb or Message Stream
    h(
      "div",
      { className: "sv-agent-body" },
      draggingChat ? h("div", { className: "sv-chat-drop-banner" }, "松开鼠标即可添加图片，让创作 Agent 识图写提示词") : null,
      messages.length === 0
        ? h(
            "div",
            { className: "sv-agent-welcome" },
            h(AgentMascotAvatar, { className: "sv-agent-orb" }),
            h("div", { className: "sv-agent-welcome-title" }, "让 创作 Agent 辅助你的无限创意")
          )
        : messages.map((msg, msgIdx) =>
            msg.isSummary || msg.role === "summary"
              ? h(
                  "div",
                  {
                    key: msg.id,
                    className: "sv-chat-summary-card",
                    title: "右键可删除此摘要",
                    onContextMenu: (e) => openMsgContextMenu(e, msg, msgIdx)
                  },
                  h(
                    "button",
                    {
                      type: "button",
                      className: "sv-chat-summary-head",
                      onClick: () =>
                        setExpandedSummaryIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                    },
                    h(
                      "span",
                      null,
                      `视频创作设定卡（已压缩 ${msg.compressedCount || "多"} 条早期对话）`
                    ),
                    h("span", { className: "sv-chat-summary-toggle" }, expandedSummaryIds[msg.id] ? "收起 ▴" : "查看 ▾")
                  ),
                  expandedSummaryIds[msg.id]
                    ? h("div", { className: "sv-chat-summary-body" }, msg.text)
                    : null
                )
              : msg.role === "user"
              ? h(
                  "div",
                  { key: msg.id, className: "sv-chat-msg-group user" },
                  editingMsgId === msg.id
                    ? h(
                        "div",
                        {
                          className: "sv-chat-edit-box",
                          onDragOver: (e) => {
                            if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
                              e.preventDefault();
                              e.stopPropagation();
                              setDraggingChat(false);
                            }
                          },
                          onDrop: (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDraggingChat(false);
                            if (e.dataTransfer?.files?.length) {
                              addEditImageFiles(e.dataTransfer.files);
                            }
                          }
                        },
                        h(
                          "div",
                          { className: "sv-chat-edit-head" },
                          h(
                            "button",
                            {
                              type: "button",
                              className: "sv-btn sm",
                              style: { padding: "2px 7px", fontSize: "11px" },
                              title: "仅支持上传图片用于视频提示词生成",
                              onClick: () => editImageInputRef.current?.click()
                            },
                            `+ 添加图片 (${editingImages.length}/${MAX_CHAT_IMAGES})`
                          ),
                          h("input", {
                            ref: editImageInputRef,
                            type: "file",
                            accept: "image/*",
                            multiple: true,
                            style: { display: "none" },
                            onChange: (e) => {
                              addEditImageFiles(e.target.files);
                              e.target.value = "";
                            }
                          }),
                          h(
                            "button",
                            {
                              type: "button",
                              className: "sv-chat-user-outer-btn",
                              title: "取消编辑",
                              onClick: cancelEditingUserMessage
                            },
                            "×"
                          )
                        ),
                        editingImages.length > 0
                          ? h(
                              "div",
                              { className: "sv-chat-img-strip" },
                              editingImages.map((img, idx) =>
                                h(
                                  "div",
                                  {
                                    key: img.id || idx,
                                    className: "sv-chat-img-item clickable",
                                    title: `${img.name || "图片"}\n点击向输入框插入 @Image${idx + 1}`,
                                    onClick: () => insertChatImageMention("edit", idx, img)
                                  },
                                  img.previewUrl || img.dataUrl
                                    ? h("img", { src: img.previewUrl || img.dataUrl, alt: img.name || "图片" })
                                    : h("span", { style: { fontSize: "10px", padding: "2px", color: "#9ca3af" } }, img.name || "图"),
                                  h(
                                    "button",
                                    {
                                      type: "button",
                                      className: "sv-chat-img-remove",
                                      title: "移除图片",
                                      onClick: (e) => {
                                        e.stopPropagation();
                                        const removed = editingImages[idx];
                                        const nextEditing = editingImages.filter((_, i) => i !== idx);
                                        setEditingImages(nextEditing);
                                        setEditingText((prev) => reindexPromptMentions(prev, "image", idx + 1));
                                        if (removed?.existingPath) {
                                          cleanupUnreferencedAgentCache([removed.existingPath], sessions, pendingImages, nextEditing);
                                        }
                                      }
                                    },
                                    "×"
                                  )
                                )
                              )
                            )
                          : null,
                        h(
                          "div",
                          { className: "sv-chat-edit-row" },
                          h(MentionPromptTextarea, {
                            textareaRef: editTextareaRef,
                            className: "sv-chat-edit-textarea",
                            value: editingText,
                            autoFocus: true,
                            mentionItems: editingMentionItems,
                            popoverPlacement: "above",
                            emptyMentionText: "当前编辑暂无图片，请先拖入、粘贴或点击添加图片",
                            placeholder: "修改对话内容，输入 @ 或点击上方图片引用参考图，或粘贴图片...",
                            onChange: (val) => setEditingText(val),
                            onPaste: (e) => {
                              const items = Array.from(e.clipboardData?.items || []);
                              const imgFiles = items
                                .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
                                .map((it) => it.getAsFile())
                                .filter(Boolean);
                              if (imgFiles.length > 0) {
                                e.preventDefault();
                                addEditImageFiles(imgFiles);
                              }
                            },
                            onKeyDown: (e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                cancelEditingUserMessage();
                                return;
                              }
                              if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                submitEditedUserMessage(msgIdx);
                              }
                            }
                          }),
                          h(
                            "button",
                            {
                              className: "sv-agent-send-btn",
                              type: "button",
                              disabled: sending || (!editingText.trim() && editingImages.length === 0),
                              title: "重新发送（将替换之前生成的提示词）",
                              onClick: () => submitEditedUserMessage(msgIdx)
                            },
                            sending ? "…" : "↑"
                          )
                        )
                      )
                    : [
                        h(
                          "div",
                          {
                            key: "bubble",
                            className: "sv-chat-bubble user",
                            onContextMenu: (e) => openMsgContextMenu(e, msg, msgIdx)
                          },
                          Array.isArray(msg.images) && msg.images.length > 0
                            ? h(
                                "div",
                                { className: "sv-chat-msg-imgs" },
                                msg.images.map((im, idx) =>
                                  h(
                                    "div",
                                    { key: idx, className: "sv-chat-img-card" },
                                    im.previewUrl || im.dataUrl
                                      ? h("img", {
                                          className: "sv-chat-msg-thumb",
                                          src: im.previewUrl || im.dataUrl,
                                          title: `${im.name || "图片"}（点击查看大图）`,
                                          style: { cursor: "zoom-in" },
                                          onClick: () => setLightboxImg({ src: im.previewUrl || im.dataUrl, name: im.name || "引用图片" })
                                        })
                                      : h("span", { className: "sv-chat-msg-img-tag", title: "该历史图片未落盘缓存，请重新拖入或引用" }, `⚠ 需重新上传: ${im.name || idx + 1}`),
                                    im.dataUrl || im.existingPath
                                      ? h(
                                          "div",
                                          { className: "sv-chat-img-ref-actions" },
                                          h(
                                            "button",
                                            {
                                              type: "button",
                                              className: "sv-chat-img-ref-btn",
                                              title: "重新引用这张图片到当前对话框继续提问",
                                              onClick: () => quoteImageToChat(im)
                                            },
                                            "引用对话"
                                          ),
                                          onImportImagesToProject
                                            ? h(
                                                "button",
                                                {
                                                  type: "button",
                                                  className: "sv-chat-img-ref-btn",
                                                  title: `将这张图片作为参考图引用到「${activeNodeLabel}」`,
                                                  onClick: () => onImportImagesToProject([im], activeProjectId)
                                                },
                                                "引至工程"
                                              )
                                            : null
                                        )
                                      : null
                                  )
                                )
                              )
                            : null,
                          h("div", null, renderInlineMentionText(msg.text, msg.images))
                        ),
                        h(
                          "div",
                          { key: "actions", className: "sv-chat-user-outer-actions" },
                          String(msg.text || "").trim()
                            ? h(
                                "button",
                                {
                                  className: "sv-chat-user-outer-btn",
                                  type: "button",
                                  title: "引用这条对话内容到下方输入框",
                                  "aria-label": "引用对话",
                                  onClick: () => quoteUserMessageToChat(msg.text)
                                },
                                "❝"
                              )
                            : null,
                          h(
                            "button",
                            {
                              className: "sv-chat-user-outer-btn",
                              type: "button",
                              disabled: sending,
                              title: "编辑对话与图片并重新生成",
                              "aria-label": "编辑对话",
                              onClick: () => startEditingUserMessage(msg)
                            },
                            "✎"
                          )
                        )
                      ]
                )
              : h(
                  "div",
                  {
                    key: msg.id,
                    className: `sv-chat-bubble ${msg.role}`,
                    onContextMenu: (e) => openMsgContextMenu(e, msg, msgIdx)
                  },
                  h("div", null, msg.role === "assistant" ? formatStructuredPrompt(msg.text) : msg.text),
                  msg.role === "assistant"
                    ? h(
                        "div",
                        { className: "sv-chat-bubble-actions" },
                        projects.length > 0
                          ? h(
                              "select",
                              {
                                className: "sv-node-select-inline",
                                value: activeProjectId,
                                title: "选择要一键导入提示词的目标视频工程",
                                onChange: (e) => onSelectProject && onSelectProject(e.target.value)
                              },
                              projects.map((p) =>
                                h("option", { key: p.id, value: p.id }, `→ 视频工程 ${p.seq}`)
                              )
                            )
                          : null,
                        h(
                          "button",
                          {
                            className: "sv-btn sm primary",
                            type: "button",
                            onClick: () => onApplyPrompt(extractPromptFromReply(msg.text), activeProjectId)
                          },
                          "一键填入提示词"
                        ),
                        onOpenPromptEditor
                          ? h(
                              "button",
                              {
                                className: "sv-btn sm",
                                type: "button",
                                title: "在独立大窗口中总览并修改全部提示词内容",
                                onClick: () =>
                                  onOpenPromptEditor({
                                    title: "编辑",
                                    text: extractPromptFromReply(msg.text),
                                    targetProjectId: activeProjectId
                                  })
                              },
                              "编辑"
                            )
                          : null,
                        h(
                          "button",
                          {
                            className: "sv-btn sm",
                            type: "button",
                            onClick: () => handleCopy(msg)
                          },
                          copiedId === msg.id ? "已复制" : "复制"
                        ),
                        msg.modelLabel
                          ? h("span", { style: { marginLeft: "auto", fontSize: "10px", color: "var(--sv-muted)" } }, msg.modelLabel)
                          : null
                      )
                    : null
                )
          ),
      sending
        ? streamingReply && streamingReply.sessionId === currentSession?.id && streamingReply.text
          ? h(
              "div",
              { className: "sv-chat-bubble assistant" },
              h(
                "div",
                { className: "sv-chat-text" },
                streamingReply.text,
                h("span", { className: "sv-stream-cursor", "aria-hidden": "true" })
              ),
              h(
                "div",
                { className: "sv-chat-bubble-actions", style: { color: "var(--sv-muted)", fontSize: "11px" } },
                h("span", null, "正在流式生成中…"),
                streamingReply.modelLabel
                  ? h("span", { style: { marginLeft: "auto", fontSize: "10px", color: "var(--sv-muted)" } }, streamingReply.modelLabel)
                  : null
              )
            )
          : h(
              "div",
              { className: "sv-chat-bubble assistant", style: { color: "var(--sv-muted)" } },
              compressing
                ? "上下文已超出上限，正在自动压缩早期对话..."
                : "正在调用 DeepSeek Harness 模型识图与撰写提示词..."
            )
        : null,
      chatErr
        ? h(
            "div",
            {
              className: "sv-error",
              style: {
                marginBottom: 0,
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "8px"
              }
            },
            h("span", { style: { flex: 1, wordBreak: "break-word" } }, localizeErrorMessage(chatErr)),
            h(
              "button",
              {
                type: "button",
                title: "关闭错误提示",
                onClick: () => setChatErr(""),
                style: {
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: "14px",
                  lineHeight: 1,
                  padding: "0 2px",
                  flexShrink: 0
                }
              },
              "×"
            )
          )
        : null,
      h("div", { ref: listEndRef })
    ),

    // Bottom: Skill Chips + Integrated Composer Box
    h(
      "div",
      { className: "sv-agent-foot" },
      h(
        "div",
        { className: "sv-agent-skill-row" },
        sortSkillsList(skills)
          .slice(0, 3)
          .map((sk) =>
            h(
              "button",
              {
                key: sk.id,
                type: "button",
                title: sk.description || sk.name,
                className: `sv-chip ${activeSkillIds.includes(sk.id) ? "active" : ""}`,
                onClick: () => toggleSkill(sk.id)
              },
              sk.name
            )
          ),
        h(
          "button",
          {
            type: "button",
            className: "sv-chip sv-chip-add-skill",
            title: "导入或手动创建视频提示词 Skill",
            onClick: () => setShowSkillModal(true)
          },
          `＋ Skill (${activeSkillsCount})`
        )
      ),
      h(
        "div",
        { className: "sv-agent-input-box" },
        slashMenu
          ? h(
              "div",
              { className: "sv-slash-skill-menu", onMouseDown: (e) => e.preventDefault() },
              slashCandidates.length === 0
                ? h(
                    "div",
                    { style: { padding: "8px", fontSize: "11px", color: "#8b919e", textAlign: "center" } },
                    skills.length === 0 ? "暂无 Skill，可点击下方「+ Skill」新建或导入" : "未找到匹配的 Skill"
                  )
                : slashCandidates.map((sk, idx) => {
                    const isSelected = idx === (slashMenu.activeIndex % slashCandidates.length);
                    const isEnabled = activeSkillIds.includes(sk.id);
                    return h(
                      "button",
                      {
                        key: sk.id,
                        type: "button",
                        className: `sv-slash-skill-item ${isSelected ? "active" : ""}`,
                        onMouseEnter: () => setSlashMenu((prev) => (prev ? { ...prev, activeIndex: idx } : prev)),
                        onClick: () => applySlashSkill(sk)
                      },
                      h(
                        "div",
                        { className: "sv-slash-skill-meta" },
                        h("span", { className: "sv-slash-skill-name" }, `/${sk.name}`),
                        sk.description ? h("span", { className: "sv-slash-skill-desc" }, sk.description) : null
                      ),
                      isEnabled ? h("span", { className: "sv-slash-skill-tag" }, "已启用") : null
                    );
                  })
            )
          : null,
        h(
          "div",
          { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" } },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "6px", minWidth: 0, flex: 1 } },
            projects.length > 1
              ? h(
                  "select",
                  {
                    className: "sv-node-select-inline",
                    value: activeProjectId,
                    title: "切换当前关联与导入的目标视频工程",
                    onChange: (e) => onSelectProject && onSelectProject(e.target.value)
                  },
                  projects.map((p) =>
                    h("option", { key: p.id, value: p.id }, `▶ 视频工程 ${p.seq}`)
                  )
                )
              : h("span", { className: "sv-agent-node-tag" }, `▶ ${activeNodeLabel}`),
            h(
              "select",
              {
                className: "sv-agent-model-select",
                value: selectedModelKey,
                title: "切换创作 Agent 对话模型",
                onChange: (e) => setSelectedModelKey(e.target.value)
              },
              models.length === 0
                ? h("option", { value: "" }, llmAvailable ? "DSH 默认模型" : "未检测到模型")
                : models.map((m) =>
                    h("option", { key: `${m.provider}::${m.model}`, value: `${m.provider}::${m.model}` }, m.label)
                  )
            )
          )
        ),
        pendingImages.length > 0
          ? h(
              "div",
              { className: "sv-chat-img-strip" },
              pendingImages.map((img, imgIdx) =>
                h(
                  "div",
                  {
                    key: img.id,
                    className: "sv-chat-img-item clickable",
                    title: `${img.name || "图片"}\n点击向输入框插入 @Image${imgIdx + 1}`,
                    onClick: () => insertChatImageMention("input", imgIdx, img)
                  },
                  h("img", { src: img.previewUrl || img.dataUrl, alt: img.name }),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "sv-chat-img-remove",
                      onClick: (e) => {
                        e.stopPropagation();
                        const nextPending = pendingImages.filter((p) => p.id !== img.id);
                        setPendingImages(nextPending);
                        setInput((prev) => reindexPromptMentions(prev, "image", imgIdx + 1));
                        if (img?.existingPath) {
                          cleanupUnreferencedAgentCache([img.existingPath], sessions, nextPending, editingImages);
                        }
                      }
                    },
                    "×"
                  )
                )
              )
            )
          : null,
        h(MentionPromptTextarea, {
          textareaRef: agentTextareaRef,
          className: "sv-agent-textarea",
          value: input,
          mentionItems: pendingMentionItems,
          popoverPlacement: "above",
          emptyMentionText: "当前对话暂无上传图片，请先拖入、粘贴或点击 + 上传图片",
          placeholder: "输入 / 引用 Skill，输入 @ 或点击上方图片引用参考图，或粘贴图片让 Agent 识图写词...",
          onChange: (val) => setInput(val),
          onCaretChange: (val, caret) => updateSlashMenu(val, caret),
          onBlur: () => setTimeout(() => setSlashMenu(null), 120),
          onPaste: (e) => {
            const items = Array.from(e.clipboardData?.items || []);
            const imgFiles = items
              .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
              .map((it) => it.getAsFile())
              .filter(Boolean);
            if (imgFiles.length > 0) {
              e.preventDefault();
              addChatImageFiles(imgFiles);
            }
          },
          onKeyDown: (e) => {
            if (slashMenu && slashCandidates.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSlashMenu((prev) =>
                  prev ? { ...prev, activeIndex: (prev.activeIndex + 1) % slashCandidates.length } : prev
                );
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSlashMenu((prev) =>
                  prev
                    ? { ...prev, activeIndex: (prev.activeIndex - 1 + slashCandidates.length) % slashCandidates.length }
                    : prev
                );
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                const picked = slashCandidates[slashMenu.activeIndex % slashCandidates.length];
                if (picked) applySlashSkill(picked);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setSlashMenu(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendText();
            }
          }
        }),
        h(
          "div",
          { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" } },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "6px", minWidth: 0 } },
            h(
              "button",
              {
                className: "sv-icon-btn",
                type: "button",
                title: "上传图片识图",
                onClick: () => chatImageInputRef.current?.click()
              },
              "+"
            ),
            h("input", {
              ref: chatImageInputRef,
              type: "file",
              accept: "image/*",
              multiple: true,
              style: { display: "none" },
              onChange: (e) => {
                addChatImageFiles(e.target.files);
                e.target.value = "";
              }
            }),
            h(
              "button",
              {
                type: "button",
                className: `sv-ctx-ring-wrap ${compressing ? "compressing" : ""}`,
                disabled: sending || compressing,
                onClick: handleManualCompress,
                title: compressing
                  ? "正在压缩历史对话为视频创作设定卡…"
                  : `上下文占用 ${contextPercent}%（约 ${formatShortChars(contextTokens)} / ${formatShortChars(CHAT_CONTEXT_TOKEN_BUDGET)} tokens${ctxMetrics.skillTokens > 0 ? ` · Skill ${formatShortChars(ctxMetrics.skillTokens)}` : ""} · 对话 ${formatShortChars(ctxMetrics.conversationTokens)} · ${sentMsgCount}条 · ${activeImageCount}图${foldedPromptCount > 0 ? ` · 已折叠${foldedPromptCount}条旧长提示词` : ""}${truncatedCount > 0 ? ` · 已截断${truncatedCount}条` : ""}）\n对话占剩余预算达 80% 自动压缩 · 点击可立即手动压缩为视频设定卡`
              },
              h(
                "svg",
                { className: "sv-ctx-ring-svg", viewBox: "0 0 22 22", "aria-hidden": "true" },
                h("circle", { className: "sv-ctx-ring-track", cx: 11, cy: 11, r: ringRadius }),
                h("circle", {
                  className: `sv-ctx-ring-fill ${contextLevel === "danger" ? "danger" : contextLevel === "warn" ? "warn" : ""}`,
                  cx: 11,
                  cy: 11,
                  r: ringRadius,
                  strokeDasharray: ringCircumference.toFixed(2),
                  strokeDashoffset: ringDashOffset.toFixed(2)
                })
              ),
              h(
                "span",
                { className: `sv-ctx-ring-pct ${contextLevel === "danger" ? "danger" : contextLevel === "warn" ? "warn" : ""}` },
                compressing ? "压缩中" : `${contextPercent}%`
              )
            ),
            contextLevel !== "ok"
              ? h(
                  "button",
                  {
                    className: "sv-btn sm",
                    style: { padding: "1px 6px", fontSize: "10px" },
                    type: "button",
                    disabled: sending,
                    onClick: handleCreateNewSession
                  },
                  "新开会话"
                )
              : null
          ),
          sending
            ? h(
                "button",
                {
                  className: "sv-agent-send-btn stopping",
                  type: "button",
                  title: "停止生成",
                  onClick: stopGeneration
                },
                "■"
              )
            : h(
                "button",
                {
                  className: "sv-agent-send-btn",
                  type: "button",
                  disabled: !input.trim() && pendingImages.length === 0,
                  title: "发送 (Enter)",
                  onClick: () => sendText()
                },
                "↑"
              )
        )
      )
    ),
    showSkillModal
      ? h(SkillManagerModal, {
          skills,
          onClose: () => setShowSkillModal(false),
          onUpdated: (nextSkills, newlySavedId) => {
            setSkills(sortSkillsList(nextSkills));
            if (newlySavedId) {
              setActiveSkillIds((prev) => (prev.includes(newlySavedId) ? prev : [...prev, newlySavedId]));
            }
          },
          onEditSkill: (sk, onSaved) => {
            if (onOpenSkillEditor) {
              onOpenSkillEditor({ skill: sk, onSaved });
            }
          }
        })
      : null,
    confirmDeleteSession
      ? h(
          "div",
          {
            className: "sv-agent-confirm-overlay",
            onClick: () => setConfirmDeleteSession(null)
          },
          h(
            "div",
            {
              className: "sv-agent-confirm-box",
              onClick: (e) => e.stopPropagation()
            },
            h("div", { className: "sv-agent-confirm-title" }, "确认删除当前对话？"),
            h(
              "div",
              { className: "sv-agent-confirm-desc" },
              `对话「${confirmDeleteSession.title || "未命名对话"}」包含已发送或待发送内容，删除后无法恢复。`
            ),
            h(
              "div",
              { className: "sv-agent-confirm-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "sv-btn sm",
                  onClick: () => setConfirmDeleteSession(null)
                },
                "取消"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "sv-btn sm danger",
                  onClick: performDeleteCurrentSession
                },
                "确认删除"
              )
            )
          )
        )
      : null,
    confirmReplaceOldestSession
      ? h(
          "div",
          {
            className: "sv-modal-backdrop",
            style: { zIndex: 9998 },
            onClick: () => setConfirmReplaceOldestSession(null)
          },
          h(
            "div",
            {
              className: "sv-modal",
              style: { maxWidth: "400px", width: "92%" },
              onClick: (e) => e.stopPropagation()
            },
            h(
              "div",
              { className: "sv-modal-head" },
              h("span", null, `新建对话已达上限 (${MAX_CHAT_SESSIONS} 条)`),
              h(
                "button",
                {
                  className: "sv-icon-btn",
                  type: "button",
                  onClick: () => setConfirmReplaceOldestSession(null)
                },
                "×"
              )
            ),
            h(
              "div",
              { className: "sv-modal-body", style: { fontSize: "13px", lineHeight: 1.6, color: "#d1d5db" } },
              h(
                "div",
                null,
                `智能体对话最多保留 ${MAX_CHAT_SESSIONS} 条。是否删除最早建立的对话「${confirmReplaceOldestSession.title || "未命名会话"}」，并新建一个对话？`
              )
            ),
            h(
              "div",
              { className: "sv-modal-foot", style: { display: "flex", justifyContent: "flex-end", gap: "8px" } },
              h(
                "button",
                {
                  className: "sv-btn",
                  type: "button",
                  onClick: () => setConfirmReplaceOldestSession(null)
                },
                "取消"
              ),
              h(
                "button",
                {
                  className: "sv-btn danger",
                  type: "button",
                  onClick: handleConfirmReplaceOldestSession
                },
                "删除最早对话并新建"
              )
            )
          )
        )
      : null,
    lightboxImg
      ? h(
          "div",
          {
            className: "sv-modal-backdrop",
            style: { zIndex: 9999 },
            onClick: () => setLightboxImg(null)
          },
          h(
            "div",
            {
              style: {
                maxWidth: "88vw",
                maxHeight: "88vh",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "10px"
              },
              onClick: (e) => e.stopPropagation()
            },
            h("img", {
              src: lightboxImg.src,
              alt: lightboxImg.name,
              style: {
                maxWidth: "86vw",
                maxHeight: "78vh",
                borderRadius: "12px",
                boxShadow: "0 20px 60px rgba(0,0,0,0.75)",
                border: "1px solid rgba(255,255,255,0.16)",
                objectFit: "contain",
                background: "#0d0f14"
              }
            }),
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: "10px", color: "#e5e7eb", fontSize: "12px" } },
              h("span", null, lightboxImg.name),
              h("button", { className: "sv-btn sm", type: "button", onClick: () => setLightboxImg(null) }, "关闭预览")
            )
          )
        )
      : null,
    msgContextMenu
      ? h(
          "div",
          {
            className: "sv-ctx-menu",
            style: { left: `${msgContextMenu.x}px`, top: `${msgContextMenu.y}px`, zIndex: 130 },
            onMouseDown: (e) => e.stopPropagation()
          },
          String(msgContextMenu.msg?.text || "").trim()
            ? h(
                "button",
                {
                  type: "button",
                  className: "sv-ctx-item",
                  onClick: () => {
                    handleCopy(msgContextMenu.msg);
                    setMsgContextMenu(null);
                  }
                },
                "复制内容"
              )
            : null,
          h(
            "button",
            {
              type: "button",
              className: "sv-ctx-item danger",
              disabled: sending,
              onClick: () => deleteChatMessage(msgContextMenu.msg.id)
            },
            "删除此条对话"
          ),
          msgContextMenu.msgIdx < messages.length - 1
            ? h(
                "button",
                {
                  type: "button",
                  className: "sv-ctx-item danger",
                  disabled: sending,
                  onClick: () => deleteChatMessagesFrom(msgContextMenu.msgIdx)
                },
                "删除此条及之后对话"
              )
            : null
        )
      : null
  );
}
