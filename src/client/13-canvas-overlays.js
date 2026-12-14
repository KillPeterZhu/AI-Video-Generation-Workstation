// ============================================================================
// 分区：画布右键菜单与全局确认/编辑/设置弹窗挂载
// ============================================================================

function CanvasNodeContextMenu({
  nodeCtxMenu,
  onRename,
  onDelete
}) {
  if (!nodeCtxMenu) return null;
  return h(
    "div",
    {
      className: "sv-home-ctx-menu",
      style: { left: `${nodeCtxMenu.x}px`, top: `${nodeCtxMenu.y}px` },
      onMouseDown: (e) => e.stopPropagation(),
      onClick: (e) => e.stopPropagation()
    },
    h(
      "button",
      {
        type: "button",
        className: "sv-asset-context-btn",
        onClick: () => onRename(nodeCtxMenu.project)
      },
      "✏️ 重命名"
    ),
    h(
      "button",
      {
        type: "button",
        className: "sv-asset-context-btn danger",
        onClick: () => onDelete(nodeCtxMenu.project)
      },
      "🗑️ 删除"
    )
  );
}

function CanvasOverlays({
  contextMenu,
  projects,
  activeNodeLabel,
  onCloseContextMenu,
  onAddProjectAtPos,
  onFocusActiveProject,
  sparseGenerateConfirm,
  onCloseSparseConfirm,
  onConfirmSparseGenerate,
  promptEditorState,
  skillEditorState,
  onCloseSkillEditor,
  scenes,
  activeProject,
  onSelectProject,
  onClosePromptEditor,
  onLiveChangePrompt,
  onImportPromptToCanvas,
  showQuickPromptModal,
  quickPrompts,
  onCloseQuickPromptModal,
  onSaveQuickPrompts,
  onPickQuickPrompt,
  renderedSettings,
  config,
  settingsClosing,
  onCloseSettings,
  onSavedSettings
}) {
  return h(
    React.Fragment,
    null,

    // Right-click Empty Canvas Context Menu
    contextMenu
      ? h(
          "div",
          {
            className: "sv-ctx-menu",
            style: {
              left: `${Math.min(contextMenu.clientX, (typeof window !== "undefined" ? window.innerWidth : 1200) - 210)}px`,
              top: `${Math.min(contextMenu.clientY, (typeof window !== "undefined" ? window.innerHeight : 800) - 100)}px`
            },
            onMouseDown: (e) => e.stopPropagation()
          },
          h(
            "button",
            {
              type: "button",
              className: "sv-ctx-menu-item",
              disabled: projects.length >= MAX_CANVAS_PROJECTS,
              onClick: () => {
                const pos = { x: contextMenu.worldX, y: contextMenu.worldY };
                onCloseContextMenu();
                onAddProjectAtPos(pos);
              }
            },
            h("span", null, "＋ 在此处新建视频工程"),
            h("span", { style: { fontSize: "10.5px", color: "#8b919e" } }, `${projects.length}/${MAX_CANVAS_PROJECTS}`)
          ),
          h(
            "button",
            {
              type: "button",
              className: "sv-ctx-menu-item",
              onClick: () => {
                onCloseContextMenu();
                onFocusActiveProject();
              }
            },
            h("span", null, `⌖ 回到 ${activeNodeLabel}`),
            h("span", { style: { fontSize: "10.5px", color: "#8b919e" } }, "Home")
          )
        )
      : null,

    // Sparse-Input Generate Confirmation Modal
    sparseGenerateConfirm
      ? h(
          "div",
          {
            className: "sv-modal-backdrop",
            style: { zIndex: 9998 },
            onClick: onCloseSparseConfirm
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
              h("span", null, `确认生成 · 视频工程 ${sparseGenerateConfirm.seq}`),
              h(
                "button",
                {
                  className: "sv-icon-btn",
                  type: "button",
                  onClick: onCloseSparseConfirm
                },
                "×"
              )
            ),
            h(
              "div",
              { className: "sv-modal-body", style: { fontSize: "13px", lineHeight: 1.6, color: "#d1d5db" } },
              h("div", null, sparseGenerateConfirm.reason)
            ),
            h(
              "div",
              { className: "sv-modal-foot", style: { display: "flex", justifyContent: "flex-end", gap: "8px" } },
              h(
                "button",
                {
                  className: "sv-btn",
                  type: "button",
                  onClick: onCloseSparseConfirm
                },
                "取消"
              ),
              h(
                "button",
                {
                  className: "sv-btn primary",
                  type: "button",
                  onKeyDown: (e) => {
                    if (e.key === "Enter" || e.key === " ") e.preventDefault();
                  },
                  onClick: () => onConfirmSparseGenerate(sparseGenerateConfirm.projectId)
                },
                "确认生成"
              )
            )
          )
        )
      : null,

    // Dedicated Full Prompt Editor Modal
    promptEditorState
      ? h(PromptEditorModal, {
          mode: promptEditorState.mode || "ai",
          initialText: promptEditorState.text,
          projects,
          scenes,
          activeProjectId: promptEditorState.targetProjectId || activeProject.id,
          onSelectProject,
          onClose: onClosePromptEditor,
          onLiveChange: onLiveChangePrompt,
          onImportToCanvas: onImportPromptToCanvas
        })
      : null,

    // Dedicated Full Skill Editor Modal (same position & size as PromptEditorModal, top-level z-index)
    skillEditorState?.skill
      ? h(SkillEditModal, {
          skill: skillEditorState.skill,
          onClose: onCloseSkillEditor,
          onSaved: skillEditorState.onSaved
        })
      : null,

    // Quick Prompts Manager Modal
    showQuickPromptModal
      ? h(QuickPromptManagerModal, {
          quickPrompts,
          projects,
          activeProjectId: activeProject.id,
          onSelectProject,
          onClose: onCloseQuickPromptModal,
          onSaveList: onSaveQuickPrompts,
          onPick: onPickQuickPrompt
        })
      : null,

    // Global Settings Modal
    renderedSettings
      ? h(SettingsModal, {
          config,
          closing: settingsClosing,
          onClose: onCloseSettings,
          onSaved: onSavedSettings
        })
      : null
  );
}
