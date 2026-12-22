// ============================================================================
// 分区：首页大厅（9:16 工程轮播、边缘虚化、居中吸附、全部工程网格、右键管理）
// ============================================================================

function formatWorkspaceTime(isoStr) {
  if (!isoStr) return "";
  const ts = Date.parse(isoStr);
  if (!Number.isFinite(ts)) return "";
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return "刚刚编辑";
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} 分钟前编辑`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)} 小时前编辑`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function HomeLobbyView({
  workspaces = [],
  workspacesLoading = false,
  errorMsg = "",
  onClearError,
  infoMsg = "",
  transitionClass = "",
  onCreateWorkspace,
  onOpenWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onOpenSettings
}) {
  const [homeCtxMenu, setHomeCtxMenu] = useState(null);
  const [renamingWorkspaceId, setRenamingWorkspaceId] = useState(null);
  const [renamingWorkspaceName, setRenamingWorkspaceName] = useState("");
  const [homeShowAll, setHomeShowAll] = useState(false);
  const [homeAllClosing, setHomeAllClosing] = useState(false);
  const homeAllTimerRef = useRef(null);
  const [homeCanScroll, setHomeCanScroll] = useState(false);
  const [homeCenteredIdx, setHomeCenteredIdx] = useState(0);
  const homeStageRef = useRef(null);
  const homeTrackRef = useRef(null);
  const homeSnapTimerRef = useRef(null);
  const homeScrollAnimRef = useRef(null);
  const homeTargetScrollRef = useRef(null);

  const toggleHomeShowAll = useCallback(() => {
    if (homeAllTimerRef.current) {
      clearTimeout(homeAllTimerRef.current);
      homeAllTimerRef.current = null;
    }
    if (!homeShowAll) {
      setHomeAllClosing(false);
      setHomeShowAll(true);
    } else {
      setHomeAllClosing(true);
      homeAllTimerRef.current = setTimeout(() => {
        setHomeShowAll(false);
        setHomeAllClosing(false);
        homeAllTimerRef.current = null;
      }, 200);
    }
  }, [homeShowAll]);

  const stopHomeScrollAnim = useCallback(() => {
    if (homeScrollAnimRef.current) {
      cancelAnimationFrame(homeScrollAnimRef.current);
      homeScrollAnimRef.current = null;
    }
  }, []);

  const animateHomeScrollTo = useCallback((targetLeft) => {
    const track = homeTrackRef.current;
    if (!track) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const clamped = Math.max(0, Math.min(maxScroll, targetLeft));
    homeTargetScrollRef.current = clamped;
    if (homeScrollAnimRef.current) return;
    const step = () => {
      const el = homeTrackRef.current;
      if (!el || homeTargetScrollRef.current === null) {
        homeScrollAnimRef.current = null;
        return;
      }
      const diff = homeTargetScrollRef.current - el.scrollLeft;
      if (Math.abs(diff) < 0.75) {
        el.scrollLeft = homeTargetScrollRef.current;
        homeScrollAnimRef.current = null;
        homeTargetScrollRef.current = null;
        return;
      }
      el.scrollLeft += diff * 0.18;
      homeScrollAnimRef.current = requestAnimationFrame(step);
    };
    homeScrollAnimRef.current = requestAnimationFrame(step);
  }, []);

  const updateHomeTrackMetrics = useCallback(() => {
    const track = homeTrackRef.current;
    if (!track) return;
    const totalCards = 1 + workspaces.length;
    const contentWidth = totalCards * 216 + Math.max(0, totalCards - 1) * 18 + 48;
    const overflow = contentWidth > track.clientWidth;
    setHomeCanScroll(overflow);
    if (!overflow) {
      setHomeCenteredIdx(0);
      return;
    }
    const cards = track.querySelectorAll("[data-home-card-idx]");
    if (cards.length > 0) {
      const trackRect = track.getBoundingClientRect();
      const centerX = trackRect.left + trackRect.width / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      cards.forEach((card) => {
        const r = card.getBoundingClientRect();
        const cardCenter = r.left + r.width / 2;
        const dist = Math.abs(cardCenter - centerX);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = Number(card.getAttribute("data-home-card-idx")) || 0;
        }
      });
      setHomeCenteredIdx(bestIdx);
    }
  }, [workspaces.length]);

  const snapHomeNearestToCenter = useCallback(() => {
    const track = homeTrackRef.current;
    if (!track) return;
    const cards = track.querySelectorAll("[data-home-card-idx]");
    if (cards.length === 0) return;
    const trackRect = track.getBoundingClientRect();
    const centerX = trackRect.left + trackRect.width / 2;
    let bestCard = null;
    let bestDist = Infinity;
    cards.forEach((card) => {
      const r = card.getBoundingClientRect();
      const cardCenter = r.left + r.width / 2;
      const dist = Math.abs(cardCenter - centerX);
      if (dist < bestDist) {
        bestDist = dist;
        bestCard = card;
      }
    });
    if (bestCard) {
      const r = bestCard.getBoundingClientRect();
      const delta = r.left + r.width / 2 - centerX;
      animateHomeScrollTo(track.scrollLeft + delta);
    }
  }, [animateHomeScrollTo]);

  useEffect(() => {
    if (homeShowAll) return;
    setHomeCenteredIdx(0);
    const raf1 = requestAnimationFrame(() => {
      const track = homeTrackRef.current;
      if (track) track.scrollLeft = 0;
      updateHomeTrackMetrics();
      requestAnimationFrame(() => {
        const t2 = homeTrackRef.current;
        if (t2) t2.scrollLeft = 0;
        updateHomeTrackMetrics();
      });
    });
    const onResize = () => updateHomeTrackMetrics();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf1);
      window.removeEventListener("resize", onResize);
    };
  }, [homeShowAll, workspaces.length, updateHomeTrackMetrics]);

  useEffect(() => {
    if (homeShowAll) return;
    const stageEl = homeStageRef.current;
    if (!stageEl) return;
    const onWheel = (e) => {
      const track = homeTrackRef.current;
      if (!track || !homeCanScroll) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      const base = homeTargetScrollRef.current !== null ? homeTargetScrollRef.current : track.scrollLeft;
      const stepDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? delta * 2.0 : delta * 1.4;
      animateHomeScrollTo(base + stepDelta);
      if (homeSnapTimerRef.current) clearTimeout(homeSnapTimerRef.current);
      homeSnapTimerRef.current = setTimeout(() => {
        snapHomeNearestToCenter();
      }, 150);
    };
    stageEl.addEventListener("wheel", onWheel, { passive: false });
    return () => stageEl.removeEventListener("wheel", onWheel);
  }, [homeShowAll, homeCanScroll, animateHomeScrollTo, snapHomeNearestToCenter]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setHomeCtxMenu(null);
        setRenamingWorkspaceId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      stopHomeScrollAnim();
      if (homeSnapTimerRef.current) clearTimeout(homeSnapTimerRef.current);
      if (homeAllTimerRef.current) clearTimeout(homeAllTimerRef.current);
    };
  }, [stopHomeScrollAnim]);

  useEffect(() => {
    if (!homeCtxMenu) return;
    const onMouseDown = (e) => {
      if (e.target && e.target.closest && e.target.closest(".sv-home-ctx-menu")) return;
      setHomeCtxMenu(null);
    };
    window.addEventListener("mousedown", onMouseDown, true);
    return () => window.removeEventListener("mousedown", onMouseDown, true);
  }, [homeCtxMenu]);

  const commitRename = async (wsId, nextName) => {
    setRenamingWorkspaceId(null);
    if (onRenameWorkspace) {
      await onRenameWorkspace(wsId, nextName);
    }
  };

  const renderHomeCreateCard = (cardIdx) => {
    const isEdge = homeCanScroll && !homeShowAll && homeCenteredIdx > 0 && Math.abs(cardIdx - homeCenteredIdx) >= 2;
    const isCentered = !homeShowAll && cardIdx === homeCenteredIdx;
    return h(
      "div",
      {
        key: "__create_workspace__",
        "data-home-card-idx": cardIdx,
        className: `sv-home-create-card ${isCentered ? "is-centered" : ""} ${isEdge ? "is-edge" : ""}`,
        role: "button",
        tabIndex: 0,
        onClick: onCreateWorkspace,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onCreateWorkspace();
          }
        }
      },
      h("div", { className: "sv-home-plus-box" }, "+"),
      h("div", { className: "sv-home-create-label" }, "新建工程")
    );
  };

  const renderHomeWorkspaceCard = (ws, idx) => {
    const cardIdx = idx + 1;
    const isRenaming = renamingWorkspaceId === ws.id;
    const isEdge = homeCanScroll && !homeShowAll && Math.abs(cardIdx - homeCenteredIdx) >= 2;
    const isCentered = homeCanScroll && !homeShowAll && cardIdx === homeCenteredIdx;
    return h(
      "div",
      {
        key: ws.id,
        "data-home-card-idx": cardIdx,
        className: `sv-home-project-card ${isCentered ? "is-centered" : ""} ${isEdge ? "is-edge" : ""}`,
        onClick: () => {
          if (isRenaming) return;
          onOpenWorkspace(ws);
        },
        onContextMenu: (e) => {
          e.preventDefault();
          e.stopPropagation();
          const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 150));
          const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 96));
          setHomeCtxMenu({ x, y, workspace: ws });
        }
      },
      ws.coverType === "video" && ws.coverUrl
        ? h(
            React.Fragment,
            null,
            h("video", {
              className: "sv-home-card-media",
              src: `${ws.coverUrl}#t=0.1`,
              muted: true,
              playsInline: true,
              preload: "metadata",
              style: { pointerEvents: "none" }
            }),
            h("div", { className: "sv-home-card-scrim" }),
            h("span", { className: "sv-home-card-badge" }, "VIDEO")
          )
        : ws.coverType === "image" && ws.coverUrl
          ? h(
              React.Fragment,
              null,
              h("img", {
                className: "sv-home-card-media",
                src: ws.coverUrl,
                alt: ws.name || "未命名",
                loading: "lazy"
              }),
              h("div", { className: "sv-home-card-scrim" })
            )
          : h(
              "div",
              { className: "sv-home-card-empty-icon" },
              h(
                "svg",
                { width: 28, height: 28, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6 },
                h("circle", { cx: 6, cy: 12, r: 2.5 }),
                h("circle", { cx: 18, cy: 6, r: 2.5 }),
                h("circle", { cx: 18, cy: 18, r: 2.5 }),
                h("line", { x1: 8.3, y1: 10.9, x2: 15.7, y2: 7.1 }),
                h("line", { x1: 8.3, y1: 13.1, x2: 15.7, y2: 16.9 })
              )
            ),
      h(
        "div",
        { className: "sv-home-card-footer" },
        isRenaming
          ? h("input", {
              className: "sv-home-rename-input",
              type: "text",
              autoFocus: true,
              value: renamingWorkspaceName,
              onClick: (e) => e.stopPropagation(),
              onMouseDown: (e) => e.stopPropagation(),
              onChange: (e) => setRenamingWorkspaceName(e.target.value),
              onBlur: () => commitRename(ws.id, renamingWorkspaceName),
              onKeyDown: (e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  commitRename(ws.id, renamingWorkspaceName);
                } else if (e.key === "Escape") {
                  setRenamingWorkspaceId(null);
                }
              }
            })
          : h("div", { className: "sv-home-card-name" }, ws.name || "未命名"),
        h("div", { className: "sv-home-card-time" }, formatWorkspaceTime(ws.updatedAt || ws.createdAt))
      )
    );
  };

  return h(
    "div",
    {
      className: `sv-home-shell ${homeShowAll ? "all-mode" : ""} ${transitionClass || ""}`.trim(),
      onClick: () => setHomeCtxMenu(null),
      onContextMenu: (e) => {
        if (!e.target?.closest?.(".sv-home-project-card")) {
          setHomeCtxMenu(null);
        }
      }
    },
    h(
      "div",
      { className: "sv-home-wallpaper-wrap", "aria-hidden": "true" },
      h("img", {
        className: "sv-home-wallpaper-img",
        src: API.homeWallpaper,
        alt: "",
        draggable: false
      }),
      h("div", { className: "sv-home-wallpaper-scrim" })
    ),
    h(
      "div",
      { className: "sv-home-header" },
      h(
        "div",
        { className: "sv-home-header-actions" },
        h(
          "button",
          {
            type: "button",
            className: `sv-btn sm ${homeShowAll && !homeAllClosing ? "primary" : ""}`,
            onClick: toggleHomeShowAll
          },
          homeShowAll && !homeAllClosing ? "返回居中视图" : "查看全部工程"
        ),
        h(
          "button",
          {
            type: "button",
            className: "sv-icon-btn",
            title: "设置",
            onClick: onOpenSettings
          },
          "⚙"
        ),
        h("span", { className: "sv-home-count" }, `${workspaces.length} 个独立工程`)
      ),
      h(
        "div",
        { className: "sv-home-title-wrap" },
        h("span", { className: "sv-home-title" }, "Movies")
      )
    ),
    h(AutoFadeErrorBanner, {
      message: errorMsg,
      onClear: onClearError,
      style: { maxWidth: "620px", width: "100%", margin: "0 auto" }
    }),
    infoMsg
      ? h("div", { className: "sv-info", style: { margin: "0 auto" } }, h("span", null, infoMsg))
      : null,
    homeShowAll
      ? h(
          "div",
          { className: `sv-home-grid-all ${homeAllClosing ? "closing" : ""}` },
          renderHomeCreateCard(0),
          workspaces.map((ws, idx) => renderHomeWorkspaceCard(ws, idx))
        )
      : h(
          "div",
          { ref: homeStageRef, className: "sv-home-carousel-stage" },
          h(
            "div",
            { className: `sv-home-track-wrap ${homeCanScroll ? "has-overflow" : ""}` },
            h(
              "div",
              {
                ref: homeTrackRef,
                className: `sv-home-track ${homeCanScroll ? "" : "fit-center"}`,
                onScroll: () => {
                  updateHomeTrackMetrics();
                  if (homeSnapTimerRef.current) clearTimeout(homeSnapTimerRef.current);
                  if (homeScrollAnimRef.current === null) {
                    homeSnapTimerRef.current = setTimeout(() => {
                      snapHomeNearestToCenter();
                    }, 140);
                  }
                }
              },
              renderHomeCreateCard(0),
              workspacesLoading && workspaces.length === 0
                ? null
                : workspaces.map((ws, idx) => renderHomeWorkspaceCard(ws, idx))
            )
          )
        ),
    homeCtxMenu
      ? h(
          "div",
          {
            className: "sv-home-ctx-menu",
            style: { left: `${homeCtxMenu.x}px`, top: `${homeCtxMenu.y}px` },
            onMouseDown: (e) => e.stopPropagation(),
            onClick: (e) => e.stopPropagation()
          },
          h(
            "button",
            {
              type: "button",
              className: "sv-asset-context-btn",
              onClick: () => {
                const target = homeCtxMenu.workspace;
                setHomeCtxMenu(null);
                setRenamingWorkspaceId(target.id);
                setRenamingWorkspaceName(target.name || "未命名");
              }
            },
            "✏️ 重命名"
          ),
          h(
            "button",
            {
              type: "button",
              className: "sv-asset-context-btn danger",
              onClick: () => {
                const target = homeCtxMenu.workspace;
                setHomeCtxMenu(null);
                onDeleteWorkspace(target);
              }
            },
            "🗑️ 删除"
          )
        )
      : null
  );
}
