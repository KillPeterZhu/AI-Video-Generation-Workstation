function AssetLibraryDrawer({
  workspaceId = "",
  workspaceName = "",
  projects,
  activeProject,
  onSelectProject,
  onReferenceAssetsToProject,
  onUploadVideo,
  onUploadAudio,
  onRemoveProjectVideo,
  onRemoveProjectAudio,
  closing = false,
  onInteract,
  onClose,
  onNotify,
  onError
}) {
  const [items, setItems] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [newGroupName, setNewGroupName] = useState("");
  const [openGroupId, setOpenGroupId] = useState(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [isEditingGroupName, setIsEditingGroupName] = useState(false);
  const [editingItemId, setEditingItemId] = useState(null);
  const [editingItemName, setEditingItemName] = useState("");
  const [mediaFilter, setMediaFilter] = useState("all");
  const [assetCtxMenu, setAssetCtxMenu] = useState(null);
  const [boxSelectedIds, setBoxSelectedIds] = useState([]);
  const [assetMarquee, setAssetMarquee] = useState(null);
  const [dragOverAssets, setDragOverAssets] = useState(false);
  const [dragOverGroupId, setDragOverGroupId] = useState(null);
  const assetDrawerRef = useRef(null);
  const assetDragDepthRef = useRef(0);
  const draggingAssetIdsRef = useRef([]);
  const fallbackFileInputRef = useRef(null);
  const importTargetGroupIdRef = useRef(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const handleAssetMarqueeMouseDown = (e) => {
    if (e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest("button, input, select, textarea, audio, .sv-asset-context-menu")) {
      return;
    }
    const onCard = e.target && e.target.closest && e.target.closest(".sv-asset-item-card, .sv-asset-group-card");
    if (onCard && !e.shiftKey) return;
    if (e.ctrlKey || e.metaKey) return;
    const drawerEl = assetDrawerRef.current;
    if (!drawerEl) return;
    e.preventDefault();
    setAssetCtxMenu(null);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const drawerRect = drawerEl.getBoundingClientRect();
    let moved = false;
    const onMove = (ev) => {
      const dx = Math.abs(ev.clientX - startClientX);
      const dy = Math.abs(ev.clientY - startClientY);
      if (!moved && dx < 4 && dy < 4) return;
      moved = true;
      const x1 = Math.min(startClientX, ev.clientX);
      const y1 = Math.min(startClientY, ev.clientY);
      const x2 = Math.max(startClientX, ev.clientX);
      const y2 = Math.max(startClientY, ev.clientY);
      setAssetMarquee({
        left: x1 - drawerRect.left,
        top: y1 - drawerRect.top,
        width: x2 - x1,
        height: y2 - y1
      });
      const cards = drawerEl.querySelectorAll("[data-asset-select-id]");
      const hit = [];
      cards.forEach((card) => {
        const r = card.getBoundingClientRect();
        if (r.right >= x1 && r.left <= x2 && r.bottom >= y1 && r.top <= y2) {
          const id = card.getAttribute("data-asset-select-id");
          if (id) hit.push(id);
        }
      });
      setBoxSelectedIds(hit);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setAssetMarquee(null);
      if (!moved) {
        setBoxSelectedIds([]);
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    if (!assetCtxMenu) return;
    const closeMenu = () => setAssetCtxMenu(null);
    const onKey = (e) => {
      if (e.key === "Escape") setAssetCtxMenu(null);
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("keydown", onKey);
    };
  }, [assetCtxMenu]);

  const currentScopeId = workspaceId || "";
  const currentScopeLabel = String(workspaceName || "").trim() || "当前工程";

  const loadLibrary = useCallback(async () => {
    if (!currentScopeId) {
      setItems([]);
      setGroups([]);
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest(`${API.assets}?workspaceId=${encodeURIComponent(currentScopeId)}`);
      setItems(Array.isArray(data.items) ? data.items : []);
      setGroups(Array.isArray(data.groups) ? data.groups : []);
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [currentScopeId]);

  useEffect(() => {
    setOpenGroupId(null);
    setSelectedIds([]);
    setBoxSelectedIds([]);
    setSelectMode(false);
    setAssetCtxMenu(null);
    setEditingItemId(null);
  }, [currentScopeId]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (!boxSelectedIds || boxSelectedIds.length === 0) return;
    const onKeyDown = (e) => {
      if (e.key !== "Delete" || e.repeat) return;
      const el = document.activeElement;
      const tag = (el?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      e.preventDefault();
      e.stopPropagation();
      const targets = [...boxSelectedIds];
      setBoxSelectedIds([]);
      handleDeleteAssets(targets);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [boxSelectedIds]);

  const openGroup = useMemo(
    () => groups.find((g) => g.id === openGroupId) || null,
    [groups, openGroupId]
  );

  useEffect(() => {
    setIsEditingGroupName(false);
    if (openGroup) setEditingGroupName(openGroup.name || "");
  }, [openGroup?.id, openGroup?.name]);

  const handleNativeImport = (targetGroupId = null) => {
    importTargetGroupIdRef.current = targetGroupId || null;
    fallbackFileInputRef.current?.click();
  };

  const handleImportMediaPayload = async (payloadFiles, targetGroupIdOverride) => {
    if (!Array.isArray(payloadFiles) || payloadFiles.length === 0) return;
    const effectiveGroupId = targetGroupIdOverride !== undefined ? targetGroupIdOverride : (openGroupId || null);
    try {
      const res = await apiRequest(API.assets, {
        method: "POST",
        body: { files: payloadFiles, groupId: effectiveGroupId, workspaceId: currentScopeId }
      });
      setItems(Array.isArray(res.items) ? res.items : []);
      setGroups(Array.isArray(res.groups) ? res.groups : []);
      if (res.rejected?.length) {
        onErrorRef.current && onErrorRef.current(`部分素材未导入：${res.rejected.join("；")}`);
      } else {
        const targetGroup = effectiveGroupId ? groups.find((g) => g.id === effectiveGroupId) || openGroup : null;
        const targetHint = targetGroup ? `分组「${targetGroup.name}」` : `「${currentScopeLabel}」素材库`;
        onNotifyRef.current && onNotifyRef.current(`已导入 ${res.addedCount || payloadFiles.length} 个素材到${targetHint}。`);
      }
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFallbackImportFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    const targetGroupId = importTargetGroupIdRef.current;
    importTargetGroupIdRef.current = null;
    if (files.length === 0) return;
    const payloadFiles = [];
    for (const f of files) {
      if (f.path && typeof f.path === "string") {
        payloadFiles.push({ name: f.name, sourcePath: f.path });
      } else {
        const dataUrl = await readFileAsDataUrl(f);
        payloadFiles.push({ name: f.name, dataUrl });
      }
    }
    await handleImportMediaPayload(payloadFiles, targetGroupId);
  };

  const handleDropToAssets = async (dataTransfer, targetGroupIdOverride) => {
    const payloadFiles = await extractDroppedMediaPayload(
      dataTransfer,
      /\.(jpe?g|png|webp|bmp|tiff?|gif|heic|heif|mp4|mov|mp3|wav)$/i
    );
    if (payloadFiles.length === 0) {
      onErrorRef.current && onErrorRef.current("未检测到支持的图片、视频（MP4/MOV）或音频（MP3/WAV）文件。");
      return;
    }
    await handleImportMediaPayload(payloadFiles, targetGroupIdOverride);
  };

  const handleMoveAssetsToGroup = async (assetIds, group) => {
    const ids = Array.from(new Set((assetIds || []).filter(Boolean)));
    if (!group || !group.id || ids.length === 0) return;
    try {
      for (const id of ids) {
        await apiRequest(API.assetUpdate, { method: "POST", body: { workspaceId, id, groupId: group.id } });
      }
      setBoxSelectedIds([]);
      await loadLibrary();
      onNotifyRef.current && onNotifyRef.current(`已将 ${ids.length} 个素材加入分组「${group.name}」。`);
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveAssetsFromGroup = async (assetIds) => {
    const ids = Array.from(new Set((assetIds || []).filter(Boolean)));
    if (ids.length === 0) return;
    try {
      for (const id of ids) {
        await apiRequest(API.assetUpdate, { method: "POST", body: { workspaceId, id, groupId: null } });
      }
      setBoxSelectedIds([]);
      await loadLibrary();
      onNotifyRef.current &&
        onNotifyRef.current(
          ids.length > 1
            ? `已将 ${ids.length} 个素材移出分组并放回素材库。`
            : "已将该素材移出分组并放回素材库。"
        );
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUpdateAsset = async (id, patch) => {
    try {
      await apiRequest(API.assetUpdate, { method: "POST", body: { workspaceId, id, ...patch } });
      await loadLibrary();
    } catch (err) {
      onError && onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteAssets = async (ids) => {
    try {
      await apiRequest(API.assetDelete, { method: "POST", body: { workspaceId, ids } });
      setSelectedIds((prev) => prev.filter((x) => !ids.includes(x)));
      await loadLibrary();
    } catch (err) {
      onError && onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateGroup = async (overrideIds = null) => {
    const targetIds = Array.isArray(overrideIds) ? overrideIds : selectedIds;
    if (targetIds.length === 0) {
      onErrorRef.current && onErrorRef.current("请先勾选至少 1 张图片再打组。");
      return;
    }
    const name = (Array.isArray(overrideIds) ? "" : newGroupName.trim()) || `产品组 ${groups.length + 1}`;
    try {
      await apiRequest(API.assetGroupSave, {
        method: "POST",
        body: { name, itemIds: targetIds, workspaceId: currentScopeId }
      });
      setNewGroupName("");
      setSelectedIds([]);
      setBoxSelectedIds([]);
      setSelectMode(false);
      setOpenGroupId(null);
      await loadLibrary();
      onNotifyRef.current && onNotifyRef.current(`已打组为「${name}」。`);
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameGroup = async () => {
    if (!openGroup) {
      setIsEditingGroupName(false);
      return;
    }
    const nextName = editingGroupName.trim();
    if (!nextName || nextName === (openGroup.name || "").trim()) {
      setEditingGroupName(openGroup.name || "");
      setIsEditingGroupName(false);
      return;
    }
    setIsEditingGroupName(false);
    try {
      await apiRequest(API.assetGroupSave, {
        method: "POST",
        body: { id: openGroup.id, name: nextName }
      });
      await loadLibrary();
      onNotifyRef.current && onNotifyRef.current(`分组已重命名为「${nextName}」。`);
    } catch (err) {
      onErrorRef.current && onErrorRef.current(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDissolveGroup = async (groupId, e) => {
    if (e) e.stopPropagation();
    try {
      await apiRequest(API.assetGroupDelete, { method: "POST", body: { workspaceId, id: groupId } });
      if (openGroupId === groupId) setOpenGroupId(null);
      await loadLibrary();
      onNotify && onNotify("已解散该分组（组内图片保留在未分组资产库中）。");
    } catch (err) {
      onError && onError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleSelectItem = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const isAllTab = mediaFilter === "all";
  const displayedItems = useMemo(() => {
    if (isAllTab) return items.filter((it) => !it.groupId);
    return items.filter((it) => (it.mediaType || "image") === mediaFilter);
  }, [items, mediaFilter, isAllTab]);
  const validMultiSelectedIds = useMemo(() => {
    if (!isAllTab || !Array.isArray(boxSelectedIds) || boxSelectedIds.length === 0) return [];
    const visibleIdSet = new Set(displayedItems.map((it) => it.id));
    return boxSelectedIds.filter((id) => visibleIdSet.has(id));
  }, [isAllTab, boxSelectedIds, displayedItems]);
  const hasMultiSelectionForGroup = validMultiSelectedIds.length >= 2;
  const groupMembers = useMemo(
    () => (openGroup ? items.filter((it) => it.groupId === openGroup.id) : []),
    [items, openGroup]
  );

  const renderAssetItemCard = (item) => {
    const isChecked = selectedIds.includes(item.id);
    const isBoxSelected = boxSelectedIds.includes(item.id);
    const isEditingName = editingItemId === item.id;
    const canDrag = Boolean(item.exists && !selectMode && !isEditingName);
    const mType = item.mediaType || "image";
    return h(
      "div",
      {
        key: item.id,
        "data-asset-select-id": item.id,
        className: `sv-asset-item-card ${selectMode && isChecked ? "selected" : ""} ${!selectMode && isBoxSelected ? "box-selected" : ""} ${!item.exists ? "missing" : ""}`,
        draggable: canDrag,
        style: canDrag ? { cursor: "grab" } : undefined,
        title: `${item.name || "素材"}\n可拖入产品分组或画布工程 · 空白处拖拉框选 · 右键重命名或删除`,
        onDragStart: canDrag
          ? (e) => {
              e.dataTransfer.effectAllowed = "copyMove";
              const dragItems =
                isBoxSelected && boxSelectedIds.length > 1
                  ? items.filter((x) => boxSelectedIds.includes(x.id) && x.exists)
                  : [item];
              draggingAssetIdsRef.current = dragItems.map((x) => x.id).filter(Boolean);
              e.dataTransfer.setData("application/x-sv-asset", JSON.stringify({ kind: "assets", items: dragItems }));
              e.dataTransfer.setData("text/plain", dragItems.length > 1 ? `${dragItems.length} 个素材` : item.name || "asset");
            }
          : undefined,
        onDragEnd: () => {
          draggingAssetIdsRef.current = [];
          setDragOverGroupId(null);
        },
        onClick: (e) => {
          if (selectMode) {
            toggleSelectItem(item.id);
            return;
          }
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            setBoxSelectedIds((prev) => (prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id]));
          }
        },
        onContextMenu: (e) => {
          e.preventDefault();
          e.stopPropagation();
          const drawerRect = assetDrawerRef.current?.getBoundingClientRect();
          const relX = drawerRect ? e.clientX - drawerRect.left : e.clientX;
          const relY = drawerRect ? e.clientY - drawerRect.top : e.clientY;
          const maxW = drawerRect ? drawerRect.width : 300;
          const maxH = drawerRect ? drawerRect.height : 600;
          const targetIds = isBoxSelected && boxSelectedIds.length > 1 ? [...boxSelectedIds] : [item.id];
          if (!isBoxSelected) {
            setBoxSelectedIds([item.id]);
          }
          setAssetCtxMenu({
            x: Math.max(6, Math.min(relX, maxW - 140)),
            y: Math.max(6, Math.min(relY, maxH - 90)),
            item,
            targetIds
          });
        }
      },
      h(
        "div",
        { className: "sv-asset-media-box" },
        selectMode
          ? h("input", {
              type: "checkbox",
              checked: isChecked,
              style: { position: "absolute", top: "6px", right: "6px", zIndex: 3 },
              onClick: (e) => e.stopPropagation(),
              onChange: () => toggleSelectItem(item.id)
            })
          : null,
        !item.exists
          ? h(
              "div",
              { className: "sv-asset-missing-box" },
              h("span", { style: { fontWeight: 700 } }, "⚠"),
              h("span", null, "文件不存在")
            )
          : mType === "video"
            ? h(
                React.Fragment,
                null,
                h("video", {
                  src: item.url,
                  muted: true,
                  loop: true,
                  playsInline: true,
                  preload: "metadata",
                  draggable: false,
                  onMouseEnter: (e) => {
                    try { e.currentTarget.play(); } catch {}
                  },
                  onMouseLeave: (e) => {
                    try {
                      e.currentTarget.pause();
                      e.currentTarget.currentTime = 0;
                    } catch {}
                  }
                }),
                h("span", { className: "sv-asset-type-tag video" }, "VIDEO")
              )
            : mType === "audio"
              ? h(
                  "div",
                  { className: "sv-asset-audio-cover" },
                  h("span", { style: { fontSize: "20px", lineHeight: 1 } }, "🎵"),
                  h("audio", {
                    src: item.url,
                    controls: true,
                    preload: "metadata",
                    onClick: (e) => e.stopPropagation(),
                    onMouseDown: (e) => e.stopPropagation()
                  }),
                  h("span", { className: "sv-asset-type-tag audio" }, "AUDIO")
                )
              : h("img", { src: item.url, alt: item.name, loading: "lazy", draggable: false })
      ),
      isEditingName
        ? h(
            "div",
            {
              style: { display: "flex", gap: "4px", padding: "4px 6px", background: "rgba(18, 19, 24, 0.98)" },
              onClick: (e) => e.stopPropagation(),
              onMouseDown: (e) => e.stopPropagation()
            },
            h("input", {
              className: "sv-input sv-asset-rename-input",
              style: { padding: "2px 6px", fontSize: "11px", flex: 1, minWidth: 0 },
              value: editingItemName,
              autoFocus: true,
              onChange: (e) => setEditingItemName(e.target.value),
              onBlur: () => {
                if (editingItemName.trim()) {
                  handleUpdateAsset(item.id, { name: editingItemName.trim() });
                }
                setEditingItemId(null);
              },
              onKeyDown: (e) => {
                if (e.key === "Enter") {
                  if (editingItemName.trim()) {
                    handleUpdateAsset(item.id, { name: editingItemName.trim() });
                  }
                  setEditingItemId(null);
                } else if (e.key === "Escape") {
                  setEditingItemId(null);
                }
              }
            })
          )
        : h("div", { className: "sv-asset-caption", title: item.name }, item.name)
    );
  };

  return h(
    "aside",
    {
      ref: assetDrawerRef,
      className: `sv-left-drawer ${dragOverAssets ? "drag-over" : ""} ${closing ? "closing" : ""}`,
      onMouseDown: () => {
        if (onInteract) onInteract();
      },
      onDragEnter: (e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        assetDragDepthRef.current += 1;
        setDragOverAssets(true);
      },
      onDragOver: (e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        assetDragDepthRef.current = Math.max(0, assetDragDepthRef.current - 1);
        if (assetDragDepthRef.current === 0) setDragOverAssets(false);
      },
      onDrop: (e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        assetDragDepthRef.current = 0;
        setDragOverAssets(false);
        handleDropToAssets(e.dataTransfer);
      }
    },
    dragOverAssets
      ? h(
          "div",
          { className: "sv-drawer-drop-overlay" },
          h("div", null, openGroup ? `松开鼠标导入到分组「${openGroup.name}」` : `松开鼠标导入到「${currentScopeLabel}」素材库`),
          h("span", null, "支持图片 / 视频(MP4/MOV) / 音频(MP3/WAV) 及文件夹，归属当前独立工程")
        )
      : null,
    h("input", {
      ref: fallbackFileInputRef,
      type: "file",
      accept: ".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.heic,.heif,.mp4,.mov,.wav,.mp3",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        handleFallbackImportFiles(e.target.files);
        e.target.value = "";
      }
    }),
    h(
      "div",
      { className: "sv-left-drawer-head" },
      openGroup
        ? h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "6px" } },
            h("button", { className: "sv-btn sm", type: "button", onClick: () => setOpenGroupId(null) }, "← 返回"),
            h("span", null, "分组详情")
          )
        : h("span", { title: `当前素材库归属工程：${currentScopeLabel}` }, "素材库"),
      h(
        "div",
        { style: { display: "flex", gap: "4px", alignItems: "center" } },
        h("button", { className: "sv-icon-btn", type: "button", title: "刷新素材库", onClick: loadLibrary }, "↻"),
        h("button", { className: "sv-icon-btn", type: "button", title: "收起面板", onClick: onClose }, h(DrawerCollapseArrowIcon))
      )
    ),
    h(
      "div",
      {
        className: "sv-left-drawer-body",
        onMouseDown: handleAssetMarqueeMouseDown
      },
      h(
        "div",
        { style: { fontSize: "11px", color: "#9ca3af", lineHeight: 1.45, padding: "2px 2px 4px" } },
        boxSelectedIds.length > 1
          ? `已多选 ${boxSelectedIds.length} 个素材：可直接点击「打组」、拖入工程，或右键批量删除。`
          : "拖拽文件/文件夹或点击添加；空白处拖拉框选或按住 Ctrl 点击可多选素材。"
      ),

      openGroup && isAllTab
        ? h(
            React.Fragment,
            null,
            h(
              "div",
              { style: { display: "flex", gap: "5px", alignItems: "center" } },
              isEditingGroupName
                ? h("input", {
                    className: "sv-input sv-asset-rename-input",
                    style: { padding: "5px 8px", fontSize: "12px", flex: 1, minWidth: 0 },
                    value: editingGroupName,
                    autoFocus: true,
                    placeholder: "编辑分组名称...",
                    onClick: (e) => e.stopPropagation(),
                    onMouseDown: (e) => e.stopPropagation(),
                    onChange: (e) => setEditingGroupName(e.target.value),
                    onBlur: () => handleRenameGroup(),
                    onKeyDown: (e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleRenameGroup();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setEditingGroupName(openGroup.name || "");
                        setIsEditingGroupName(false);
                      }
                    }
                  })
                : h(
                    "div",
                    {
                      className: "sv-input",
                      style: {
                        padding: "5px 8px",
                        fontSize: "12px",
                        flex: 1,
                        minWidth: 0,
                        cursor: "text",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        userSelect: "none"
                      },
                      title: "双击修改分组名称",
                      onDoubleClick: () => {
                        setEditingGroupName(openGroup.name || "");
                        setIsEditingGroupName(true);
                      }
                    },
                    openGroup.name || "未命名分组"
                  ),
              isEditingGroupName
                ? h(
                    "button",
                    {
                      className: "sv-btn sm primary",
                      type: "button",
                      onMouseDown: (e) => e.preventDefault(),
                      onClick: () => handleRenameGroup()
                    },
                    "保存名称"
                  )
                : h(
                    "button",
                    {
                      className: "sv-btn sm",
                      type: "button",
                      onClick: () => {
                        setEditingGroupName(openGroup.name || "");
                        setIsEditingGroupName(true);
                      }
                    },
                    "编辑"
                  )
            ),
            h(
              "div",
              { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
              h("button", { className: "sv-btn sm", type: "button", onClick: () => handleNativeImport(openGroup.id) }, "+ 往组内添素材"),
              h("button", { className: "sv-btn sm danger", type: "button", onClick: (e) => handleDissolveGroup(openGroup.id, e) }, "解散分组")
            ),
            groupMembers.length === 0
              ? h("div", { className: "sv-empty" }, "该分组暂无素材，可点击「+ 往组内添素材」或直接拖入。")
              : h("div", { className: "sv-asset-grid" }, groupMembers.map((it) => renderAssetItemCard(it)))
          )
        : h(
            React.Fragment,
            null,
            h(
              "div",
              { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
              h("button", { className: "sv-btn sm primary", type: "button", onClick: () => handleNativeImport(null) }, "+ 添加素材"),
              isAllTab
                ? h(
                    "button",
                    {
                      className: `sv-btn sm ${selectMode || hasMultiSelectionForGroup ? "primary" : ""}`,
                      type: "button",
                      onClick: () => {
                        if (!selectMode && hasMultiSelectionForGroup) {
                          handleCreateGroup(validMultiSelectedIds);
                          return;
                        }
                        setSelectMode((v) => !v);
                        setSelectedIds([]);
                        setBoxSelectedIds([]);
                      }
                    },
                    selectMode
                      ? "取消打组"
                      : hasMultiSelectionForGroup
                        ? `打组 (${validMultiSelectedIds.length})`
                        : "多选打组"
                  )
                : null
            ),
            h(
              "div",
              { className: "sv-cats" },
              [
                { key: "all", label: "全部" },
                { key: "image", label: "图片" },
                { key: "video", label: "视频" },
                { key: "audio", label: "音频" }
              ].map((tab) =>
                h(
                  "button",
                  {
                    key: tab.key,
                    type: "button",
                    className: `sv-chip ${mediaFilter === tab.key ? "active" : ""}`,
                    onClick: () => {
                      setMediaFilter(tab.key);
                      setBoxSelectedIds([]);
                      if (tab.key !== "all") {
                        setSelectMode(false);
                        setSelectedIds([]);
                        setOpenGroupId(null);
                      }
                    }
                  },
                  tab.label
                )
              )
            ),

            isAllTab && selectMode
              ? h(
                  "div",
                  { className: "sv-batch-bar" },
                  h("div", { style: { fontSize: "11px", color: "#cbd5e1" } }, `已勾选 ${selectedIds.length} 张图片，输入组名后点击打组：`),
                  h(
                    "div",
                    { style: { display: "flex", gap: "5px" } },
                    h("input", {
                      className: "sv-input",
                      style: { padding: "4px 7px", fontSize: "11.5px", flex: 1 },
                      value: newGroupName,
                      placeholder: "输入分组名称（如：新款鞋三视图）",
                      onChange: (e) => setNewGroupName(e.target.value),
                      onKeyDown: (e) => {
                        if (e.key === "Enter") handleCreateGroup();
                      }
                    }),
                    h("button", { className: "sv-btn sm primary", type: "button", disabled: selectedIds.length === 0, onClick: handleCreateGroup }, "确认打组")
                  )
                )
              : null,

            isAllTab && groups.length > 0
              ? h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", gap: "7px" } },
                  h("div", { className: "sv-label" }, `产品分组 (${groups.length})`),
                  groups.map((grp) => {
                    const members = items.filter((it) => it.groupId === grp.id);
                    const validMembers = members.filter((m) => m.exists);
                    const missingCount = members.length - validMembers.length;
                    return h(
                      "div",
                      {
                        key: grp.id,
                        className: `sv-asset-group-card ${dragOverGroupId === grp.id ? "drag-over" : ""}`,
                        draggable: validMembers.length > 0,
                        style: validMembers.length > 0 ? { cursor: "grab" } : undefined,
                        title: validMembers.length > 0 ? "拖拽整个分组到画布工程引用 · 可拖入新图片/视频/音频到此分组 · 点击进入编辑" : "可拖入图片/视频/音频到此分组 · 点击进入编辑",
                        onDragEnter: (e) => {
                          const hasInternalAsset =
                            Array.from(e.dataTransfer?.types || []).includes("application/x-sv-asset") ||
                            draggingAssetIdsRef.current.length > 0;
                          if (!hasInternalAsset && !isExternalFileDrag(e)) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (dragOverGroupId !== grp.id) setDragOverGroupId(grp.id);
                        },
                        onDragOver: (e) => {
                          const hasInternalAsset =
                            Array.from(e.dataTransfer?.types || []).includes("application/x-sv-asset") ||
                            draggingAssetIdsRef.current.length > 0;
                          if (!hasInternalAsset && !isExternalFileDrag(e)) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (e.dataTransfer) e.dataTransfer.dropEffect = hasInternalAsset ? "move" : "copy";
                          if (dragOverGroupId !== grp.id) setDragOverGroupId(grp.id);
                        },
                        onDragLeave: (e) => {
                          if (!e.currentTarget.contains(e.relatedTarget)) {
                            setDragOverGroupId((prev) => (prev === grp.id ? null : prev));
                          }
                        },
                        onDrop: (e) => {
                          const hasInternalAsset =
                            Array.from(e.dataTransfer?.types || []).includes("application/x-sv-asset") ||
                            draggingAssetIdsRef.current.length > 0;
                          const hasExternal = isExternalFileDrag(e);
                          if (!hasInternalAsset && !hasExternal) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverGroupId(null);
                          assetDragDepthRef.current = 0;
                          setDragOverAssets(false);
                          if (hasInternalAsset) {
                            let draggedIds = [];
                            try {
                              const raw = e.dataTransfer.getData("application/x-sv-asset");
                              const parsed = raw ? JSON.parse(raw) : null;
                              if (Array.isArray(parsed?.items)) {
                                draggedIds = parsed.items.map((x) => x && x.id).filter(Boolean);
                              }
                            } catch {}
                            if (draggedIds.length === 0 && draggingAssetIdsRef.current.length > 0) {
                              draggedIds = [...draggingAssetIdsRef.current];
                            }
                            draggingAssetIdsRef.current = [];
                            const nonGroupIds = draggedIds.filter((id) => {
                              const found = items.find((it) => it.id === id);
                              return found && found.groupId !== grp.id;
                            });
                            if (nonGroupIds.length > 0) {
                              handleMoveAssetsToGroup(nonGroupIds, grp);
                            }
                            return;
                          }
                          if (hasExternal) {
                            handleDropToAssets(e.dataTransfer, grp.id);
                          }
                        },
                        onDragStart:
                          validMembers.length > 0
                            ? (e) => {
                                e.dataTransfer.effectAllowed = "copyMove";
                                draggingAssetIdsRef.current = validMembers.map((x) => x.id).filter(Boolean);
                                e.dataTransfer.setData(
                                  "application/x-sv-asset",
                                  JSON.stringify({ kind: "assets", groupName: grp.name, items: validMembers })
                                );
                                e.dataTransfer.setData("text/plain", grp.name || "asset-group");
                              }
                            : undefined,
                        onDragEnd: () => {
                          draggingAssetIdsRef.current = [];
                          setDragOverGroupId(null);
                        },
                        onClick: () => setOpenGroupId(grp.id)
                      },
                      h(
                        "div",
                        { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" } },
                        h(
                          "span",
                          { style: { fontSize: "12.5px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                          `📁 ${grp.name} (${members.length})`
                        ),
                        h(
                          "div",
                          { style: { display: "flex", gap: "4px", flexShrink: 0 } },
                          h(
                            "button",
                            {
                              type: "button",
                              className: "sv-btn sm primary",
                              style: { padding: "2px 6px", fontSize: "10px" },
                              disabled: validMembers.length === 0,
                              onClick: (e) => {
                                e.stopPropagation();
                                onReferenceAssetsToProject(validMembers, activeProject.id);
                              }
                            },
                            "整组引用"
                          ),
                          h(
                            "button",
                            {
                              type: "button",
                              className: "sv-btn sm",
                              style: { padding: "2px 6px", fontSize: "10px" },
                              onClick: (e) => {
                                e.stopPropagation();
                                setOpenGroupId(grp.id);
                              }
                            },
                            "编辑"
                          )
                        )
                      ),
                      missingCount > 0
                        ? h("div", { style: { fontSize: "10.5px", color: "#fbbf24" } }, `⚠ 组内有 ${missingCount} 张未找到源文件，点进入重新定位`)
                        : null,
                      members.length > 0
                        ? h(
                            "div",
                            { className: "sv-asset-collage" },
                            members.slice(0, 4).map((m) =>
                              h(
                                "div",
                                { key: m.id, className: "sv-asset-collage-cell", title: m.name },
                                !m.exists
                                  ? h("span", null, "丢失")
                                  : (m.mediaType || "image") === "video"
                                    ? h("video", { src: `${m.url}#t=0.1`, muted: true, preload: "metadata", draggable: false })
                                    : (m.mediaType || "image") === "audio"
                                      ? h("span", { style: { fontSize: "14px", color: "#93c5fd" } }, "🎵")
                                      : h("img", { src: m.url, alt: m.name, draggable: false })
                              )
                            )
                          )
                        : null
                    );
                  })
                )
              : null,

            h("div", { className: "sv-label" }, `素材列表 (${displayedItems.length})`),
            loading && items.length === 0
              ? h("div", { className: "sv-empty" }, "加载素材库中...")
              : displayedItems.length === 0
                ? h("div", { className: "sv-empty" }, "暂无素材。\n拖拽图片/视频/音频或整个文件夹到此处，或点击「+ 添加素材」。")
                : h("div", { className: "sv-asset-grid" }, displayedItems.map((it) => renderAssetItemCard(it)))
          )
    ),
    assetMarquee
      ? h("div", {
          className: "sv-marquee-box",
          style: {
            left: `${assetMarquee.left}px`,
            top: `${assetMarquee.top}px`,
            width: `${assetMarquee.width}px`,
            height: `${assetMarquee.height}px`
          }
        })
      : null,
    assetCtxMenu
      ? h(
          "div",
          {
            className: "sv-asset-context-menu",
            style: {
              left: `${assetCtxMenu.x}px`,
              top: `${assetCtxMenu.y}px`
            },
            onMouseDown: (e) => e.stopPropagation()
          },
          (assetCtxMenu.targetIds || []).length <= 1
            ? h(
                "button",
                {
                  type: "button",
                  className: "sv-asset-context-btn",
                  onClick: () => {
                    const target = assetCtxMenu.item;
                    setAssetCtxMenu(null);
                    setEditingItemId(target.id);
                    setEditingItemName(target.name || "");
                  }
                },
                "✏️ 重命名"
              )
            : null,
          openGroup && isAllTab
            ? h(
                "button",
                {
                  type: "button",
                  className: "sv-asset-context-btn",
                  onClick: () => {
                    const idsToMoveOut =
                      Array.isArray(assetCtxMenu.targetIds) && assetCtxMenu.targetIds.length > 0
                        ? assetCtxMenu.targetIds
                        : [assetCtxMenu.item.id];
                    setAssetCtxMenu(null);
                    setBoxSelectedIds([]);
                    handleRemoveAssetsFromGroup(idsToMoveOut);
                  }
                },
                (assetCtxMenu.targetIds || []).length > 1
                  ? `📤 批量移出分组 (${assetCtxMenu.targetIds.length})`
                  : "📤 移出分组"
              )
            : null,
          h(
            "button",
            {
              type: "button",
              className: "sv-asset-context-btn danger",
              onClick: () => {
                const idsToDel =
                  Array.isArray(assetCtxMenu.targetIds) && assetCtxMenu.targetIds.length > 0
                    ? assetCtxMenu.targetIds
                    : [assetCtxMenu.item.id];
                setAssetCtxMenu(null);
                setBoxSelectedIds([]);
                handleDeleteAssets(idsToDel);
              }
            },
            (assetCtxMenu.targetIds || []).length > 1
              ? `🗑️ 批量删除 (${assetCtxMenu.targetIds.length})`
              : "🗑️ 删除"
          )
        )
      : null
  );
}
