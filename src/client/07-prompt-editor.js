function reindexPromptMentions(prompt, kind, removedIndex1Based) {
  if (!prompt || !removedIndex1Based || removedIndex1Based < 1) return prompt || "";
  const re =
    kind === "video"
      ? /[ \t]*@(Video|参考视频)(\d+)(\((?:[^()]|\([^()]*\))*\))?[ \t]*/gi
      : kind === "audio"
        ? /[ \t]*@(Audio|参考音频)(\d+)(\((?:[^()]|\([^()]*\))*\))?[ \t]*/gi
        : /[ \t]*@(Image|图片|图)(\d+)(\((?:[^()]|\([^()]*\))*\))?[ \t]*/gi;
  return String(prompt)
    .replace(re, (full, prefix, numStr, note = "") => {
      const num = Number(numStr);
      if (!Number.isFinite(num)) return full;
      if (num === removedIndex1Based) {
        const leadSpace = /^[ \t]/.test(full);
        const trailSpace = /[ \t]$/.test(full);
        return leadSpace && trailSpace ? " " : "";
      }
      if (num > removedIndex1Based) {
        const lead = full.match(/^[ \t]*/)?.[0] || "";
        const trail = full.match(/[ \t]*$/)?.[0] || "";
        return `${lead}@${prefix}${num - 1}${note}${trail}`;
      }
      return full;
    })
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+(?=\n|$)/gm, "");
}

let _activeRefPreviewAnchor = null;
let _activeRefPreviewObserver = null;

function showGlobalRefPreview(anchorEl, thumbUrl) {
  if (typeof document === "undefined" || !anchorEl || !thumbUrl || !anchorEl.isConnected) return;
  if (_activeRefPreviewObserver) {
    _activeRefPreviewObserver.disconnect();
    _activeRefPreviewObserver = null;
  }
  _activeRefPreviewAnchor = anchorEl;
  let el = document.getElementById("sv-global-ref-preview");
  if (!el) {
    el = document.createElement("div");
    el.id = "sv-global-ref-preview";
    el.className = "sv-inline-ref-hover-preview";
    const img = document.createElement("img");
    el.appendChild(img);
    document.body.appendChild(el);
  }
  const img = el.querySelector("img");
  if (img && img.getAttribute("src") !== thumbUrl) {
    img.setAttribute("src", thumbUrl);
  }
  const rect = anchorEl.getBoundingClientRect();
  const centerX = Math.max(134, Math.min(rect.left + rect.width / 2, window.innerWidth - 134));
  const topY = Math.max(198, rect.top - 10);
  el.style.left = `${Math.round(centerX)}px`;
  el.style.top = `${Math.round(topY)}px`;
  el.style.display = "block";
  if (typeof MutationObserver !== "undefined" && anchorEl.parentNode) {
    _activeRefPreviewObserver = new MutationObserver(() => {
      if (!_activeRefPreviewAnchor || !_activeRefPreviewAnchor.isConnected) {
        hideGlobalRefPreview();
      }
    });
    _activeRefPreviewObserver.observe(anchorEl.parentNode, { childList: true, subtree: true });
  }
}

function hideGlobalRefPreview() {
  if (_activeRefPreviewObserver) {
    _activeRefPreviewObserver.disconnect();
    _activeRefPreviewObserver = null;
  }
  _activeRefPreviewAnchor = null;
  if (typeof document === "undefined") return;
  const el = document.getElementById("sv-global-ref-preview");
  if (el) el.style.display = "none";
}

function buildProjectMentionItems(proj, scenes = []) {
  if (!proj) return [];
  const items = [];
  let imgSeq = 0;
  (proj.selectedScenePaths || []).forEach((sp, i) => {
    imgSeq += 1;
    const sc = scenes.find((x) => x.path === sp);
    const rawName = sanitizeMentionLabel(sc?.name || sp.split(/[\\/]/).pop(), `场景${i + 1}`);
    items.push({
      id: `scene_${i}_${sp}`,
      kind: "scene",
      badge: `Image${imgSeq}`,
      label: rawName,
      sublabel: `场景参考图 ${i + 1} · 官方标记 @Image${imgSeq}`,
      thumbUrl: sc?.url || "",
      insertText: `@Image${imgSeq}(${rawName}) `,
      searchText: `image${imgSeq} 图${imgSeq} ${imgSeq} 场景${i + 1} ${rawName}`.toLowerCase()
    });
  });
  (proj.productImages || []).forEach((item, idx) => {
    imgSeq += 1;
    const cleanName = sanitizeMentionLabel(item.name, `参考图${idx + 1}`);
    const tag = item.angle ? `${cleanName}-${sanitizeMentionLabel(item.angle, item.angle)}` : cleanName;
    items.push({
      id: `prod_${item.id}`,
      kind: "image",
      badge: `Image${imgSeq}`,
      label: cleanName,
      sublabel: `${item.angle ? `产品参考图 · ${item.angle}` : "产品参考图"} · 官方标记 @Image${imgSeq}`,
      thumbUrl: item.previewUrl || item.dataUrl || "",
      insertText: `@Image${imgSeq}(${tag}) `,
      searchText: `image${imgSeq} 图${imgSeq} ${imgSeq} ${cleanName} ${item.angle || ""} 参考图 产品`.toLowerCase()
    });
  });
  (proj.referenceVideos || []).forEach((v, idx) => {
    const cleanName = sanitizeMentionLabel(v.name, `参考视频${idx + 1}`);
    items.push({
      id: `vid_${v.id}`,
      kind: "video",
      badge: `Video${idx + 1}`,
      label: cleanName,
      sublabel: `${v.durationSec ? `参考视频 · ${v.durationSec.toFixed(1)}s` : "参考视频"} · @Video${idx + 1}`,
      thumbUrl: "",
      insertText: `@Video${idx + 1}(${cleanName}) `,
      searchText: `video${idx + 1} 视频${idx + 1} vid ${cleanName}`.toLowerCase()
    });
  });
  (proj.referenceAudios || []).forEach((a, idx) => {
    const cleanName = sanitizeMentionLabel(a.name, `参考音频${idx + 1}`);
    items.push({
      id: `aud_${a.id}`,
      kind: "audio",
      badge: `Audio${idx + 1}`,
      label: cleanName,
      sublabel: `${a.durationSec ? `参考音频 · ${a.durationSec.toFixed(1)}s` : "参考音频"} · @Audio${idx + 1}`,
      thumbUrl: "",
      insertText: `@Audio${idx + 1}(${cleanName}) `,
      searchText: `audio${idx + 1} 音频${idx + 1} aud ${cleanName}`.toLowerCase()
    });
  });
  return items;
}

function serializeRichPromptEl(rootEl) {
  if (!rootEl) return "";
  let out = "";
  const walk = (node, isFirstChild) => {
    if (node.nodeType === 3) {
      out += (node.nodeValue || "").replace(/\u200B/g, "");
      return;
    }
    if (node.nodeType !== 1) return;
    const raw = node.getAttribute("data-mention-raw");
    if (raw) {
      out += raw;
      return;
    }
    const tag = (node.tagName || "").toUpperCase();
    if (tag === "BR") {
      out += "\n";
      return;
    }
    const isBlock = tag === "DIV" || tag === "P";
    if (isBlock && !isFirstChild && out.length > 0 && !out.endsWith("\n")) {
      out += "\n";
    }
    const children = Array.from(node.childNodes);
    children.forEach((c, idx) => walk(c, idx === 0));
  };
  const topChildren = Array.from(rootEl.childNodes);
  topChildren.forEach((c, idx) => walk(c, idx === 0));
  return out.replace(/\n$/, "");
}

function getRichCaretOffset(rootEl) {
  if (!rootEl || typeof window === "undefined") return 0;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return serializeRichPromptEl(rootEl).length;
  const range = sel.getRangeAt(0);
  if (!rootEl.contains(range.endContainer)) return serializeRichPromptEl(rootEl).length;
  const pre = range.cloneRange();
  pre.selectNodeContents(rootEl);
  pre.setEnd(range.endContainer, range.endOffset);
  const temp = document.createElement("div");
  temp.appendChild(pre.cloneContents());
  return serializeRichPromptEl(temp).length;
}

function setRichCaretOffset(rootEl, targetOffset) {
  if (!rootEl || typeof window === "undefined") return;
  const sel = window.getSelection();
  if (!sel) return;
  let remaining = Math.max(0, Number(targetOffset) || 0);
  const range = document.createRange();
  let placed = false;

  const walk = (node) => {
    if (placed) return;
    if (node.nodeType === 3) {
      const len = (node.nodeValue || "").replace(/\u200B/g, "").length;
      if (remaining <= len) {
        range.setStart(node, Math.min(remaining, (node.nodeValue || "").length));
        range.collapse(true);
        placed = true;
        return;
      }
      remaining -= len;
      return;
    }
    if (node.nodeType !== 1) return;
    const raw = node.getAttribute("data-mention-raw");
    if (raw) {
      if (remaining <= raw.length) {
        const parent = node.parentNode;
        const idx = Array.prototype.indexOf.call(parent.childNodes, node);
        range.setStart(parent, remaining === 0 ? idx : idx + 1);
        range.collapse(true);
        placed = true;
        return;
      }
      remaining -= raw.length;
      return;
    }
    if ((node.tagName || "").toUpperCase() === "BR") {
      if (remaining <= 1) {
        const parent = node.parentNode;
        const idx = Array.prototype.indexOf.call(parent.childNodes, node);
        range.setStart(parent, remaining === 0 ? idx : idx + 1);
        range.collapse(true);
        placed = true;
        return;
      }
      remaining -= 1;
      return;
    }
    for (const child of Array.from(node.childNodes)) {
      walk(child);
      if (placed) return;
    }
  };

  walk(rootEl);
  if (!placed) {
    range.selectNodeContents(rootEl);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function renderRichPromptDOM(rootEl, text, imageList) {
  if (!rootEl) return;
  if (_activeRefPreviewAnchor && (rootEl.contains(_activeRefPreviewAnchor) || !_activeRefPreviewAnchor.isConnected)) {
    hideGlobalRefPreview();
  }
  rootEl.innerHTML = "";
  const str = String(text || "");
  if (!str) return;
  const re = /@(?:Image|图片|图)(\d+)(?:\((?:[^()]|\([^()]*\))*\))?/gi;
  let lastIndex = 0;
  let match;
  const appendPlainText = (chunk) => {
    if (!chunk) return;
    const lines = chunk.split("\n");
    lines.forEach((line, i) => {
      if (i > 0) rootEl.appendChild(document.createElement("br"));
      if (line) rootEl.appendChild(document.createTextNode(line));
    });
  };
  while ((match = re.exec(str)) !== null) {
    const start = match.index;
    const full = match[0];
    const idx = Number(match[1]);
    appendPlainText(str.slice(lastIndex, start));
    const matchedImg = Number.isInteger(idx) && idx >= 1 ? imageList[idx - 1] : null;
    if (matchedImg && matchedImg.thumbUrl) {
      const pill = document.createElement("span");
      pill.className = "sv-inline-ref-pill in-editor";
      pill.setAttribute("contenteditable", "false");
      pill.setAttribute("data-mention-raw", full);
      pill.setAttribute("data-thumb-url", matchedImg.thumbUrl);
      const img = document.createElement("img");
      img.className = "sv-inline-ref-img";
      img.src = matchedImg.thumbUrl;
      img.alt = `图片 ${idx}`;
      const label = document.createElement("span");
      label.className = "sv-inline-ref-text";
      label.textContent = `图片 ${idx}`;
      pill.appendChild(img);
      pill.appendChild(label);
      rootEl.appendChild(pill);
    } else {
      appendPlainText(full);
    }
    lastIndex = start + full.length;
  }
  appendPlainText(str.slice(lastIndex));
}

function MentionPromptTextarea({
  value,
  onChange,
  className,
  style,
  placeholder,
  mentionItems = [],
  popoverPlacement = "above",
  textareaRef,
  onRefReady,
  onKeyDown,
  onPaste,
  onCaretChange,
  onBlur,
  autoFocus = false,
  emptyMentionText = "当前工程暂无参考素材，请先拖入或上传图片/视频/音频"
}) {
  const innerRef = useRef(null);
  const refObj = textareaRef || innerRef;
  const composingRef = useRef(false);
  const [mentionState, setMentionState] = useState(null);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => {
      const el = refObj.current;
      if (el) {
        el.focus();
        setRichCaretOffset(el, String(value || "").length);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [autoFocus]);

  const imageMentionList = useMemo(
    () =>
      (mentionItems || [])
        .filter((it) => it && (it.kind === "image" || it.kind === "scene") && it.thumbUrl)
        .map((it) => ({ thumbUrl: it.thumbUrl, label: it.label || it.badge })),
    [mentionItems]
  );

  const imageSig = useMemo(
    () => imageMentionList.map((im) => im.thumbUrl).join("|"),
    [imageMentionList]
  );

  const filteredItems = useMemo(() => {
    if (!mentionState) return [];
    const q = (mentionState.query || "").trim().toLowerCase();
    if (!q) return mentionItems;
    return mentionItems.filter((it) => it.searchText.includes(q));
  }, [mentionState, mentionItems]);

  useEffect(() => {
    if (activeIdx >= filteredItems.length) {
      setActiveIdx(0);
    }
  }, [filteredItems.length, activeIdx]);

  useEffect(() => {
    const el = refObj.current;
    if (!el || composingRef.current) return;
    const curText = serializeRichPromptEl(el);
    const hasUnrenderedImgRef =
      /@(?:Image|图片|图)(\d+)(?:\([^)]*\))?/i.test(String(value || "")) &&
      imageMentionList.length > 0 &&
      el.querySelectorAll(".sv-inline-ref-pill").length === 0;
    if (curText !== String(value || "") || hasUnrenderedImgRef || el.getAttribute("data-img-sig") !== imageSig) {
      const wasFocused = document.activeElement === el;
      const savedCaret = wasFocused ? getRichCaretOffset(el) : null;
      renderRichPromptDOM(el, value || "", imageMentionList);
      el.setAttribute("data-img-sig", imageSig);
      if (wasFocused && savedCaret !== null) {
        setRichCaretOffset(el, Math.min(savedCaret, String(value || "").length));
      }
    }
  }, [value, imageSig, imageMentionList]);

  useEffect(() => () => hideGlobalRefPreview(), []);

  const detectMention = (text, caret) => {
    const pos = typeof caret === "number" ? caret : text.length;
    const before = text.slice(0, pos);
    const atIdx = before.lastIndexOf("@");
    if (atIdx === -1) {
      setMentionState(null);
      return;
    }
    const query = before.slice(atIdx + 1);
    if (/[\s\n()]/.test(query) || query.length > 24) {
      setMentionState(null);
      return;
    }
    setMentionState({ start: atIdx, end: pos, query });
    setActiveIdx(0);
  };

  const applyMention = (item) => {
    if (!item || !mentionState) return;
    const curVal = String(value || "");
    const nextText = curVal.slice(0, mentionState.start) + item.insertText + curVal.slice(mentionState.end);
    const nextCaret = mentionState.start + item.insertText.length;
    onChange(nextText);
    setMentionState(null);
    setTimeout(() => {
      const el = refObj.current;
      if (el) {
        el.focus();
        setRichCaretOffset(el, nextCaret);
      }
    }, 0);
  };

  const handleKeyDown = (e) => {
    if (mentionState) {
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionState(null);
        return;
      }
      if (filteredItems.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIdx((prev) => (prev + 1) % filteredItems.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIdx((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          applyMention(filteredItems[activeIdx] || filteredItems[0]);
          return;
        }
      }
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      hideGlobalRefPreview();
    }
    if (typeof onKeyDown === "function") {
      onKeyDown(e);
    }
  };

  const bindRichNode = (node) => {
    refObj.current = node;
    if (node) {
      Object.defineProperty(node, "selectionStart", {
        configurable: true,
        get: () => getRichCaretOffset(node)
      });
      Object.defineProperty(node, "selectionEnd", {
        configurable: true,
        get: () => getRichCaretOffset(node)
      });
      node.setSelectionRange = (pos) => setRichCaretOffset(node, pos);
    }
    if (onRefReady) onRefReady(node);
  };

  return h(
    "div",
    { className: "sv-mention-wrap" },
    mentionState
      ? h(
          "div",
          {
            className: `sv-mention-popover ${popoverPlacement === "below" ? "below" : popoverPlacement === "inside" ? "inside" : ""}`,
            onMouseDown: (e) => e.preventDefault()
          },
          h(
            "div",
            { className: "sv-mention-head" },
            h("span", null, mentionState.query ? `@ 引用参考素材（筛选: ${mentionState.query}）` : "@ 选择要引用的参考素材"),
            h("span", null, "↑↓ 选择 · Enter 插入")
          ),
          filteredItems.length === 0
            ? h(
                "div",
                { style: { padding: "10px 8px", fontSize: "11.5px", color: "#8b919e", textAlign: "center" } },
                mentionItems.length === 0
                  ? emptyMentionText
                  : "未找到匹配的参考素材"
              )
            : filteredItems.map((it, idx) =>
                h(
                  "button",
                  {
                    key: it.id,
                    type: "button",
                    className: `sv-mention-item ${idx === activeIdx ? "active" : ""}`,
                    onMouseEnter: () => setActiveIdx(idx),
                    onClick: () => applyMention(it)
                  },
                  it.thumbUrl
                    ? h("img", { className: "sv-mention-thumb", src: it.thumbUrl, alt: it.label })
                    : h(
                        "span",
                        {
                          className: "sv-mention-icon",
                          style: { color: it.kind === "video" ? "#a78bfa" : "#34d399" }
                        },
                        it.kind === "video" ? "VID" : "AUD"
                      ),
                  h(
                    "div",
                    { className: "sv-mention-meta" },
                    h("span", { className: "sv-mention-name" }, it.label),
                    h("span", { className: "sv-mention-sub" }, it.sublabel)
                  ),
                  h("span", { className: "sv-mention-badge" }, it.badge)
                )
              )
        )
      : null,
    h("div", {
      ref: bindRichNode,
      className: `${className || ""} sv-rich-prompt-editor`,
      style,
      contentEditable: true,
      suppressContentEditableWarning: true,
      spellCheck: false,
      "data-placeholder": placeholder || "",
      onCompositionStart: () => {
        composingRef.current = true;
      },
      onCompositionEnd: (e) => {
        composingRef.current = false;
        const el = e.currentTarget;
        const nextVal = serializeRichPromptEl(el);
        const caret = getRichCaretOffset(el);
        onChange(nextVal);
        detectMention(nextVal, caret);
        if (typeof onCaretChange === "function") onCaretChange(nextVal, caret);
      },
      onInput: (e) => {
        if (composingRef.current) return;
        if (_activeRefPreviewAnchor && !_activeRefPreviewAnchor.isConnected) {
          hideGlobalRefPreview();
        }
        const el = e.currentTarget;
        const nextVal = serializeRichPromptEl(el);
        const caret = getRichCaretOffset(el);
        onChange(nextVal);
        detectMention(nextVal, caret);
        if (typeof onCaretChange === "function") onCaretChange(nextVal, caret);
      },
      onPaste: (e) => {
        if (typeof onPaste === "function") {
          onPaste(e);
          if (e.defaultPrevented) return;
        }
        e.preventDefault();
        const text = e.clipboardData?.getData("text/plain") || "";
        if (!text) return;
        try {
          document.execCommand("insertText", false, text);
        } catch {
          const el = refObj.current;
          if (!el) return;
          const caret = getRichCaretOffset(el);
          const cur = serializeRichPromptEl(el);
          onChange(cur.slice(0, caret) + text + cur.slice(caret));
        }
      },
      onClick: (e) => {
        const el = e.currentTarget;
        const val = serializeRichPromptEl(el);
        const caret = getRichCaretOffset(el);
        detectMention(val, caret);
        if (typeof onCaretChange === "function") onCaretChange(val, caret);
      },
      onKeyUp: (e) => {
        if (["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) return;
        const el = e.currentTarget;
        const val = serializeRichPromptEl(el);
        const caret = getRichCaretOffset(el);
        detectMention(val, caret);
        if (typeof onCaretChange === "function") onCaretChange(val, caret);
      },
      onKeyDown: handleKeyDown,
      onBlur: (e) => {
        hideGlobalRefPreview();
        setTimeout(() => setMentionState(null), 160);
        if (typeof onBlur === "function") onBlur(e);
      },
      onMouseOver: (e) => {
        const pill = e.target && e.target.closest ? e.target.closest(".sv-inline-ref-pill") : null;
        if (pill) {
          const url = pill.getAttribute("data-thumb-url");
          if (url) showGlobalRefPreview(pill, url);
        }
      },
      onMouseOut: (e) => {
        const pill = e.target && e.target.closest ? e.target.closest(".sv-inline-ref-pill") : null;
        if (pill && (!e.relatedTarget || !pill.contains(e.relatedTarget))) {
          hideGlobalRefPreview();
        }
      }
    })
  );
}

function PromptEditorModal({
  mode = "ai",
  initialText = "",
  projects = [],
  scenes = [],
  activeProjectId = "",
  onSelectProject,
  onClose,
  onLiveChange,
  onImportToCanvas
}) {
  const [draft, setDraft] = useState(initialText);
  const [targetId, setTargetId] = useState(activeProjectId || projects[0]?.id || "");
  const [copied, setCopied] = useState(false);

  const liveTargetProject = useMemo(
    () => projects.find((p) => p.id === targetId) || null,
    [projects, targetId]
  );
  useEffect(() => {
    if (mode === "project" && liveTargetProject && typeof liveTargetProject.prompt === "string") {
      setDraft((prev) => (prev !== liveTargetProject.prompt ? liveTargetProject.prompt : prev));
    }
  }, [mode, liveTargetProject?.prompt]);
  const isProjectMode = mode === "project";

  const handleChange = (val) => {
    setDraft(val);
    if (isProjectMode && onLiveChange) {
      onLiveChange(val, targetId);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText?.(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const targetProj = projects.find((p) => p.id === targetId) || projects[0];
  const targetLabel = targetProj ? `视频工程 ${targetProj.seq}` : "当前工程";
  const hasCodeBlock = /```[\s\S]*?```/.test(draft);

  return h(
    "div",
    {
      className: "sv-modal-mask",
      onClick: (e) => {
        if (e.target === e.currentTarget) onClose();
      }
    },
    h(
      "div",
      { className: "sv-modal sv-prompt-editor-modal" },
      h(
        "button",
        {
          className: "sv-icon-btn sv-modal-close-x",
          type: "button",
          title: "关闭",
          "aria-label": "关闭",
          onClick: onClose
        },
        "×"
      ),
      h(
        "div",
        { className: "sv-modal-head" },
        h(
          "div",
          { style: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" } },
          h("strong", null, "编辑"),
          h(
            "span",
            {
              className: `sv-badge ${draft.length > MAX_PROMPT_CHARS ? "danger" : draft.length > Math.floor(MAX_PROMPT_CHARS * 0.9) ? "warn" : ""}`
            },
            `${draft.length} / ${MAX_PROMPT_CHARS} 字符`
          ),
          draft.length > MAX_PROMPT_CHARS
            ? h("span", { style: { fontSize: "11.5px", color: "#f87171" } }, `超出 ${draft.length - MAX_PROMPT_CHARS} 字符，请精简至 ${MAX_PROMPT_CHARS} 字符以内`)
            : null,
          isProjectMode
            ? h("span", { className: "sv-badge ok" }, `实时同步至 ${targetLabel}`)
            : null
        ),
        h(
          "div",
          { style: { display: "flex", gap: "6px", alignItems: "center" } },
          hasCodeBlock
            ? h(
                "button",
                {
                  className: "sv-btn sm",
                  type: "button",
                  title: "仅提取 ``` 代码块内的纯提示词",
                  onClick: () => handleChange(extractPromptFromReply(draft))
                },
                "仅提取代码块"
              )
            : null,
          h("button", { className: "sv-btn sm", type: "button", onClick: handleCopy }, copied ? "已复制" : "复制全文")
        )
      ),
      h(
        "div",
        { className: "sv-modal-body sv-prompt-editor-body" },
        h(MentionPromptTextarea, {
          className: "sv-prompt-editor-textarea",
          value: draft,
          mentionItems: buildProjectMentionItems(targetProj, scenes),
          popoverPlacement: "inside",
          placeholder: "在此总览并精细修改提示词全部内容，输入 @ 可直接引用当前工程的参考图/视频/音频...",
          onChange: (val) => handleChange(val)
        })
      ),
      h(
        "div",
        {
          className: "sv-modal-foot"
        },
        isProjectMode
          ? h("span", { style: { fontSize: "12px", color: "var(--sv-muted)" } }, `此窗口的修改已自动同步到「${targetLabel}」的生成栏`)
          : h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexShrink: 0 } },
              h("span", { style: { fontSize: "12px", color: "var(--sv-muted)", whiteSpace: "nowrap" } }, "目标画布工程："),
              h(
                "select",
                {
                  className: "sv-node-select-inline",
                  style: { padding: "4px 8px", fontSize: "12px" },
                  value: targetId,
                  onChange: (e) => {
                    setTargetId(e.target.value);
                    onSelectProject && onSelectProject(e.target.value);
                  }
                },
                projects.map((p) => h("option", { key: p.id, value: p.id }, `视频工程 ${p.seq}`))
              )
            ),
        isProjectMode
          ? null
          : h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 } },
              h(
                "button",
                {
                  className: "sv-btn primary",
                  type: "button",
                  disabled: !draft.trim(),
                  onClick: () => {
                    onImportToCanvas(draft, targetId);
                    onClose();
                  }
                },
                `一键导入画布提示词（${targetLabel}）`
              )
            )
      )
    )
  );
}
