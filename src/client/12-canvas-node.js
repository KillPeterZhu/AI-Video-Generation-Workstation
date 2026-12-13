// ============================================================================
// 分区：画布视频工程节点卡片（标题栏、视频播放器、历史堆栈、参数生成台、删除确认）
// ============================================================================

function CanvasProjectNode({
  proj,
  projectsCount,
  isSelectedProj,
  activeProjectId,
  clickedProjectId,
  draggingProjectId,
  draggingDockProjectId,
  newlyAddedProjectId,
  tasks,
  scenes,
  config,
  concurrency,
  videoModelOptions,
  quickPrompts,
  openStackMap,
  confirmDeleteStackTaskId,
  renamingCanvasProjId,
  renamingCanvasName,
  pendingDeleteProject,
  projectTextareaRefs,
  getProjectMediaStats,
  getAspectFrameStyle,
  onSetDraggingDockProjectId,
  onDropOnProject,
  onStartNodeDrag,
  onOpenNodeContextMenu,
  onStartRenameCanvasProject,
  onChangeRenamingCanvasName,
  onCommitRenameCanvasProject,
  onCancelRenameCanvasProject,
  onReuseTaskForProject,
  onExportTaskToFolder,
  onUpdateProject,
  onSelectProject,
  onOpenAssetsDrawer,
  onToggleStackOpen,
  onCloseStackPanel,
  onSetConfirmDeleteStackTaskId,
  onDeleteSingleTaskFromStack,
  onCancelQueuedTask,
  onRetryTask,
  onAddProjectNode,
  onHideCanvasHint,
  onBookmarkPromptFromProject,
  onOpenQuickPromptModal,
  onTriggerUploadForProject,
  onQuotePromptToAgent,
  onOpenProjectPromptEditor,
  onInsertTextAtProjectPrompt,
  onToggleSceneForProject,
  onRemoveProductImageForProject,
  onRemoveVideoForProject,
  onRemoveAudioForProject,
  onOpenSettings,
  onDurationChangeForProject,
  onGenerateForProject,
  onCancelPendingDelete,
  onConfirmPendingDelete,
  onSetInfoMsg
}) {
  const pStats = getProjectMediaStats(proj);
  const hasDockContent = pStats.totalAllMedia > 0 || Boolean(proj.prompt && proj.prompt.trim());
  const isDockExpanded = hasDockContent || clickedProjectId === proj.id;
  const boundTask = proj.taskId ? tasks.find((t) => t.id === proj.taskId) || null : null;
  const isShowingTask = proj.viewMode === "task" && !!boundTask;
  const cardFrameStyle = getAspectFrameStyle(isShowingTask && boundTask?.aspectRatio ? boundTask.aspectRatio : proj.aspectRatio);
  const taskMeta = isShowingTask
    ? STATUS_META[boundTask.status] || { label: boundTask.status, color: "#9ca3af" }
    : null;
  const effectiveGroupKey = isShowingTask && boundTask ? (boundTask.projectId || boundTask.id) : proj.id;
  const projHistoryTasks = tasks
    .filter((t) => (t.projectId || t.id) === effectiveGroupKey)
    .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));
  const hasVideoStack = projHistoryTasks.length >= 2;
  const isStackOpen = hasVideoStack && Boolean(openStackMap[proj.id]);

  return h(
    "div",
    {
      "data-project-stage-id": proj.id,
      className: `sv-canvas-stage ${isSelectedProj ? "active-project" : ""} ${draggingProjectId === proj.id ? "dragging-node" : ""} ${newlyAddedProjectId === proj.id ? "newly-added" : ""}`,
      style: {
        left: `${Math.round(proj.x) - 340}px`,
        top: `${Math.round(proj.y) - 290}px`
      },
      onMouseDown: () => {
        if (onSelectProject) onSelectProject(proj.id);
      },
      onDragOver: (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        if (draggingDockProjectId !== proj.id) onSetDraggingDockProjectId(proj.id);
      },
      onDragLeave: (e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget)) {
          onSetDraggingDockProjectId((prev) => (prev === proj.id ? null : prev));
        }
      },
      onDrop: (e) => onDropOnProject(proj.id, e)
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
          onMouseDown: (e) => onStartNodeDrag(proj, e),
          onContextMenu: (e) => onOpenNodeContextMenu(proj, e)
        },
        h(
          "div",
          { className: "sv-node-title", style: { minWidth: 0, overflow: "hidden" } },
          h("span", { className: "sv-drag-grip" }, "⋮⋮"),
          h("span", { style: { fontSize: "10px", color: isSelectedProj ? "#60a5fa" : "#9ca3af", flexShrink: 0 } }, "▶"),
          renamingCanvasProjId === proj.id
            ? h("input", {
                className: "sv-proj-rename-input",
                style: { width: "124px" },
                type: "text",
                autoFocus: true,
                value: renamingCanvasName,
                onMouseDown: (e) => e.stopPropagation(),
                onClick: (e) => e.stopPropagation(),
                onChange: (e) => onChangeRenamingCanvasName(e.target.value),
                onBlur: () => onCommitRenameCanvasProject(proj, renamingCanvasName),
                onKeyDown: (e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onCommitRenameCanvasProject(proj, renamingCanvasName);
                  } else if (e.key === "Escape") {
                    onCancelRenameCanvasProject();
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
                    onStartRenameCanvasProject(proj);
                  }
                },
                proj.name || `视频工程 ${proj.seq}`
              ),
          taskMeta
            ? h(
                "span",
                {
                  className: "sv-badge",
                  style: { color: taskMeta.color, borderColor: taskMeta.color + "55" }
                },
                taskMeta.label
              )
            : null
        ),
        h(
          "div",
          { style: { display: "flex", gap: "5px", alignItems: "center" } },
          isShowingTask
            ? h(
                "button",
                {
                  className: "sv-btn sm",
                  type: "button",
                  onClick: () => onReuseTaskForProject(proj.id, boundTask)
                },
                "载入重做"
              )
            : null,
          isShowingTask && boundTask.videoUrl
            ? h(
                "button",
                {
                  className: "sv-btn sm primary",
                  type: "button",
                  title: "选择本机文件夹导出此视频",
                  onClick: () => onExportTaskToFolder(boundTask)
                },
                "📁 导出到..."
              )
            : null,
          isShowingTask && boundTask.videoUrl
            ? h(
                "a",
                {
                  className: "sv-btn sm",
                  href: boundTask.videoUrl,
                  download: `${boundTask.id}.mp4`,
                  style: { textDecoration: "none" }
                },
                "下载 MP4"
              )
            : null,
          isShowingTask
            ? h(
                "button",
                {
                  className: "sv-btn sm",
                  type: "button",
                  onClick: () => onUpdateProject(proj.id, { viewMode: "draft" })
                },
                "回到编辑"
              )
            : null
        )
      ),

      h(
        "div",
        { className: "sv-node-frame-row" },
        h(
          "button",
          {
            type: "button",
            className: "sv-node-plus left",
            title: "打开当前工程素材库",
            onClick: () => {
              onSelectProject(proj.id);
              onOpenAssetsDrawer();
            }
          },
          "+"
        ),
        h(
          "div",
          {
            className: `sv-node-card ${isShowingTask && boundTask.status === "succeeded" && boundTask.videoUrl ? "has-video" : ""} ${draggingDockProjectId === proj.id ? "drop-target" : ""}`,
            style: cardFrameStyle,
            onMouseDown: (e) => onStartNodeDrag(proj, e, true),
            onContextMenu: (e) => onOpenNodeContextMenu(proj, e)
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
                      onToggleStackOpen(proj.id);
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
                h(
                  "div",
                  {
                    className: `sv-node-stack-panel ${isStackOpen ? "open" : ""}`,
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
                        onClick: () => onCloseStackPanel(proj.id)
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
                            onSetConfirmDeleteStackTaskId("");
                            onUpdateProject(proj.id, { taskId: ht.id, viewMode: "task" });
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
                                onClick: (e) => onDeleteSingleTaskFromStack(proj.id, ht, e)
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
                                  onSetConfirmDeleteStackTaskId(ht.id);
                                }
                              },
                              "×"
                            )
                      );
                    })
                  )
                )
              )
            : null,
          isShowingTask && boundTask.status === "succeeded" && boundTask.videoUrl
            ? h(
                React.Fragment,
                null,
                h("video", {
                  key: boundTask.id,
                  className: "sv-node-video",
                  src: boundTask.videoUrl,
                  controls: true,
                  playsInline: true
                }),
                h(
                  "div",
                  { className: "sv-node-video-foot" },
                  h("span", null, `${boundTask.model || "magi-2"} · ${boundTask.duration}s · ${boundTask.aspectRatio}`),
                  boundTask.projectDir
                    ? h(
                        "span",
                        { style: { maxWidth: "240px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: boundTask.projectDir },
                        boundTask.projectDir
                      )
                    : null
                )
              )
            : isShowingTask
              ? h(
                  "div",
                  { className: "sv-node-empty" },
                  h(
                    "div",
                    { className: "sv-node-play-glyph", style: { color: taskMeta?.color || "#9ca3af" } },
                    boundTask.status === "failed" ? "!" : "▶"
                  ),
                  h(
                    "div",
                    { style: { fontWeight: 600, fontSize: "13px", color: taskMeta?.color || "#e5e7eb" } },
                    taskMeta?.label || boundTask.status
                  ),
                  boundTask.error
                    ? h("div", { style: { fontSize: "11.5px", color: "#fca5a5", textAlign: "center", maxWidth: "340px" } }, localizeErrorMessage(boundTask.error))
                    : h(
                        "div",
                        { style: { fontSize: "11.5px", color: "#9ca3af", textAlign: "center" } },
                        boundTask.status === "waiting"
                          ? "当前 5 路并发已满，正在等待队列中，空闲后将自动进入生成..."
                          : "Sand AI 正在处理中，成片完成后将自动下载并在此工程播放..."
                      ),
                  boundTask.status === "waiting"
                    ? h(
                        "button",
                        {
                          type: "button",
                          className: "sv-btn sm danger",
                          onMouseDown: (e) => e.stopPropagation(),
                          onClick: (e) => onCancelQueuedTask(boundTask.id, e)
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
                            onClick: (e) => onRetryTask(boundTask, proj.id, e)
                          },
                          "一键重试"
                        )
                      : null
                )
              : h(
                  React.Fragment,
                  null,
                  h(
                    "div",
                    { className: "sv-node-empty" },
                    h("div", { className: "sv-node-play-glyph" }, h("span", { style: { fontSize: "20px", marginLeft: "3px" } }, "▶")),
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
        ),
        h(
          "button",
          {
            type: "button",
            className: "sv-node-plus right",
            title: `在旁边新增一个视频工程 (${projectsCount}/${MAX_CANVAS_PROJECTS})`,
            onClick: () => onAddProjectNode(proj)
          },
          "+"
        )
      )
    ),

    // Lower: Quick Prompts One-Click Import Bar + Floating Composer Card (collapsible when empty & unfocused)
    h(
      "div",
      { className: `sv-dock-collapse ${isDockExpanded ? "" : "collapsed"}` },
      h(
        "div",
        { className: "sv-dock-collapse-inner" },
        h(
          "div",
          {
            className: "sv-dock-wrap",
            onMouseDown: (e) => {
              e.stopPropagation();
              if (e.button === 0) {
                onHideCanvasHint();
                if (activeProjectId !== proj.id) onSelectProject(proj.id);
              }
            }
          },

          // Quick Prompt One-Click Import Strip
          h(
            "div",
            { className: "sv-qprompt-bar" },
            h("span", { style: { fontSize: "11px", color: "#8b919e", flexShrink: 0 } }, "常用提示词:"),
            h(
              "div",
              { className: "sv-qprompt-list" },
              quickPrompts.length === 0
                ? h("span", { style: { fontSize: "11px", color: "#6b7280" } }, "暂无常用提示词，点击右侧导入或收藏")
                : quickPrompts.map((qp) =>
                    h(
                      "button",
                      {
                        key: qp.id,
                        type: "button",
                        className: "sv-qprompt-pill",
                        title: `点击一键导入：${qp.text}`,
                        onClick: () => {
                          onUpdateProject(proj.id, { prompt: qp.text });
                          onSetInfoMsg(`已将常用提示词「${qp.label}」一键导入到视频工程 ${proj.seq}。`);
                        }
                      },
                      qp.label
                    )
                  )
            ),
            h(
              "div",
              { className: "sv-qprompt-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "sv-btn sm",
                  title: "将当前输入的提示词存为常用提示词",
                  onClick: () => onBookmarkPromptFromProject(proj)
                },
                "+ 收藏"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "sv-btn sm primary",
                  title: "管理常用提示词，或从本地 .txt / .md 文件一键导入",
                  onClick: () => {
                    onSelectProject(proj.id);
                    onOpenQuickPromptModal();
                  }
                },
                "一键导入/管理"
              )
            )
          ),

          // Main Floating Composer Card
          h(
            "div",
            {
              className: `sv-composer-card ${draggingDockProjectId === proj.id ? "dragging" : ""}`,
              onMouseDown: (e) => onStartNodeDrag(proj, e)
            },

            // Top Action Pills Row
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
                    title: "上传图片（支持 JPEG/PNG/WEBP/BMP/TIFF/GIF/HEIC/HEIF，共 ≤10 张，单张 <30MB）",
                    onClick: () => onTriggerUploadForProject(proj.id, "image")
                  },
                  `+ 上传图片 (${pStats.totalImageRefs}/${MAX_REFS})`
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "sv-tool-pill",
                    title: "上传参考视频（MP4/MOV 容器，H.264/AVC 或 H.265/HEVC；MP4 音轨 AAC/MP3，MOV 音轨 AAC/MP3/PCM；≤5段，单段2-30秒且共≤30秒，≤200MB）",
                    onClick: () => onTriggerUploadForProject(proj.id, "video")
                  },
                  `+ 参考视频 (${proj.referenceVideos.length}/${MAX_VIDEO_REFS})`
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "sv-tool-pill",
                    title: "上传参考音频（支持 WAV/MP3，≤5段，单段2-30秒且共≤30秒，≤15MB）",
                    onClick: () => onTriggerUploadForProject(proj.id, "audio")
                  },
                  `+ 参考音频 (${proj.referenceAudios.length}/${MAX_AUDIO_REFS})`
                )
              ),
              h(
                "div",
                { className: "sv-composer-tool-group" },
                pStats.totalAllMedia > 0
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "sv-icon-btn",
                        title: "查看/排序此工程所有素材",
                        onClick: () => {
                          onSelectProject(proj.id);
                          onOpenAssetsDrawer();
                        }
                      },
                      "◫"
                    )
                  : null,
                proj.prompt.trim()
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "sv-icon-btn",
                        title: "引用此提示词到创作 Agent 对话框",
                        onClick: () => onQuotePromptToAgent(proj)
                      },
                      "💬"
                    )
                  : null,
                proj.prompt.trim()
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "sv-icon-btn",
                        title: "在独立大窗口中编辑完整提示词",
                        onClick: () => onOpenProjectPromptEditor(proj)
                      },
                      "✎"
                    )
                  : null,
                proj.prompt.trim()
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "sv-icon-btn",
                        title: "清空提示词",
                        onClick: () => onUpdateProject(proj.id, { prompt: "" })
                      },
                      "⌫"
                    )
                  : null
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
                      const cleanName = (sc?.name || sp.split(/[\\/]/).pop() || `场景${i + 1}`).replace(/\.[^.]+$/, "");
                      return h(
                        "span",
                        {
                          key: sp,
                          className: "sv-dock-img-thumb",
                          title: `${cleanName}\n点击向提示词插入 @Image${imgIdx}(${cleanName})`,
                          onClick: () => onInsertTextAtProjectPrompt(proj, `@Image${imgIdx}(${cleanName}) `)
                        },
                        sc ? h("img", { src: sc.url, alt: sc.name }) : null,
                        h("button", { type: "button", className: "sv-dock-img-thumb-x", title: "移除图片", onClick: (e) => { e.stopPropagation(); onToggleSceneForProject(proj.id, sp); } }, "×")
                      );
                    }),
                    proj.productImages.map((item, idx) => {
                      const imgIdx = proj.selectedScenePaths.length + idx + 1;
                      const cleanName = String(item.name || `参考图${idx + 1}`).replace(/\.[^.]+$/, "");
                      const tag = item.angle ? `${cleanName}-${item.angle}` : cleanName;
                      return h(
                        "span",
                        {
                          key: item.id,
                          className: "sv-dock-img-thumb",
                          title: `${cleanName}\n点击向提示词插入 @Image${imgIdx}(${tag})`,
                          onClick: () => onInsertTextAtProjectPrompt(proj, `@Image${imgIdx}(${tag}) `)
                        },
                        h("img", { src: item.previewUrl || item.dataUrl, alt: item.name }),
                        h("button", { type: "button", className: "sv-dock-img-thumb-x", title: "移除图片", onClick: (e) => { e.stopPropagation(); onRemoveProductImageForProject(proj.id, item.id); } }, "×")
                      );
                    }),
                    proj.referenceVideos.map((v, idx) =>
                      h(
                        "span",
                        {
                          key: v.id,
                          className: "sv-dock-chip clickable",
                          title: `${v.name}\n点击插入 @Video${idx + 1}`,
                          onClick: () => onInsertTextAtProjectPrompt(proj, `@Video${idx + 1}(${String(v.name || "").replace(/\.[^.]+$/, "")}) `)
                        },
                        h("span", { style: { color: "#a78bfa", fontWeight: 700, paddingLeft: "3px" } }, `Video${idx + 1}`),
                        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, `${v.name}${v.durationSec ? ` (${v.durationSec.toFixed(1)}s)` : ""}`),
                        h("button", { type: "button", className: "sv-dock-chip-x", onClick: (e) => { e.stopPropagation(); onRemoveVideoForProject(proj.id, v.id); } }, "×")
                      )
                    ),
                    proj.referenceAudios.map((a, idx) =>
                      h(
                        "span",
                        {
                          key: a.id,
                          className: "sv-dock-chip clickable",
                          title: `${a.name}\n点击插入 @Audio${idx + 1}`,
                          onClick: () => onInsertTextAtProjectPrompt(proj, `@Audio${idx + 1}(${String(a.name || "").replace(/\.[^.]+$/, "")}) `)
                        },
                        h("span", { style: { color: "#34d399", fontWeight: 700, paddingLeft: "3px" } }, `Audio${idx + 1}`),
                        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, `${a.name}${a.durationSec ? ` (${a.durationSec.toFixed(1)}s)` : ""}`),
                        h("button", { type: "button", className: "sv-dock-chip-x", onClick: (e) => { e.stopPropagation(); onRemoveAudioForProject(proj.id, a.id); } }, "×")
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
                  onClick: () => onOpenProjectPromptEditor(proj)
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
                onChange: (val) => onUpdateProject(proj.id, { prompt: val })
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
            ),

            // Bottom Compact Params & Submit
            h(
              "div",
              { className: "sv-composer-footer" },
              h(
                "div",
                { className: "sv-param-bar" },
                h(
                  "select",
                  {
                    className: "sv-mini-select",
                    style: { maxWidth: "165px", color: "#93c5fd" },
                    title: "切换视频 API 与模型（可在「设置」中添加更多视频 API 密钥）",
                    value: (() => {
                      const curKey = `${proj.providerId || config?.activeProviderId || "sandai-cn"}::${proj.model || config?.model || "magi-2"}`;
                      return videoModelOptions.some((o) => o.key === curKey)
                        ? curKey
                        : videoModelOptions[0]?.key || curKey;
                    })(),
                    onChange: (e) => {
                      const val = e.target.value;
                      if (val === "__manage_api__") {
                        onOpenSettings();
                        return;
                      }
                      const [pid, mdl] = val.split("::");
                      if (pid && mdl) {
                        onUpdateProject(proj.id, { providerId: pid, model: mdl });
                      }
                    }
                  },
                  videoModelOptions.map((opt) =>
                    h(
                      "option",
                      { key: opt.key, value: opt.key },
                      `✦ ${opt.label}${opt.hasApiKey ? "" : " (未配密钥)"}`
                    )
                  ),
                  h("option", { value: "__manage_api__" }, "+ 管理/添加视频 API 密钥...")
                ),
                h(
                  "select",
                  {
                    className: "sv-mini-select",
                    title: "画幅比例",
                    value: proj.aspectRatio,
                    onChange: (e) => onUpdateProject(proj.id, { aspectRatio: e.target.value })
                  },
                  ["16:9", "9:16", "1:1", "4:3", "3:4"].map((r) => h("option", { key: r, value: r }, r))
                ),
                h(
                  "select",
                  {
                    className: "sv-mini-select",
                    title: "分辨率",
                    value: proj.resolution,
                    onChange: (e) => onUpdateProject(proj.id, { resolution: e.target.value })
                  },
                  h("option", { value: "1080p" }, "1080P")
                ),
                h(
                  "div",
                  { style: { display: "inline-flex", alignItems: "center", gap: "3px" }, title: `视频时长（1-${MAX_DURATION}秒）` },
                  h("input", {
                    className: "sv-mini-num",
                    type: "number",
                    min: 1,
                    max: MAX_DURATION,
                    step: 1,
                    value: proj.durationInput,
                    onChange: (e) => onDurationChangeForProject(proj.id, e.target.value),
                    onBlur: () => {
                      const n = Number(proj.durationInput);
                      if (!Number.isFinite(n) || n < 1) onUpdateProject(proj.id, { durationInput: "5" });
                      else if (n > MAX_DURATION) onUpdateProject(proj.id, { durationInput: String(MAX_DURATION) });
                      else onUpdateProject(proj.id, { durationInput: String(Math.round(n)) });
                    }
                  }),
                  h("span", { style: { fontSize: "11px", color: "#9ca3af" } }, "s")
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: `sv-tool-pill ${proj.generateAudio ? "active" : ""}`,
                    title: proj.generateAudio ? "已开启：同步生成音频" : "已关闭：静音视频",
                    onClick: () => onUpdateProject(proj.id, (p) => ({ ...p, generateAudio: !p.generateAudio }))
                  },
                  proj.generateAudio ? "🔊 有声" : "🔇 静音"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: `sv-tool-pill ${proj.enhancePrompt ? "active" : ""}`,
                    title: proj.enhancePrompt ? "已开启：自动优化提示词" : "已关闭：按原提示词生成",
                    onClick: () => onUpdateProject(proj.id, (p) => ({ ...p, enhancePrompt: !p.enhancePrompt }))
                  },
                  "✨ 优化词"
                )
              ),

              h(
                "button",
                {
                  type: "button",
                  className: "sv-submit-pill",
                  disabled: proj.submitting,
                  title: `提交「视频工程 ${proj.seq}」至 Sand AI（需鼠标点击）`,
                  onKeyDown: (e) => {
                    if (e.key === "Enter" || e.key === " ") e.preventDefault();
                  },
                  onClick: () => onGenerateForProject(proj.id)
                },
                proj.submitting
                  ? "提交中..."
                  : concurrency.active >= concurrency.max
                    ? `⚡ 排队生成 (${concurrency.active}/${concurrency.max})`
                    : "⚡ 生成视频"
              )
            )
          )
        )
      )
    ),

    // In-Node Delete Confirmation Overlay
    pendingDeleteProject && pendingDeleteProject.id === proj.id
      ? h(
          "div",
          {
            className: "sv-node-confirm-overlay",
            onMouseDown: (e) => e.stopPropagation(),
            onMouseUp: (e) => e.stopPropagation(),
            onClick: (e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) onCancelPendingDelete();
            }
          },
          h(
            "div",
            { className: "sv-node-confirm-box" },
            h(
              "div",
              { className: "sv-node-confirm-head" },
              h("span", null, `确认删除「视频工程 ${proj.seq}」？`),
              h("button", { className: "sv-icon-btn", type: "button", onClick: onCancelPendingDelete }, "×")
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
              h("button", { className: "sv-btn sm", type: "button", onClick: onCancelPendingDelete }, "取消"),
              h(
                "button",
                {
                  className: "sv-btn sm danger",
                  type: "button",
                  onClick: () => onConfirmPendingDelete(proj.id)
                },
                "确认删除"
              )
            )
          )
        )
      : null
  );
}
