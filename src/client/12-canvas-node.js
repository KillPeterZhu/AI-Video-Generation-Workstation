// ============================================================================
// 分区：画布视频工程节点卡片（标题栏、视频播放器、历史堆栈、参数生成台、删除确认）
// ============================================================================

function formatBatchRemainingLabel(isoStr, fallbackHours, nowMs) {
  const safeHours = Number.isFinite(Number(fallbackHours)) && Number(fallbackHours) >= 1
    ? Math.round(Number(fallbackHours))
    : DEFAULT_OFFLINE_WINDOW_HOURS;
  if (!isoStr) return `等待窗口 ${safeHours}h`;
  const expiresMs = Date.parse(isoStr);
  if (!Number.isFinite(expiresMs)) return `等待窗口 ${safeHours}h`;
  const diffMs = expiresMs - (Number.isFinite(nowMs) ? nowMs : Date.now());
  if (diffMs <= 0) return "等待窗口 已超时";
  const totalMin = Math.ceil(diffMs / 60000);
  if (totalMin >= 1440) {
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    return hours > 0 ? `等待窗口 ${days}天${hours}小时` : `等待窗口 ${days}天`;
  }
  if (totalMin >= 60) {
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins > 0 ? `等待窗口 ${hours}小时${mins}分` : `等待窗口 ${hours}小时`;
  }
  return `等待窗口 ${totalMin}分钟`;
}

function ComposerParamSelect({
  value,
  options,
  prefix = "",
  title = "",
  disabled = false,
  maxWidth = "",
  menuMinWidth = "86px",
  onChange
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const wrapRef = useRef(null);
  const closeTimerRef = useRef(null);

  const openMenu = () => {
    if (disabled) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setMounted(true);
    setOpen(true);
  };

  const closeMenu = () => {
    setOpen(false);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, 170);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (disabled && (open || mounted)) {
      closeMenu();
    }
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        closeMenu();
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onDocDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeOpt = options.find((o) => String(o.value) === String(value)) || options[0] || { value, label: String(value || "") };
  const displayText = activeOpt.displayLabel || activeOpt.label;

  return h(
    "div",
    {
      ref: wrapRef,
      className: `sv-select-wrap ${open ? "open" : ""}`,
      onMouseDown: (e) => e.stopPropagation()
    },
    h(
      "button",
      {
        type: "button",
        className: `sv-param-select-btn ${open ? "open" : ""}`,
        style: maxWidth ? { maxWidth } : undefined,
        title,
        disabled,
        "aria-haspopup": "listbox",
        "aria-expanded": open ? "true" : "false",
        onClick: (e) => {
          e.stopPropagation();
          if (disabled) return;
          if (open) closeMenu();
          else openMenu();
        }
      },
      prefix ? h("span", { className: "sv-param-select-prefix" }, prefix) : null,
      h("span", { className: "sv-param-select-text" }, displayText),
      h(
        "svg",
        {
          width: 11,
          height: 11,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2.3,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          className: "sv-param-select-chevron",
          "aria-hidden": "true"
        },
        h("polyline", { points: "6 9 12 15 18 9" })
      )
    ),
    mounted
      ? h(
          "div",
          {
            role: "listbox",
            className: `sv-select-popover ${open ? "is-open" : "is-closing"}`,
            style: { minWidth: menuMinWidth },
            onMouseDown: (e) => e.stopPropagation()
          },
          options.map((opt) => {
            const isSelected = String(opt.value) === String(value);
            return h(
              "button",
              {
                key: String(opt.value),
                type: "button",
                role: "option",
                "aria-selected": isSelected ? "true" : "false",
                className: `sv-select-option ${isSelected ? "selected" : ""} ${opt.dividerAbove ? "divider-above" : ""}`,
                onClick: (e) => {
                  e.stopPropagation();
                  closeMenu();
                  if (typeof onChange === "function") onChange(opt.value);
                }
              },
              h("span", { className: "sv-select-option-label" }, opt.label),
              isSelected ? h("span", { className: "sv-select-option-dot", "aria-hidden": "true" }) : null
            );
          })
        )
      : null
  );
}

function ComposerDurationSlider({
  value,
  min = MIN_DURATION,
  max = MAX_DURATION,
  title = "",
  onChange
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const wrapRef = useRef(null);
  const closeTimerRef = useRef(null);

  const numericVal = (() => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return Math.max(min, 5);
    return Math.min(max, Math.max(min, n));
  })();
  const pct = max > min ? ((numericVal - min) / (max - min)) * 100 : 0;

  const openMenu = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setMounted(true);
    setOpen(true);
  };

  const closeMenu = () => {
    setOpen(false);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, 170);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        closeMenu();
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onDocDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return h(
    "div",
    {
      ref: wrapRef,
      className: `sv-select-wrap ${open ? "open" : ""}`,
      onMouseDown: (e) => e.stopPropagation()
    },
    h(
      "button",
      {
        type: "button",
        className: `sv-param-select-btn sv-duration-trigger ${open ? "open" : ""}`,
        title,
        "aria-haspopup": "dialog",
        "aria-expanded": open ? "true" : "false",
        onClick: (e) => {
          e.stopPropagation();
          if (open) closeMenu();
          else openMenu();
        }
      },
      h("span", { className: "sv-param-select-text" }, `${numericVal}s`)
    ),
    mounted
      ? h(
          "div",
          {
            className: `sv-select-popover sv-duration-popover ${open ? "is-open" : "is-closing"}`,
            onMouseDown: (e) => e.stopPropagation()
          },
          h(
            "div",
            { className: "sv-duration-pop-head" },
            h("span", { className: "sv-duration-pop-label" }, "生成时长"),
            h("span", { className: "sv-duration-pop-val" }, `${numericVal}s`)
          ),
          h("input", {
            type: "range",
            className: "sv-duration-range",
            min,
            max,
            step: 1,
            value: numericVal,
            style: { "--sv-range-pct": `${pct}%` },
            onMouseDown: (e) => e.stopPropagation(),
            onChange: (e) => {
              const clamped = Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min)));
              if (typeof onChange === "function") onChange(String(clamped));
            }
          }),
          h(
            "div",
            { className: "sv-duration-pop-scale" },
            h("span", null, `${min}s`),
            h("span", null, `${max}s`)
          )
        )
      : null
  );
}

function getNodeRelevantTasks(tasks, proj) {
  if (!Array.isArray(tasks) || !proj) return [];
  const bound = proj.taskId ? tasks.find((t) => t.id === proj.taskId) || null : null;
  const effectiveKey = proj.viewMode === "task" && bound ? (bound.projectId || bound.id) : proj.id;
  const list = [];
  for (let i = 0; i < tasks.length; i += 1) {
    const t = tasks[i];
    if (!t) continue;
    if ((t.projectId || t.id) === effectiveKey || (proj.taskId && t.id === proj.taskId)) {
      list.push(t);
    }
  }
  return list;
}

function CanvasProjectNodeImpl({
  proj,
  stageZIndex = 1,
  projectsCount,
  isSelectedProj,
  isClickedProj,
  isDraggingProj,
  isDraggingDockProj,
  isNewlyAddedProj,
  isActiveProj,
  tasks,
  scenes,
  config,
  concurrency,
  videoModelOptions,
  isStackOpenProp,
  confirmDeleteStackTaskId,
  isRenamingProj,
  renamingCanvasName,
  isPendingDeleteProj,
  projectTextareaRefs,
  handlersRef
}) {
  const handlers = handlersRef.current;
  const pStats = handlers.getProjectMediaStats(proj);
  const isDockExpanded = Boolean(isClickedProj);

  // Lazy unmount collapsed composer DOM after collapse transition completes (keeps 20-node canvas snappy)
  const [dockMounted, setDockMounted] = useState(isDockExpanded);
  useEffect(() => {
    if (isDockExpanded) {
      setDockMounted(true);
      return;
    }
    const timer = setTimeout(() => setDockMounted(false), 320);
    return () => clearTimeout(timer);
  }, [isDockExpanded]);
  const shouldRenderDock = isDockExpanded || dockMounted;

  // Non-retracting surface flood transition state (expands outward from top-right and stays rendered)
  const boundTask = proj.taskId ? tasks.find((t) => t.id === proj.taskId) || null : null;
  const isShowingTask = proj.viewMode === "task" && !!boundTask;
  const cardFrameStyle = handlers.getAspectFrameStyle(isShowingTask && boundTask?.aspectRatio ? boundTask.aspectRatio : proj.aspectRatio);
  const taskMeta = isShowingTask
    ? STATUS_META[boundTask.status] || { label: boundTask.status, color: "#9ca3af" }
    : null;
  const effectiveGroupKey = isShowingTask && boundTask ? (boundTask.projectId || boundTask.id) : proj.id;
  const projGroupTasks = tasks
    .filter((t) => (t.projectId || t.id) === effectiveGroupKey)
    .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));
  const projHistoryTasks = projGroupTasks.filter((t) => t.status !== "failed" && t.status !== "canceled");
  const hasVideoStack = projHistoryTasks.length >= 2;
  const isStackOpen = hasVideoStack && Boolean(isStackOpenProp);
  const hasActiveProjectTask =
    projGroupTasks.some((t) => isTaskInProgress(t)) ||
    (boundTask ? isTaskInProgress(boundTask) : false);
  const isProjectGenerating = Boolean(proj.submitting) || hasActiveProjectTask;

  // Mode & permanent lock rule: once submitted/generated, generation mode can no longer be switched
  const effectiveMode =
    boundTask?.generationMode === "offline" || projGroupTasks.some((t) => t.generationMode === "offline")
      ? "offline"
      : boundTask?.generationMode === "realtime" || projGroupTasks.some((t) => t.generationMode === "realtime")
        ? "realtime"
        : proj.generationMode === "offline"
          ? "offline"
          : "realtime";
  const isOfflineMode = effectiveMode === "offline";
  const isModeLocked = Boolean(proj.modeLocked || proj.submitting || proj.taskId || projGroupTasks.length > 0);
  const windowHours = (() => {
    const n = Math.round(Number(proj.completionWindowHours));
    return Number.isFinite(n) && n >= 1 ? Math.min(168, n) : DEFAULT_OFFLINE_WINDOW_HOURS;
  })();

  const isOfflineTaskRunning = Boolean(
    isShowingTask &&
    boundTask?.generationMode === "offline" &&
    boundTask.status !== "succeeded" &&
    boundTask.status !== "failed" &&
    boundTask.status !== "canceled"
  );
  const [offlineNowTick, setOfflineNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!isOfflineTaskRunning || !boundTask?.batchExpiresAt) return;
    setOfflineNowTick(Date.now());
    const timer = setInterval(() => setOfflineNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [isOfflineTaskRunning, boundTask?.batchExpiresAt]);

  const [surfaceBase, setSurfaceBase] = useState(effectiveMode);
  const [surfaceWave, setSurfaceWave] = useState(null);
  const waveTimerRef = useRef(null);
  useEffect(() => {
    if (!waveTimerRef.current) {
      setSurfaceBase(effectiveMode);
    }
  }, [effectiveMode]);
  useEffect(() => {
    return () => {
      if (waveTimerRef.current) clearTimeout(waveTimerRef.current);
    };
  }, []);

  const handleToggleGenerationMode = (e) => {
    e.stopPropagation();
    if (isModeLocked) return;
    const prevMode = isOfflineMode ? "offline" : "realtime";
    const nextMode = isOfflineMode ? "realtime" : "offline";
    if (waveTimerRef.current) clearTimeout(waveTimerRef.current);
    setSurfaceBase(prevMode);
    setSurfaceWave({ key: Date.now(), mode: nextMode });
    waveTimerRef.current = setTimeout(() => {
      setSurfaceBase(nextMode);
      setSurfaceWave(null);
      waveTimerRef.current = null;
    }, 600);
    handlers.onUpdateProject(proj.id, { generationMode: nextMode });
  };

  return h(
    "div",
    {
      "data-project-stage-id": proj.id,
      className: `sv-canvas-stage ${isSelectedProj ? "active-project" : ""} ${isDraggingProj ? "dragging-node" : ""} ${isNewlyAddedProj ? "newly-added" : ""} ${isOfflineMode ? "offline-project" : ""}`,
      style: {
        left: `${Math.round(proj.x) - 340}px`,
        top: `${Math.round(proj.y) - 290}px`,
        zIndex: stageZIndex
      },
      onMouseDown: (e) => {
        if (
          !e.target ||
          !e.target.closest ||
          !e.target.closest(".sv-node-header, .sv-node-card, .sv-dock-wrap, .sv-node-delete-confirm")
        ) {
          return;
        }
        handlers.onSelectProject(proj.id);
      },
      onDragOver: (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        if (!isDraggingDockProj) handlers.onSetDraggingDockProjectId(proj.id);
      },
      onDragLeave: (e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget)) {
          handlers.onSetDraggingDockProjectId((prev) => (prev === proj.id ? null : prev));
        }
      },
      onDrop: (e) => handlers.onDropOnProject(proj.id, e)
    },

    // Upper: Video Node Card
    h(
      "div",
      { className: "sv-node-wrap" },
      h(
        "div",
        {
          className: "sv-node-header draggable",
          style: { width: cardFrameStyle.width, maxWidth: cardFrameStyle.width, margin: "0 auto" },
          title: "按住拖动可移动此视频工程 · 右键重命名或删除",
          onMouseDown: (e) => handlers.onStartNodeDrag(proj, e),
          onContextMenu: (e) => handlers.onOpenNodeContextMenu(proj, e)
        },
        h(
          "div",
          { className: "sv-node-title", style: { flex: 1, minWidth: 0, overflow: "hidden" } },
          h("span", { className: "sv-drag-grip" }, "⋮⋮"),
          isOfflineMode
            ? h(
                "svg",
                {
                  width: 11,
                  height: 11,
                  viewBox: "0 0 24 24",
                  fill: "currentColor",
                  stroke: "none",
                  style: { color: "#a78bfa", flexShrink: 0 },
                  "aria-hidden": "true"
                },
                h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
              )
            : h("span", { style: { fontSize: "10px", color: "#60a5fa", flexShrink: 0 } }, "▶"),
          isRenamingProj
            ? h("input", {
                className: "sv-proj-rename-input",
                style: { width: "124px" },
                type: "text",
                autoFocus: true,
                value: renamingCanvasName,
                onMouseDown: (e) => e.stopPropagation(),
                onClick: (e) => e.stopPropagation(),
                onChange: (e) => handlers.onChangeRenamingCanvasName(e.target.value),
                onBlur: () => handlers.onCommitRenameCanvasProject(proj, renamingCanvasName),
                onKeyDown: (e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handlers.onCommitRenameCanvasProject(proj, renamingCanvasName);
                  } else if (e.key === "Escape") {
                    handlers.onCancelRenameCanvasProject();
                  }
                }
              })
            : h(
                "span",
                {
                  style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                  title: "双击重命名此工程",
                  onDoubleClick: (e) => {
                    e.stopPropagation();
                    handlers.onStartRenameCanvasProject(proj);
                  }
                },
                proj.name || `视频工程 ${proj.seq}`
              )
        ),
        isShowingTask && boundTask.videoUrl
          ? h(
              "button",
              {
                className: "sv-node-download-btn",
                type: "button",
                title: "下载视频（默认保存到桌面，可在设置中修改位置）",
                "aria-label": "下载视频",
                onMouseDown: (e) => e.stopPropagation(),
                onClick: (e) => {
                  e.stopPropagation();
                  handlers.onExportTaskToFolder(boundTask);
                }
              },
              h(
                "svg",
                {
                  width: 15,
                  height: 15,
                  viewBox: "0 0 24 24",
                  fill: "none",
                  stroke: "currentColor",
                  strokeWidth: 2,
                  strokeLinecap: "round",
                  strokeLinejoin: "round"
                },
                h("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }),
                h("polyline", { points: "7 10 12 15 17 10" }),
                h("line", { x1: 12, y1: 15, x2: 12, y2: 3 })
              )
            )
          : null
      ),

      h(
        "div",
        { className: "sv-node-frame-row" },
        h(
          "div",
          {
            className: `sv-node-card ${isShowingTask && boundTask.status === "succeeded" && boundTask.videoUrl ? "has-video" : ""} ${isDraggingDockProj ? "drop-target" : ""} ${isOfflineMode ? "offline-card" : ""}`,
            style: cardFrameStyle,
            onMouseDown: (e) => handlers.onStartNodeDrag(proj, e, true),
            onContextMenu: (e) => handlers.onOpenNodeContextMenu(proj, e)
          },
          h("span", { className: "sv-node-ratio-tag" }, isShowingTask && boundTask?.aspectRatio ? boundTask.aspectRatio : proj.aspectRatio),
          hasVideoStack
            ? h(
                React.Fragment,
                null,
                h(
                  "button",
                  {
                    type: "button",
                    className: `sv-node-stack-btn ${isStackOpen ? "open" : ""}`,
                    title: isStackOpen
                      ? "收起历史生成视频"
                      : `查看本工程历史生成的 ${projHistoryTasks.length} 个视频`,
                    onMouseDown: (e) => e.stopPropagation(),
                    onClick: (e) => {
                      e.stopPropagation();
                      handlers.onToggleStackOpen(proj.id);
                    }
                  },
                  h(
                    "svg",
                    {
                      width: 13,
                      height: 13,
                      viewBox: "0 0 24 24",
                      fill: "none",
                      stroke: "currentColor",
                      strokeWidth: 2,
                      strokeLinecap: "round",
                      strokeLinejoin: "round"
                    },
                    h("polygon", { points: "12 2 2 7 12 12 22 7 12 2" }),
                    h("polyline", { points: "2 12 12 17 22 12" }),
                    h("polyline", { points: "2 17 12 22 22 17" })
                  ),
                  h("span", { className: "sv-node-stack-badge" }, String(projHistoryTasks.length))
                ),
                isStackOpen
                  ? h(
                      "div",
                      {
                        className: "sv-node-stack-panel open",
                        onMouseDown: (e) => e.stopPropagation(),
                        onClick: (e) => e.stopPropagation()
                      },
                      h(
                        "div",
                        { className: "sv-node-stack-head" },
                        h("span", null, `已生成视频堆栈 (${projHistoryTasks.length})`),
                        h(
                          "button",
                          {
                            type: "button",
                            className: "sv-icon-btn",
                            style: { width: "20px", height: "20px", fontSize: "13px" },
                            title: "收起",
                            onClick: () => handlers.onCloseStackPanel(proj.id)
                          },
                          "×"
                        )
                      ),
                      h(
                        "div",
                        { className: "sv-node-stack-list" },
                        projHistoryTasks.map((ht, hIdx) => {
                          const htMeta = STATUS_META[ht.status] || { label: ht.status, color: "#9ca3af" };
                          const isCurrent = isShowingTask && boundTask?.id === ht.id;
                          const isConfirmDel = confirmDeleteStackTaskId === ht.id;
                          return h(
                            "div",
                            {
                              key: ht.id,
                              role: "button",
                              tabIndex: 0,
                              className: `sv-node-stack-item ${isCurrent ? "active" : ""}`,
                              onClick: () => {
                                handlers.onSetConfirmDeleteStackTaskId("");
                                handlers.onUpdateProject(proj.id, { taskId: ht.id, viewMode: "task" });
                              }
                            },
                            h(
                              "div",
                              { className: "sv-node-stack-thumb" },
                              ht.status === "succeeded" && ht.videoUrl
                                ? h("video", { src: ht.videoUrl, muted: true, preload: "metadata" })
                                : h("span", { style: { color: htMeta.color } }, ht.status === "failed" ? "!" : "▶")
                            ),
                            h(
                              "div",
                              { style: { flex: 1, minWidth: 0 } },
                              h(
                                "div",
                                { style: { display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 600, color: "#e5e7eb" } },
                                h("span", null, `#${projHistoryTasks.length - hIdx}`),
                                hIdx === 0
                                  ? h("span", { style: { fontSize: "9.5px", padding: "0 4px", borderRadius: "4px", background: "rgba(59,130,246,0.28)", color: "#93c5fd" } }, "最新")
                                  : null,
                                h("span", { style: { fontSize: "10.5px", color: htMeta.color, marginLeft: "auto" } }, htMeta.label)
                              ),
                              h(
                                "div",
                                { style: { fontSize: "10.5px", color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "2px" } },
                                `${ht.duration || 5}s · ${ht.aspectRatio || "16:9"} · ${ht.prompt || ""}`
                              )
                            ),
                            isConfirmDel
                              ? h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "sv-btn sm danger",
                                    style: { padding: "2px 6px", fontSize: "10px", flexShrink: 0 },
                                    onClick: (e) => handlers.onDeleteSingleTaskFromStack(proj.id, ht, e)
                                  },
                                  "确认删"
                                )
                              : h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "sv-icon-btn",
                                    style: { width: "20px", height: "20px", fontSize: "12px", flexShrink: 0, color: "#9ca3af" },
                                    title: "仅删除此条视频",
                                    onClick: (e) => {
                                      e.stopPropagation();
                                      handlers.onSetConfirmDeleteStackTaskId(ht.id);
                                    }
                                  },
                                  "×"
                                )
                          );
                        })
                      )
                    )
                  : null
              )
            : null,
          isShowingTask && boundTask.status === "succeeded" && boundTask.videoUrl
            ? h("video", {
                key: boundTask.id,
                className: "sv-node-video",
                src: boundTask.videoUrl,
                controls: true,
                playsInline: true,
                preload: "metadata",
                onPlay: (e) => {
                  const selfVideo = e.currentTarget;
                  try {
                    const allVideos = document.querySelectorAll("video");
                    for (const v of allVideos) {
                      if (v !== selfVideo && !v.paused) v.pause();
                    }
                  } catch {}
                  try { selfVideo.blur(); } catch {}
                },
                onPause: (e) => {
                  try { e.currentTarget.blur(); } catch {}
                }
              })
            : isShowingTask
              ? h(
                  "div",
                  { className: "sv-node-empty" },
                  h(
                    "div",
                    {
                      className: `sv-node-play-glyph ${boundTask.generationMode === "offline" && boundTask.status !== "failed" ? "is-offline-active" : ""}`,
                      style: {
                        color: taskMeta?.color || "#60a5fa",
                        ...(boundTask.status === "failed"
                          ? { borderColor: "rgba(248,113,113,0.34)", background: "rgba(239,68,68,0.1)" }
                          : {})
                      }
                    },
                    boundTask.status === "failed"
                      ? "!"
                      : boundTask.generationMode === "offline"
                        ? h(
                            "svg",
                            {
                              width: 22,
                              height: 22,
                              viewBox: "0 0 24 24",
                              fill: "currentColor",
                              stroke: "none",
                              "aria-hidden": "true"
                            },
                            h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
                          )
                        : "▶"
                  ),
                  boundTask.generationMode === "offline"
                    ? h(
                        "div",
                        { className: "sv-node-offline-chip" },
                        formatBatchRemainingLabel(
                          boundTask.batchExpiresAt,
                          boundTask.completionWindowHours || windowHours,
                          offlineNowTick
                        )
                      )
                    : null,
                  h(
                    "div",
                    { style: { fontWeight: 600, fontSize: "13.5px", color: boundTask.generationMode === "offline" && boundTask.status !== "failed" ? "#f1eeff" : (taskMeta?.color || "#e5e7eb") } },
                    taskMeta?.label || boundTask.status
                  ),
                  boundTask.error
                    ? h("div", { style: { fontSize: "11.5px", color: "#fca5a5", textAlign: "center", maxWidth: "340px" } }, localizeErrorMessage(boundTask.error))
                    : boundTask.status === "batch_paused" || boundTask.batchPauseReason === "insufficient_credits"
                      ? h(
                          "div",
                          { style: { fontSize: "11.5px", color: "#fbbf24", textAlign: "center", maxWidth: "260px", lineHeight: 1.5 } },
                          "离线批次因账户余额不足已暂停，充值后将自动恢复生成..."
                        )
                      : boundTask.generationMode === "offline"
                        ? null
                        : h(
                            "div",
                            { style: { fontSize: "11.5px", color: "#9ca3af", textAlign: "center", maxWidth: "280px", lineHeight: 1.5 } },
                            boundTask.status === "waiting"
                              ? "当前并发已满，正在等待队列中，空闲后将自动进入生成..."
                              : "正在处理中，成片完成后将自动下载并在此工程播放..."
                          ),
                  boundTask.status === "waiting"
                    ? h(
                        "button",
                        {
                          type: "button",
                          className: "sv-btn sm danger",
                          onMouseDown: (e) => e.stopPropagation(),
                          onClick: (e) => handlers.onCancelQueuedTask(boundTask.id, e)
                        },
                        "取消排队"
                      )
                    : boundTask.status === "failed" || boundTask.status === "canceled"
                      ? h(
                          "button",
                          {
                            type: "button",
                            className: "sv-btn sm primary",
                            onMouseDown: (e) => e.stopPropagation(),
                            onClick: (e) => handlers.onRetryTask(boundTask, proj.id, e)
                          },
                          "一键重试"
                        )
                      : null,
                  isOfflineTaskRunning && boundTask.status !== "batch_paused"
                    ? h(
                        "div",
                        { className: "sv-offline-progress-track", "aria-hidden": "true" },
                        h("div", { className: "sv-offline-progress-bar" })
                      )
                    : null
                )
              : h(
                  React.Fragment,
                  null,
                  h(
                    "div",
                    { className: "sv-node-empty" },
                    h(
                      "div",
                      {
                        className: "sv-node-play-glyph",
                        style: isOfflineMode
                          ? { color: "#a78bfa", borderColor: "rgba(167,139,250,0.34)", background: "rgba(139,92,246,0.1)" }
                          : { color: "#60a5fa", borderColor: "rgba(96,165,250,0.34)", background: "rgba(59,130,246,0.1)" }
                      },
                      isOfflineMode
                        ? h(
                            "svg",
                            {
                              width: 21,
                              height: 21,
                              viewBox: "0 0 24 24",
                              fill: "currentColor",
                              stroke: "none",
                              "aria-hidden": "true"
                            },
                            h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
                          )
                        : h("span", { style: { fontSize: "20px", marginLeft: "3px" } }, "▶")
                    ),
                    h(
                      "div",
                      { className: "sv-node-guide-text" },
                      h("div", null, "1.请上传图片/视频/音频参考"),
                      h("div", null, "2.输入生成画面所需的视频提示词")
                    )
                  ),
                  proj.referenceVideos.length > 0 || proj.referenceAudios.length > 0
                    ? h(
                        "div",
                        { className: "sv-node-attached-strip" },
                        proj.referenceVideos.length > 0
                          ? h("span", { className: "sv-badge", style: { flexShrink: 0 } }, `视频×${proj.referenceVideos.length} (${pStats.totalVideoDurationSec.toFixed(1)}s)`)
                          : null,
                        proj.referenceAudios.length > 0
                          ? h("span", { className: "sv-badge ok", style: { flexShrink: 0 } }, `音频×${proj.referenceAudios.length} (${pStats.totalAudioDurationSec.toFixed(1)}s)`)
                          : null
                      )
                    : null
                )
        )
      )
    ),

    // Lower: Floating Composer Card (collapsible when unselected; DOM unmounts after collapse transition)
    h(
      "div",
      { className: `sv-dock-collapse ${isDockExpanded ? "" : "collapsed"}` },
      h(
        "div",
        { className: "sv-dock-collapse-inner" },
        shouldRenderDock
          ? h(
              "div",
              {
                className: "sv-dock-wrap",
                onMouseDown: (e) => {
                  e.stopPropagation();
                  if (e.button === 0) {
                    handlers.onHideCanvasHint();
                    if (!isActiveProj) handlers.onSelectProject(proj.id);
                  }
                }
              },

              // Main Floating Composer Card
              h(
                "div",
                {
                  className: `sv-composer-card ${isDraggingDockProj ? "dragging" : ""} ${isOfflineMode ? "offline-mode" : ""}`,
                  onMouseDown: (e) => handlers.onStartNodeDrag(proj, e)
                },

                // Surface background layer: non-retracting circular flood wave renders entire composer surface
                h(
                  "div",
                  { className: "sv-composer-surface-layer", "aria-hidden": "true" },
                  h("div", { className: `sv-surface-fill sv-surface-base is-${surfaceBase}` }),
                  surfaceWave
                    ? h(
                        React.Fragment,
                        { key: surfaceWave.key },
                        h("div", { className: `sv-surface-fill sv-surface-wave is-${surfaceWave.mode}` }),
                        h("span", { className: `sv-surface-wave-crest is-${surfaceWave.mode}` })
                      )
                    : null
                ),

                // Unified Upload + Media Tray + Prompt Area
                h(
                  "div",
                  { className: "sv-composer-unified-box" },

                  // Top Action Pill Row (Single Unified Upload Button)
                  h(
                    "div",
                    { className: "sv-composer-tools" },
                    h(
                      "div",
                      { className: "sv-composer-tool-group" },
                      h(
                        "button",
                        {
                          type: "button",
                          className: "sv-tool-pill",
                          title: `上传参考素材（图片 ${pStats.totalImageRefs}/${MAX_REFS} · 视频 ${proj.referenceVideos.length}/${MAX_VIDEO_REFS} · 音频 ${proj.referenceAudios.length}/${MAX_AUDIO_REFS}）`,
                          onClick: () => handlers.onTriggerUploadForProject(proj.id, "media")
                        },
                        pStats.totalAllMedia > 0 ? `+ 上传素材 (${pStats.totalAllMedia})` : "+ 上传素材"
                      )
                    )
                  ),

                  // Compact Media Tray
                  pStats.totalAllMedia > 0
                    ? h(
                        "div",
                        { className: "sv-dock-tray" },
                        h(
                          "div",
                          { className: "sv-dock-tray-row" },
                          proj.selectedScenePaths.map((sp, i) => {
                            const sc = scenes.find((x) => x.path === sp);
                            const imgIdx = i + 1;
                            const cleanName = sanitizeMentionLabel(sc?.name || sp.split(/[\\/]/).pop(), `场景${i + 1}`);
                            return h(
                              "span",
                              {
                                key: sp,
                                className: "sv-dock-img-thumb",
                                title: `${cleanName}\n点击向提示词插入 @Image${imgIdx}(${cleanName})`,
                                onClick: () => handlers.onInsertTextAtProjectPrompt(proj, `@Image${imgIdx}(${cleanName}) `)
                              },
                              sc ? h("img", { src: sc.url, alt: sc.name }) : null,
                              h("button", { type: "button", className: "sv-dock-img-thumb-x", title: "移除图片", onClick: (e) => { e.stopPropagation(); handlers.onToggleSceneForProject(proj.id, sp); } }, "×")
                            );
                          }),
                          proj.productImages.map((item, idx) => {
                            const imgIdx = proj.selectedScenePaths.length + idx + 1;
                            const cleanName = sanitizeMentionLabel(item.name, `参考图${idx + 1}`);
                            const tag = item.angle ? `${cleanName}-${sanitizeMentionLabel(item.angle, item.angle)}` : cleanName;
                            return h(
                              "span",
                              {
                                key: item.id,
                                className: "sv-dock-img-thumb",
                                title: `${cleanName}\n点击向提示词插入 @Image${imgIdx}(${tag})`,
                                onClick: () => handlers.onInsertTextAtProjectPrompt(proj, `@Image${imgIdx}(${tag}) `)
                              },
                              h("img", { src: item.previewUrl || item.dataUrl, alt: item.name }),
                              h("button", { type: "button", className: "sv-dock-img-thumb-x", title: "移除图片", onClick: (e) => { e.stopPropagation(); handlers.onRemoveProductImageForProject(proj.id, item.id); } }, "×")
                            );
                          }),
                          proj.referenceVideos.map((v, idx) =>
                            h(
                              "span",
                              {
                                key: v.id,
                                className: "sv-dock-chip clickable",
                                title: `${v.name}\n点击插入 @Video${idx + 1}`,
                                onClick: () => handlers.onInsertTextAtProjectPrompt(proj, `@Video${idx + 1}(${sanitizeMentionLabel(v.name, `参考视频${idx + 1}`)}) `)
                              },
                              h("span", { style: { color: "#a78bfa", fontWeight: 700, paddingLeft: "3px" } }, `Video${idx + 1}`),
                              h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, `${v.name}${v.durationSec ? ` (${v.durationSec.toFixed(1)}s)` : ""}`),
                              h("button", { type: "button", className: "sv-dock-chip-x", onClick: (e) => { e.stopPropagation(); handlers.onRemoveVideoForProject(proj.id, v.id); } }, "×")
                            )
                          ),
                          proj.referenceAudios.map((a, idx) =>
                            h(
                              "span",
                              {
                                key: a.id,
                                className: "sv-dock-chip clickable",
                                title: `${a.name}\n点击插入 @Audio${idx + 1}`,
                                onClick: () => handlers.onInsertTextAtProjectPrompt(proj, `@Audio${idx + 1}(${sanitizeMentionLabel(a.name, `参考音频${idx + 1}`)}) `)
                              },
                              h("span", { style: { color: "#34d399", fontWeight: 700, paddingLeft: "3px" } }, `Audio${idx + 1}`),
                              h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, `${a.name}${a.durationSec ? ` (${a.durationSec.toFixed(1)}s)` : ""}`),
                              h("button", { type: "button", className: "sv-dock-chip-x", onClick: (e) => { e.stopPropagation(); handlers.onRemoveAudioForProject(proj.id, a.id); } }, "×")
                            )
                          )
                        )
                      )
                    : null,

                  // Prompt Textarea Box with Top-Right Three-Bar Expand Icon
                  h(
                    "div",
                    { className: "sv-dock-prompt-box" },
                    h(
                      "button",
                      {
                        type: "button",
                        className: "sv-prompt-expand-btn",
                        title: "总览和修改提示词内容",
                        onClick: () => handlers.onOpenProjectPromptEditor(proj)
                      },
                      h(
                        "svg",
                        {
                          width: 14,
                          height: 14,
                          viewBox: "0 0 16 16",
                          fill: "none",
                          stroke: "currentColor",
                          strokeWidth: 1.7,
                          strokeLinecap: "round"
                        },
                        h("line", { x1: 2.5, y1: 4, x2: 13.5, y2: 4 }),
                        h("line", { x1: 2.5, y1: 8, x2: 13.5, y2: 8 }),
                        h("line", { x1: 2.5, y1: 12, x2: 13.5, y2: 12 })
                      )
                    ),
                    h(MentionPromptTextarea, {
                      className: "sv-dock-textarea",
                      value: proj.prompt,
                      mentionItems: buildProjectMentionItems(proj, scenes),
                      popoverPlacement: "above",
                      onRefReady: (node) => {
                        if (node) projectTextareaRefs.current[proj.id] = node;
                        else delete projectTextareaRefs.current[proj.id];
                      },
                      placeholder: `描述你想要生成的画面（最多 ${MAX_PROMPT_CHARS} 字符），输入 @ 可引用参考图/视频/音频，或拖入素材...`,
                      onChange: (val) => handlers.onUpdateProject(proj.id, { prompt: val })
                    }),
                    proj.prompt.length > 0
                      ? h(
                          "span",
                          {
                            className: `sv-prompt-char-counter ${proj.prompt.length > MAX_PROMPT_CHARS ? "danger" : proj.prompt.length > Math.floor(MAX_PROMPT_CHARS * 0.9) ? "warn" : ""}`
                          },
                          `${proj.prompt.length} / ${MAX_PROMPT_CHARS}`
                        )
                      : null
                  )
                ),

                // Bottom Compact Params & Submit
                h(
                  "div",
                  { className: "sv-composer-footer" },
                  h(
                    "div",
                    { className: "sv-param-bar" },
                    h(ComposerParamSelect, {
                      title: "切换视频 API 与模型（可在「设置」中添加更多视频 API 密钥）",
                      maxWidth: "110px",
                      menuMinWidth: "176px",
                      value: (() => {
                        const curKey = `${proj.providerId || config?.activeProviderId || "sandai-cn"}::${proj.model || config?.model || "magi-2"}`;
                        return videoModelOptions.some((o) => o.key === curKey)
                          ? curKey
                          : videoModelOptions[0]?.key || curKey;
                      })(),
                      options: [
                        ...videoModelOptions.map((opt) => ({
                          value: opt.key,
                          displayLabel: `✦ ${opt.label}`,
                          label: `✦ ${opt.label}${opt.hasApiKey ? "" : " (未配密钥)"}`
                        })),
                        { value: "__manage_api__", label: "+ 管理/添加视频 API 密钥...", dividerAbove: true }
                      ],
                      onChange: (val) => {
                        if (val === "__manage_api__") {
                          handlers.onOpenSettings();
                          return;
                        }
                        const [pid, mdl] = String(val).split("::");
                        if (pid && mdl) {
                          handlers.onUpdateProject(proj.id, { providerId: pid, model: mdl });
                        }
                      }
                    }),
                    h(ComposerParamSelect, {
                      title: "画幅比例",
                      menuMinWidth: "82px",
                      value: proj.aspectRatio,
                      options: ["16:9", "9:16", "1:1", "4:3", "3:4"].map((r) => ({ value: r, label: r })),
                      onChange: (val) => handlers.onUpdateProject(proj.id, { aspectRatio: val })
                    }),
                    h(ComposerParamSelect, {
                      title: "分辨率",
                      menuMinWidth: "86px",
                      value: proj.resolution,
                      options: [{ value: "1080p", label: "1080P" }],
                      onChange: (val) => handlers.onUpdateProject(proj.id, { resolution: val })
                    }),
                    h(ComposerDurationSlider, {
                      title: `视频时长（${MIN_DURATION}-${MAX_DURATION}秒，点击拖动进度条调节）`,
                      value: proj.durationInput,
                      min: MIN_DURATION,
                      max: MAX_DURATION,
                      onChange: (val) => handlers.onDurationChangeForProject(proj.id, val)
                    }),
                    h(
                      "button",
                      {
                        type: "button",
                        className: `sv-tool-pill ${proj.generateAudio ? "active" : ""}`,
                        title: proj.generateAudio ? "已开启：同步生成音频" : "已关闭：静音视频",
                        onClick: () => handlers.onUpdateProject(proj.id, (p) => ({ ...p, generateAudio: !p.generateAudio }))
                      },
                      proj.generateAudio ? "🔊 有声" : "🔇 静音"
                    ),
                    isOfflineMode
                      ? h(ComposerParamSelect, {
                          prefix: "等待",
                          title: "离线最大等待时间窗口（1-168小时，默认2小时；超时未完成自动全额退款）",
                          disabled: isProjectGenerating,
                          menuMinWidth: "88px",
                          value: String(windowHours),
                          options: (OFFLINE_WINDOW_OPTIONS.includes(windowHours)
                            ? OFFLINE_WINDOW_OPTIONS
                            : [windowHours, ...OFFLINE_WINDOW_OPTIONS].sort((a, b) => a - b)
                          ).map((hrs) => ({ value: String(hrs), label: `${hrs}h` })),
                          onChange: (val) => {
                            const hVal = Math.max(1, Math.min(168, Math.round(Number(val) || DEFAULT_OFFLINE_WINDOW_HOURS)));
                            handlers.onUpdateProject(proj.id, { completionWindowHours: hVal });
                          }
                        })
                      : null
                  ),

                  (() => {
                    const isInputBlocked = isProjectInputInsufficient(proj);
                    const isGenerateDisabled = isProjectGenerating || isInputBlocked;
                    return h(
                      "button",
                      {
                        type: "button",
                        className: `sv-submit-pill${isOfflineMode ? " offline" : ""}${isProjectGenerating ? " generating" : ""}${!isProjectGenerating && isInputBlocked ? " blocked" : ""}`,
                        disabled: isGenerateDisabled,
                        title: isProjectGenerating
                          ? `「视频工程 ${proj.seq}」正在生成中，无法重复点击`
                          : isInputBlocked
                            ? "请先输入提示词，或添加至少 2 张参考图 / 参考视频 / 参考音频"
                            : isOfflineMode
                              ? `以离线模式（最大等待 ${windowHours}h）提交「视频工程 ${proj.seq}」`
                              : `提交「视频工程 ${proj.seq}」生成视频（需鼠标点击）`,
                        onKeyDown: (e) => {
                          if (e.key === "Enter" || e.key === " ") e.preventDefault();
                        },
                        onClick: () => {
                          if (isGenerateDisabled) return;
                          handlers.onGenerateForProject(proj.id);
                        }
                      },
                      isProjectGenerating
                        ? isOfflineMode
                          ? "离线生成中..."
                          : "生成中..."
                        : isOfflineMode
                          ? h(
                              React.Fragment,
                              null,
                              h(
                                "svg",
                                {
                                  width: 13,
                                  height: 13,
                                  viewBox: "0 0 24 24",
                                  fill: "currentColor",
                                  stroke: "none",
                                  style: { flexShrink: 0 },
                                  "aria-hidden": "true"
                                },
                                h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
                              ),
                              h("span", null, "离线生成")
                            )
                          : concurrency.active >= concurrency.max
                            ? `⚡ 排队生成 (${concurrency.active}/${concurrency.max})`
                            : "⚡ 生成视频"
                    );
                  })()
                ),

                // Seamless Gradient Top-Right Corner Mode Switch (clipped to card radius; below @mention popover)
                h(
                  "div",
                  { className: "sv-composer-corner-layer" },
                  h(
                    "div",
                    {
                      role: "button",
                      tabIndex: isModeLocked ? -1 : 0,
                      "aria-disabled": isModeLocked ? "true" : "false",
                      className: `sv-mode-corner ${isOfflineMode ? "is-offline" : "is-realtime"} ${isModeLocked ? "locked" : ""}`,
                      title: isModeLocked
                        ? `当前工程已锁定为「${isOfflineMode ? "离线生成" : "实时生成"}」模式，提交生成后不可切换`
                        : isOfflineMode
                          ? "当前：离线生成 · 点击右上角切换为实时生成"
                          : "当前：实时生成 · 点击右上角切换为离线生成",
                      onMouseDown: (e) => e.stopPropagation(),
                      onClick: handleToggleGenerationMode,
                      onKeyDown: (e) => {
                        if (isModeLocked) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleToggleGenerationMode(e);
                        }
                      }
                    },
                    h(
                      "span",
                      { className: "sv-mode-corner-label" },
                      isModeLocked
                        ? h(
                            "svg",
                            {
                              width: 9,
                              height: 9,
                              viewBox: "0 0 24 24",
                              fill: "none",
                              stroke: "currentColor",
                              strokeWidth: 2.4,
                              strokeLinecap: "round",
                              strokeLinejoin: "round",
                              className: "sv-mode-corner-icon"
                            },
                            h("rect", { x: 4, y: 11, width: 16, height: 10, rx: 2 }),
                            h("path", { d: "M8 11V7a4 4 0 0 1 8 0v4" })
                          )
                        : isOfflineMode
                          ? h(
                              "svg",
                              {
                                width: 11,
                                height: 11,
                                viewBox: "0 0 24 24",
                                fill: "none",
                                stroke: "currentColor",
                                strokeWidth: 2.1,
                                strokeLinecap: "round",
                                strokeLinejoin: "round",
                                className: "sv-mode-corner-icon"
                              },
                              h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
                            )
                          : h(
                              "svg",
                              {
                                width: 11,
                                height: 11,
                                viewBox: "0 0 24 24",
                                fill: "none",
                                stroke: "currentColor",
                                strokeWidth: 2.1,
                                strokeLinecap: "round",
                                strokeLinejoin: "round",
                                className: "sv-mode-corner-icon"
                              },
                              h("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" })
                            ),
                      h("span", null, isOfflineMode ? "离线" : "实时")
                    )
                  )
                )
              )
            )
          : null
      )
    ),

    // In-Node Delete Confirmation Overlay
    isPendingDeleteProj
      ? h(
          "div",
          {
            className: "sv-node-confirm-overlay",
            onMouseDown: (e) => e.stopPropagation(),
            onMouseUp: (e) => e.stopPropagation(),
            onClick: (e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) handlers.onCancelPendingDelete();
            }
          },
          h(
            "div",
            { className: "sv-node-confirm-box" },
            h(
              "div",
              { className: "sv-node-confirm-head" },
              h("span", null, `确认删除「视频工程 ${proj.seq}」？`),
              h("button", { className: "sv-icon-btn", type: "button", onClick: handlers.onCancelPendingDelete }, "×")
            ),
            h(
              "div",
              { className: "sv-node-confirm-body" },
              h("div", null, "该工程包含尚未清空的创作内容："),
              h(
                "div",
                { style: { marginTop: "6px", padding: "7px 9px", borderRadius: "8px", background: "rgba(255,255,255,0.05)", color: "#fbbf24" } },
                [
                  String(proj.prompt || "").trim() ? "提示词文本" : null,
                  proj.selectedScenePaths.length > 0 ? `${proj.selectedScenePaths.length} 张场景图片` : null,
                  proj.productImages.length > 0 ? `${proj.productImages.length} 张产品参考图` : null,
                  proj.referenceVideos.length > 0 ? `${proj.referenceVideos.length} 段参考视频` : null,
                  proj.referenceAudios.length > 0 ? `${proj.referenceAudios.length} 段参考音频` : null
                ]
                  .filter(Boolean)
                  .join(" · ")
              ),
              h("div", { style: { marginTop: "6px", fontSize: "11px", color: "#9ca3af" } }, "删除画布节点不会删除后端已生成的历史任务记录。")
            ),
            h(
              "div",
              { className: "sv-node-confirm-foot" },
              h("button", { className: "sv-btn sm", type: "button", onClick: handlers.onCancelPendingDelete }, "取消"),
              h(
                "button",
                {
                  className: "sv-btn sm danger",
                  type: "button",
                  onClick: () => handlers.onConfirmPendingDelete(proj.id)
                },
                "确认删除"
              )
            )
          )
        )
      : null
  );
}

const CanvasProjectNode = React.memo(CanvasProjectNodeImpl, (prev, next) => {
  if (
    prev.proj !== next.proj ||
    prev.stageZIndex !== next.stageZIndex ||
    prev.projectsCount !== next.projectsCount ||
    prev.isSelectedProj !== next.isSelectedProj ||
    prev.isClickedProj !== next.isClickedProj ||
    prev.isDraggingProj !== next.isDraggingProj ||
    prev.isDraggingDockProj !== next.isDraggingDockProj ||
    prev.isNewlyAddedProj !== next.isNewlyAddedProj ||
    prev.isActiveProj !== next.isActiveProj ||
    prev.isStackOpenProp !== next.isStackOpenProp ||
    prev.confirmDeleteStackTaskId !== next.confirmDeleteStackTaskId ||
    prev.isRenamingProj !== next.isRenamingProj ||
    prev.renamingCanvasName !== next.renamingCanvasName ||
    prev.isPendingDeleteProj !== next.isPendingDeleteProj ||
    prev.config !== next.config ||
    prev.videoModelOptions !== next.videoModelOptions ||
    prev.scenes !== next.scenes
  ) {
    return false;
  }
  if (prev.concurrency !== next.concurrency) {
    const prevFull = prev.concurrency.active >= prev.concurrency.max;
    const nextFull = next.concurrency.active >= next.concurrency.max;
    if (prevFull !== nextFull || (nextFull && prev.concurrency.active !== next.concurrency.active)) {
      return false;
    }
  }
  if (prev.tasks !== next.tasks) {
    const prevRel = getNodeRelevantTasks(prev.tasks, prev.proj);
    const nextRel = getNodeRelevantTasks(next.tasks, next.proj);
    if (prevRel.length !== nextRel.length) return false;
    for (let i = 0; i < prevRel.length; i += 1) {
      if (prevRel[i] !== nextRel[i]) return false;
    }
  }
  return true;
});
