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
  onRefresh,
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
        h("span", { style: { fontSize: "16px" } }, "⌂"),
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
        h("span", { style: { fontSize: "16px" } }, "◫"),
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
        h("span", { style: { fontSize: "16px" } }, "＋"),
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
        h("span", { style: { fontSize: "15px" } }, "⌖"),
        h("span", null, "回工程")
      ),
      h(
        "button",
        {
          type: "button",
          tabIndex: -1,
          className: "sv-rail-btn",
          title: "刷新本地任务状态",
          onMouseDown: preventFocus,
          onClick: wrapClick(onRefresh)
        },
        h("span", { style: { fontSize: "14px" } }, "↻"),
        h("span", null, "刷新")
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
        h("span", { style: { fontSize: "16px" } }, "⚙"),
        h("span", null, "设置"),
        !hasApiKey ? h("span", { className: "sv-rail-badge warn" }, "!") : null
      )
    )
  );
}

function CanvasTopHud({
  config,
  concurrency,
  projectsCount,
  errorMsg,
  onClearError,
  infoMsg,
  onOpenSettings
}) {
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
            className: `sv-pill-dark ${concurrency.active >= concurrency.max ? "warn" : ""}`,
            title: "Sand AI 最大并发 5 路"
          },
          concurrency.waiting > 0
            ? `并发 ${concurrency.active}/${concurrency.max} · 排队 ${concurrency.waiting}`
            : `并发 ${concurrency.active}/${concurrency.max}`
        ),
        h(
          "span",
          {
            className: `sv-pill-dark ${projectsCount >= MAX_CANVAS_PROJECTS ? "warn" : ""}`,
            title: `当前画布工程数量（上限 ${MAX_CANVAS_PROJECTS} 个）`
          },
          `工程 ${projectsCount}/${MAX_CANVAS_PROJECTS}`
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
