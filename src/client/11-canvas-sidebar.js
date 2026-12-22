// ============================================================================
// 分区：画布左侧导航栏 & 顶部状态 HUD & 底部缩放控制栏
// ============================================================================

function CanvasSidebarRail({
  leftDrawer,
  projectsCount,
  hasApiKey,
  onBackToHome,
  onToggleAssetsDrawer,
  onAddProjectNode,
  onFocusActiveProject,
  onOpenSettings
}) {
  const preventFocus = (e) => {
    e.preventDefault();
  };
  const wrapClick = (fn) => (e) => {
    try { e.currentTarget.blur(); } catch {}
    if (typeof fn === "function") fn(e);
  };
  return h(
    "aside",
    { className: "sv-rail" },
    h(
      "div",
      { className: "sv-rail-group" },
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: "sv-rail-btn",
          title: "返回首页工程列表",
          onMouseDown: preventFocus,
          onClick: wrapClick(onBackToHome)
        },
        h(
          "svg",
          {
            width: 19,
            height: 19,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.85,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            className: "sv-rail-svg sv-rail-svg-home",
            "aria-hidden": "true"
          },
          h("path", { className: "sv-home-roof", d: "M3 10.5L12 3l9 7.5" }),
          h("path", { d: "M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5" }),
          h("path", { className: "sv-home-door", d: "M9.5 20.5v-5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.5" })
        ),
        h("span", null, "首页")
      ),
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: `sv-rail-btn ${leftDrawer === "assets" ? "active" : ""}`,
          title: "管理当前独立工程的素材库（图片/视频/音频）",
          onMouseDown: preventFocus,
          onClick: wrapClick(onToggleAssetsDrawer)
        },
        h(
          "svg",
          {
            width: 19,
            height: 19,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.85,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            className: "sv-rail-svg sv-rail-svg-assets",
            "aria-hidden": "true"
          },
          h("rect", { className: "sv-assets-back", x: 7, y: 3.5, width: 13.5, height: 13.5, rx: 2.5 }),
          h(
            "g",
            { className: "sv-assets-front" },
            h("rect", { x: 3.5, y: 7, width: 13.5, height: 13.5, rx: 2.5, fill: "rgba(20, 22, 28, 0.92)" }),
            h("circle", { cx: 7.5, cy: 11.2, r: 1.2, fill: "currentColor", stroke: "none" }),
            h("path", { d: "M4.5 18l3.5-3.8a1 1 0 0 1 1.45 0L12 17l1.8-2a1 1 0 0 1 1.45 0l1.25 1.4" })
          )
        ),
        h("span", null, "素材库")
      ),
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: "sv-rail-btn",
          title: `创建新的视频工程（Ctrl+S，当前 ${projectsCount}/${MAX_CANVAS_PROJECTS}）`,
          onMouseDown: preventFocus,
          onClick: wrapClick(onAddProjectNode)
        },
        h(
          "svg",
          {
            width: 19,
            height: 19,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.85,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            className: "sv-rail-svg sv-rail-svg-create",
            "aria-hidden": "true"
          },
          h("rect", { className: "sv-create-frame", x: 3.5, y: 3.5, width: 17, height: 17, rx: 4.5 }),
          h(
            "g",
            { className: "sv-create-plus" },
            h("line", { x1: 12, y1: 8, x2: 12, y2: 16 }),
            h("line", { x1: 8, y1: 12, x2: 16, y2: 12 })
          )
        ),
        h("span", null, "创建工程")
      )
    ),
    h("div", { className: "sv-rail-divider", "aria-hidden": "true" }),
    h(
      "div",
      { className: "sv-rail-group" },
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: "sv-rail-btn",
          title: "一键回到当前选中工程位置 (快捷键 Home)",
          onMouseDown: preventFocus,
          onClick: wrapClick(onFocusActiveProject)
        },
        h(
          "svg",
          {
            width: 19,
            height: 19,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.85,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            className: "sv-rail-svg sv-rail-svg-focus",
            "aria-hidden": "true"
          },
          h(
            "g",
            { className: "sv-focus-ring" },
            h("circle", { cx: 12, cy: 12, r: 6.5 }),
            h("line", { x1: 12, y1: 2.5, x2: 12, y2: 5.5 }),
            h("line", { x1: 12, y1: 18.5, x2: 12, y2: 21.5 }),
            h("line", { x1: 2.5, y1: 12, x2: 5.5, y2: 12 }),
            h("line", { x1: 18.5, y1: 12, x2: 21.5, y2: 12 })
          ),
          h("circle", { className: "sv-focus-dot", cx: 12, cy: 12, r: 2, fill: "currentColor", stroke: "none" })
        ),
        h("span", null, "回工程")
      ),
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: "sv-rail-btn",
          title: "配置 API 密钥与输出目录",
          onMouseDown: preventFocus,
          onClick: wrapClick(onOpenSettings)
        },
        h(
          "svg",
          {
            width: 19,
            height: 19,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.85,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            className: "sv-rail-svg sv-rail-svg-settings",
            "aria-hidden": "true"
          },
          h(
            "g",
            { className: "sv-settings-gear" },
            h("circle", { cx: 12, cy: 12, r: 3 }),
            h("path", {
              d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
            })
          )
        ),
        h("span", null, "设置"),
        !hasApiKey ? h("span", { className: "sv-rail-badge warn" }, "!") : null
      )
    )
  );
}

function CanvasTopHud({
  config,
  offlineStats = { active: 0, paused: 0 },
  projectsCount,
  errorMsg,
  onClearError,
  infoMsg,
  onOpenSettings
}) {
  const offlineActive = Number(offlineStats?.active) || 0;
  const offlinePaused = Number(offlineStats?.paused) || 0;
  return h(
    "div",
    { className: "sv-canvas-hud-top" },
    h(
      "div",
      { className: "sv-canvas-topbar" },
      h(
        "div",
        { className: "sv-canvas-status-pills" },
        h(
          "span",
          {
            className: `sv-pill-dark sv-pill-offline ${offlinePaused > 0 ? "warn" : offlineActive > 0 ? "offline-active" : ""}`,
            title:
              offlinePaused > 0
                ? `当前进行中离线生成 ${offlineActive} 条，其中 ${offlinePaused} 条因账户余额不足已暂停（充值后自动恢复）`
                : `当前进行中的离线生成任务数量：${offlineActive} 条`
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
              strokeLinejoin: "round",
              className: "sv-offline-hud-icon"
            },
            h("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" })
          ),
          h(
            "span",
            null,
            offlinePaused > 0
              ? `离线 ${offlineActive} · 暂停 ${offlinePaused}`
              : `离线 ${offlineActive}`
          )
        ),
        h(
          "span",
          {
            className: `sv-pill-dark sv-pill-projects ${projectsCount >= MAX_CANVAS_PROJECTS ? "warn" : ""}`,
            title: `当前画布工程数量（上限 ${MAX_CANVAS_PROJECTS} 个）`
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
              strokeLinejoin: "round",
              className: "sv-projects-hud-icon",
              "aria-hidden": "true"
            },
            h("circle", { cx: 12, cy: 12, r: 3 }),
            h("path", {
              d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
            })
          ),
          h("span", null, `${projectsCount}/${MAX_CANVAS_PROJECTS}`)
        )
      )
    ),
    h(AutoFadeErrorBanner, {
      message: errorMsg,
      onClear: onClearError,
      style: { maxWidth: "680px", width: "100%", margin: "0 auto" }
    }),
    infoMsg
      ? h(
          "div",
          {
            className: "sv-info",
            style: { maxWidth: "680px", width: "fit-content", margin: "0 auto", pointerEvents: "none" }
          },
          h("span", null, infoMsg)
        )
      : null
  );
}

function CanvasZoomBar({
  scale,
  showCanvasHint,
  onZoomOut,
  onZoomIn,
  onFocusActiveProject
}) {
  return h(
    "div",
    { className: "sv-canvas-zoom-bar" },
    h(
      "button",
      {
        type: "button",
        className: "sv-icon-btn",
        title: "缩小画布 (Ctrl + 滚轮向下)",
        onClick: onZoomOut
      },
      "−"
    ),
    h(
      "span",
      {
        className: "sv-zoom-pct",
        title: "点击回到当前工程居中并恢复 75% (Home)",
        onClick: onFocusActiveProject
      },
      `${Math.round(scale * 100)}%`
    ),
    h(
      "button",
      {
        type: "button",
        className: "sv-icon-btn",
        title: "放大画布 (Ctrl + 滚轮向上)",
        onClick: onZoomIn
      },
      "+"
    ),
    h(
      "button",
      {
        type: "button",
        className: "sv-icon-btn",
        title: "一键回到当前选中工程位置 (快捷键 Home)",
        onClick: onFocusActiveProject
      },
      "⌖"
    ),
    h(
      "span",
      { className: `sv-zoom-hint ${showCanvasHint ? "visible" : "hidden"}` },
      "Home 回工程 · 右键新建 · Del 删除 · 空白处拖画布 · Ctrl+滚轮缩放"
    )
  );
}
