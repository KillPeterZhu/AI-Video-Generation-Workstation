function VideoStudioApp() {
  const DEFAULT_CANVAS_SCALE = 0.75;
  const nextCreateOrderRef = useRef(1);
  const createCanvasProject = (seq, pos = { x: 0, y: 0 }, cfg = null) => ({
    id: `proj_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 6)}`,
    seq,
    name: "",
    createdOrder: nextCreateOrderRef.current++,
    x: pos.x,
    y: pos.y,
    selectedScenePaths: [],
    productImages: [],
    referenceVideos: [],
    referenceAudios: [],
    prompt: "",
    providerId: cfg?.activeProviderId || "sandai-cn",
    model: cfg?.model || "magi-2",
    durationInput: "5",
    aspectRatio: "9:16",
    resolution: cfg?.defaultResolution || "1080p",
    generateAudio: cfg?.defaultGenerateAudio !== false,
    enhancePrompt: false,
    generationMode: "realtime",
    completionWindowHours: DEFAULT_OFFLINE_WINDOW_HOURS,
    modeLocked: false,
    taskId: null,
    viewMode: "draft",
    submitting: false
  });

  const [config, setConfig] = useState(null);
  const scenes = [];

  const restoredCanvasRef = useRef(null);
  if (!restoredCanvasRef.current) {
    let restoredProjects = null;
    let restoredActiveId = "";
    let restoredView = null;
    try {
      const raw = localStorage.getItem(CANVAS_PROJECTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.projects) && parsed.projects.length > 0) {
          restoredProjects = parsed.projects.slice(0, MAX_CANVAS_PROJECTS).map((p, idx) => {
            const seq = Number.isInteger(Number(p?.seq)) && Number(p.seq) > 0 ? Number(p.seq) : idx + 1;
            const cleanProducts = Array.isArray(p?.productImages)
              ? p.productImages
                  .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                  .map((item) => ({ ...item, dataUrl: undefined }))
              : [];
            const cleanVideos = Array.isArray(p?.referenceVideos)
              ? p.referenceVideos
                  .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                  .map((item) => ({ ...item, dataUrl: undefined }))
              : [];
            const cleanAudios = Array.isArray(p?.referenceAudios)
              ? p.referenceAudios
                  .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                  .map((item) => ({ ...item, dataUrl: undefined }))
              : [];
            return {
              id: typeof p?.id === "string" && p.id.trim() ? p.id : `proj_${Date.now()}_${seq}`,
              seq,
              name: typeof p?.name === "string" ? p.name.trim() : "",
              createdOrder: Number(p?.createdOrder) || idx + 1,
              x: Number.isFinite(Number(p?.x)) ? Number(p.x) : 0,
              y: Number.isFinite(Number(p?.y)) ? Number(p.y) : 0,
              selectedScenePaths: Array.isArray(p?.selectedScenePaths) ? p.selectedScenePaths.filter((s) => typeof s === "string") : [],
              productImages: cleanProducts,
              referenceVideos: cleanVideos,
              referenceAudios: cleanAudios,
              prompt: typeof p?.prompt === "string" ? p.prompt : "",
              providerId: typeof p?.providerId === "string" && p.providerId ? p.providerId : "sandai-cn",
              model: typeof p?.model === "string" && p.model ? p.model : "magi-2",
              durationInput: typeof p?.durationInput === "string" ? p.durationInput : "5",
              aspectRatio: typeof p?.aspectRatio === "string" && p.aspectRatio ? p.aspectRatio : "9:16",
              resolution: typeof p?.resolution === "string" && p.resolution ? p.resolution : "1080p",
              generateAudio: p?.generateAudio !== false,
              enhancePrompt: false,
              generationMode: p?.generationMode === "offline" ? "offline" : "realtime",
              completionWindowHours: (() => {
                const n = Math.round(Number(p?.completionWindowHours));
                return Number.isFinite(n) && n >= 1 ? Math.min(168, n) : DEFAULT_OFFLINE_WINDOW_HOURS;
              })(),
              modeLocked: Boolean(p?.modeLocked || (typeof p?.taskId === "string" && p.taskId)),
              taskId: typeof p?.taskId === "string" && p.taskId ? p.taskId : null,
              viewMode: p?.viewMode === "task" && p?.taskId ? "task" : "draft",
              submitting: false
            };
          });
          restoredActiveId =
            typeof parsed?.activeProjectId === "string" && restoredProjects.some((p) => p.id === parsed.activeProjectId)
              ? parsed.activeProjectId
              : restoredProjects[0].id;
          if (
            parsed?.canvasView &&
            Number.isFinite(Number(parsed.canvasView.x)) &&
            Number.isFinite(Number(parsed.canvasView.y)) &&
            Number.isFinite(Number(parsed.canvasView.scale))
          ) {
            restoredView = {
              x: Number(parsed.canvasView.x),
              y: Number(parsed.canvasView.y),
              scale: Math.max(0.25, Math.min(2, Number(parsed.canvasView.scale)))
            };
          }
        }
      }
    } catch {}
    if (!restoredProjects || restoredProjects.length === 0) {
      const fallback = createCanvasProject(1, { x: 0, y: 0 }, null);
      restoredProjects = [fallback];
      restoredActiveId = fallback.id;
    }
    const maxOrder = restoredProjects.reduce((m, p) => Math.max(m, Number(p.createdOrder) || 1), 1);
    nextCreateOrderRef.current = maxOrder + 1;
    restoredCanvasRef.current = {
      projects: restoredProjects,
      activeProjectId: restoredActiveId,
      canvasView: restoredView
    };
  }
  const [projects, setProjects] = useState(() => restoredCanvasRef.current.projects);
  const [activeProjectId, setActiveProjectId] = useState(() => restoredCanvasRef.current.activeProjectId);
  const [projectZOrder, setProjectZOrder] = useState(() =>
    (restoredCanvasRef.current.projects || []).map((p) => p.id)
  );
  const projectsRef = useRef(projects);
  const activeProjectIdRef = useRef(activeProjectId);

  const bringProjectToFront = useCallback((pid) => {
    if (!pid) return;
    setProjectZOrder((prev) => {
      if (prev.length > 0 && prev[prev.length - 1] === pid) return prev;
      return [...prev.filter((id) => id !== pid), pid];
    });
  }, []);

  useEffect(() => {
    projectsRef.current = projects;
    const idSet = new Set(projects.map((p) => p.id));
    setProjectZOrder((prev) => {
      const kept = prev.filter((id) => idSet.has(id));
      const keptSet = new Set(kept);
      const added = projects.map((p) => p.id).filter((id) => !keptSet.has(id));
      if (added.length === 0 && kept.length === prev.length) return prev;
      return [...kept, ...added];
    });
  }, [projects]);

  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
    if (activeProjectId) bringProjectToFront(activeProjectId);
  }, [activeProjectId, bringProjectToFront]);

  const [draggingDockProjectId, setDraggingDockProjectId] = useState(null);
  const uploadTargetProjectIdRef = useRef(restoredCanvasRef.current.activeProjectId);
  const imageInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const mediaInputRef = useRef(null);
  const projectTextareaRefs = useRef({});

  const [tasks, setTasks] = useState([]);
  const tasksRef = useRef(tasks);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);
  const submittingProjectIdsRef = useRef(new Set());
  const [concurrency, setConcurrency] = useState({ active: 0, max: 5, waiting: 0 });
  const [errorMsg, setErrorMsg] = useState("");
  const [clickedProjectId, setClickedProjectId] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  useEffect(() => {
    if (!infoMsg) return;
    const timer = setTimeout(() => setInfoMsg(""), 2000);
    return () => clearTimeout(timer);
  }, [infoMsg]);
  const [renderedSettings, setRenderedSettings] = useState(false);
  const [settingsClosing, setSettingsClosing] = useState(false);
  const settingsCloseTimerRef = useRef(null);
  const [renderedPromptChat, setRenderedPromptChat] = useState(false);
  const [promptChatClosing, setPromptChatClosing] = useState(false);
  const [agentSending, setAgentSending] = useState(false);
  const promptChatCloseTimerRef = useRef(null);
  const isAgentEnabled = Boolean(config?.agentEnabled);
  useEffect(() => {
    if (isAgentEnabled) return;
    if (promptChatCloseTimerRef.current) {
      clearTimeout(promptChatCloseTimerRef.current);
      promptChatCloseTimerRef.current = null;
    }
    setRenderedPromptChat(false);
    setPromptChatClosing(false);
    setAgentSending(false);
  }, [isAgentEnabled]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(null);
  const activeWorkspaceIdRef = useRef(activeWorkspaceId);
  useEffect(() => {
    activeWorkspaceIdRef.current = activeWorkspaceId;
  }, [activeWorkspaceId]);
  const [workspaces, setWorkspaces] = useState([]);
  const [workspacesLoading, setWorkspacesLoading] = useState(true);

  const loadWorkspaces = useCallback(async () => {
    setWorkspacesLoading(true);
    try {
      const data = await apiRequest(API.workspaces);
      setWorkspaces(Array.isArray(data?.workspaces) ? data.workspaces : []);
    } catch {
      setWorkspaces([]);
    } finally {
      setWorkspacesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  const currentWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const normalizeWorkspaceCanvas = useCallback(
    (canvasState) => {
      let restoredProjects = null;
      let restoredActiveId = "";
      let restoredView = { x: 0, y: 0, scale: DEFAULT_CANVAS_SCALE };
      if (Array.isArray(canvasState?.projects) && canvasState.projects.length > 0) {
        restoredProjects = canvasState.projects.slice(0, MAX_CANVAS_PROJECTS).map((p, idx) => {
          const seq = Number.isInteger(Number(p?.seq)) && Number(p.seq) > 0 ? Number(p.seq) : idx + 1;
          const cleanProducts = Array.isArray(p?.productImages)
            ? p.productImages
                .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                .map((item) => ({ ...item, dataUrl: undefined }))
            : [];
          const cleanVideos = Array.isArray(p?.referenceVideos)
            ? p.referenceVideos
                .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                .map((item) => ({ ...item, dataUrl: undefined }))
            : [];
          const cleanAudios = Array.isArray(p?.referenceAudios)
            ? p.referenceAudios
                .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
                .map((item) => ({ ...item, dataUrl: undefined }))
            : [];
          return {
            id: typeof p?.id === "string" && p.id.trim() ? p.id : `proj_${Date.now()}_${seq}`,
            seq,
            name: typeof p?.name === "string" ? p.name.trim() : "",
            createdOrder: Number(p?.createdOrder) || idx + 1,
            x: Number.isFinite(Number(p?.x)) ? Number(p.x) : 0,
            y: Number.isFinite(Number(p?.y)) ? Number(p.y) : 0,
            selectedScenePaths: Array.isArray(p?.selectedScenePaths) ? p.selectedScenePaths.filter((s) => typeof s === "string") : [],
            productImages: cleanProducts,
            referenceVideos: cleanVideos,
            referenceAudios: cleanAudios,
            prompt: typeof p?.prompt === "string" ? p.prompt : "",
            providerId: typeof p?.providerId === "string" && p.providerId ? p.providerId : (config?.activeProviderId || "sandai-cn"),
            model: typeof p?.model === "string" && p.model ? p.model : (config?.model || "magi-2"),
            durationInput: typeof p?.durationInput === "string" ? p.durationInput : "5",
            aspectRatio: typeof p?.aspectRatio === "string" && p.aspectRatio ? p.aspectRatio : "9:16",
            resolution: typeof p?.resolution === "string" && p.resolution ? p.resolution : (config?.defaultResolution || "1080p"),
            generateAudio: p?.generateAudio !== false,
            enhancePrompt: false,
            generationMode: p?.generationMode === "offline" ? "offline" : "realtime",
            completionWindowHours: (() => {
              const n = Math.round(Number(p?.completionWindowHours));
              return Number.isFinite(n) && n >= 1 ? Math.min(168, n) : DEFAULT_OFFLINE_WINDOW_HOURS;
            })(),
            modeLocked: Boolean(p?.modeLocked || (typeof p?.taskId === "string" && p.taskId)),
            taskId: typeof p?.taskId === "string" && p.taskId ? p.taskId : null,
            viewMode: p?.viewMode === "task" && p?.taskId ? "task" : "draft",
            submitting: false
          };
        });
        restoredActiveId =
          typeof canvasState?.activeProjectId === "string" && restoredProjects.some((p) => p.id === canvasState.activeProjectId)
            ? canvasState.activeProjectId
            : restoredProjects[0].id;
        if (
          canvasState?.canvasView &&
          Number.isFinite(Number(canvasState.canvasView.x)) &&
          Number.isFinite(Number(canvasState.canvasView.y)) &&
          Number.isFinite(Number(canvasState.canvasView.scale))
        ) {
          restoredView = {
            x: Number(canvasState.canvasView.x),
            y: Number(canvasState.canvasView.y),
            scale: Math.max(0.25, Math.min(2, Number(canvasState.canvasView.scale)))
          };
        }
      }
      if (!restoredProjects || restoredProjects.length === 0) {
        const fallback = createCanvasProject(1, { x: 0, y: 0 }, config);
        restoredProjects = [fallback];
        restoredActiveId = fallback.id;
      }
      const maxOrder = restoredProjects.reduce((m, p) => Math.max(m, Number(p.createdOrder) || 1), 1);
      nextCreateOrderRef.current = maxOrder + 1;
      return { projects: restoredProjects, activeProjectId: restoredActiveId, canvasView: restoredView };
    },
    [config]
  );

  const buildCompactCanvasPayload = useCallback((projList, actId, view) => {
    const compactProjects = (projList || []).map((p) => ({
      id: p.id,
      seq: p.seq,
      name: p.name || "",
      createdOrder: p.createdOrder,
      x: p.x,
      y: p.y,
      selectedScenePaths: p.selectedScenePaths,
      productImages: (p.productImages || [])
        .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
        .map(({ dataUrl, ...rest }) => rest),
      referenceVideos: (p.referenceVideos || [])
        .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
        .map(({ dataUrl, ...rest }) => rest),
      referenceAudios: (p.referenceAudios || [])
        .filter((item) => item && typeof item.existingPath === "string" && item.existingPath.trim())
        .map(({ dataUrl, ...rest }) => rest),
      prompt: p.prompt,
      providerId: p.providerId,
      model: p.model,
      durationInput: p.durationInput,
      aspectRatio: p.aspectRatio,
      resolution: p.resolution,
      generateAudio: p.generateAudio,
      enhancePrompt: false,
      generationMode: p.generationMode === "offline" ? "offline" : "realtime",
      completionWindowHours: (() => {
        const n = Math.round(Number(p?.completionWindowHours));
        return Number.isFinite(n) && n >= 1 ? Math.min(168, n) : DEFAULT_OFFLINE_WINDOW_HOURS;
      })(),
      modeLocked: Boolean(p.modeLocked || p.taskId),
      taskId: p.taskId,
      viewMode: p.viewMode
    }));
    return {
      projects: compactProjects,
      activeProjectId: actId,
      canvasView: view
    };
  }, []);

  const [viewTransition, setViewTransition] = useState("idle");
  const viewTransitionRef = useRef("idle");
  const viewTransitionTimerRef = useRef(null);
  const viewTransitionEndTimerRef = useRef(null);
  useEffect(() => {
    viewTransitionRef.current = viewTransition;
  }, [viewTransition]);
  useEffect(() => {
    return () => {
      if (viewTransitionTimerRef.current) clearTimeout(viewTransitionTimerRef.current);
      if (viewTransitionEndTimerRef.current) clearTimeout(viewTransitionEndTimerRef.current);
    };
  }, []);

  const clearViewTransitionTimers = useCallback(() => {
    if (viewTransitionTimerRef.current) {
      clearTimeout(viewTransitionTimerRef.current);
      viewTransitionTimerRef.current = null;
    }
    if (viewTransitionEndTimerRef.current) {
      clearTimeout(viewTransitionEndTimerRef.current);
      viewTransitionEndTimerRef.current = null;
    }
  }, []);

  const handleCreateWorkspace = useCallback(async () => {
    if (viewTransitionRef.current === "home-leap-out" || viewTransitionRef.current === "studio-shrink-out") return;
    clearViewTransitionTimers();
    setViewTransition("home-leap-out");
    const freshNode = createCanvasProject(1, { x: 0, y: 0 }, config);
    const initialView = { x: 0, y: 0, scale: DEFAULT_CANVAS_SCALE };
    const canvasState = buildCompactCanvasPayload([freshNode], freshNode.id, initialView);
    const startedAt = Date.now();
    let wsId = "";
    try {
      const res = await apiRequest(API.workspaces, {
        method: "POST",
        body: { name: "未命名", canvasState }
      });
      if (res?.workspace?.id) wsId = res.workspace.id;
      if (Array.isArray(res?.workspaces)) setWorkspaces(res.workspaces);
    } catch {}
    if (!wsId) {
      const now = new Date();
      const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
      wsId = `${ymd}_${Math.random().toString(16).slice(2, 8)}`;
    }
    const waitMs = Math.max(0, 160 - (Date.now() - startedAt));
    viewTransitionTimerRef.current = setTimeout(() => {
      viewTransitionTimerRef.current = null;
      nextCreateOrderRef.current = 2;
      setProjects([freshNode]);
      setActiveProjectId(freshNode.id);
      setHasSelectedCanvasNode(true);
      setCanvasView(initialView);
      canvasViewRef.current = initialView;
      resetDrawerAvoidShift();
      prevDrawerAvoidStateRef.current = { assets: false, agent: false };
      drawerOpenStateRef.current = { assets: false, agent: false };
      setClickedProjectId(freshNode.id);
      setLeftDrawer(null);
      setRenderedDrawer(null);
      setDrawerClosing(false);
      setRenderedPromptChat(false);
      setPromptChatClosing(false);
      setPendingDeleteProject(null);
      setActiveWorkspaceId(wsId);
      setViewTransition("studio-leap-in");
      viewTransitionEndTimerRef.current = setTimeout(() => {
        viewTransitionEndTimerRef.current = null;
        setViewTransition("idle");
      }, 390);
    }, waitMs);
  }, [config, buildCompactCanvasPayload, clearViewTransitionTimers]);

  const handleOpenWorkspace = useCallback(
    (ws) => {
      if (!ws || !ws.id) return;
      if (viewTransitionRef.current === "home-leap-out" || viewTransitionRef.current === "studio-shrink-out") return;
      clearViewTransitionTimers();
      setViewTransition("home-leap-out");
      const restored = normalizeWorkspaceCanvas(ws.canvasState);
      viewTransitionTimerRef.current = setTimeout(() => {
        viewTransitionTimerRef.current = null;
        setProjects(restored.projects);
        setActiveProjectId(restored.activeProjectId);
        setHasSelectedCanvasNode(false);
        setCanvasView(restored.canvasView);
        canvasViewRef.current = restored.canvasView;
        resetDrawerAvoidShift();
        prevDrawerAvoidStateRef.current = { assets: false, agent: false };
        drawerOpenStateRef.current = { assets: false, agent: false };
        setClickedProjectId("");
        setLeftDrawer(null);
        setRenderedDrawer(null);
        setDrawerClosing(false);
        setRenderedPromptChat(false);
        setPromptChatClosing(false);
        setPendingDeleteProject(null);
        setActiveWorkspaceId(ws.id);
        setViewTransition("studio-leap-in");
        viewTransitionEndTimerRef.current = setTimeout(() => {
          viewTransitionEndTimerRef.current = null;
          setViewTransition("idle");
        }, 390);
      }, 160);
    },
    [normalizeWorkspaceCanvas, clearViewTransitionTimers]
  );

  const handleBackToHome = useCallback(async () => {
    if (viewTransitionRef.current === "home-leap-out" || viewTransitionRef.current === "studio-shrink-out") return;
    clearViewTransitionTimers();
    setViewTransition("studio-shrink-out");
    const startedAt = Date.now();
    const curWsId = activeWorkspaceIdRef.current;
    if (curWsId) {
      try {
        const canvasState = buildCompactCanvasPayload(projectsRef.current, activeProjectIdRef.current, canvasViewRef.current);
        const res = await apiRequest(API.workspaces, {
          method: "POST",
          body: { id: curWsId, canvasState }
        });
        if (Array.isArray(res?.workspaces)) setWorkspaces(res.workspaces);
        else await loadWorkspaces();
      } catch {
        loadWorkspaces().catch(() => {});
      }
    }
    const waitMs = Math.max(0, 160 - (Date.now() - startedAt));
    viewTransitionTimerRef.current = setTimeout(() => {
      viewTransitionTimerRef.current = null;
      resetDrawerAvoidShift();
      prevDrawerAvoidStateRef.current = { assets: false, agent: false };
      drawerOpenStateRef.current = { assets: false, agent: false };
      setLeftDrawer(null);
      setRenderedDrawer(null);
      setDrawerClosing(false);
      setRenderedPromptChat(false);
      setPromptChatClosing(false);
      setPendingDeleteProject(null);
      setActiveWorkspaceId(null);
      setViewTransition("home-shrink-in");
      viewTransitionEndTimerRef.current = setTimeout(() => {
        viewTransitionEndTimerRef.current = null;
        setViewTransition("idle");
      }, 350);
    }, waitMs);
  }, [buildCompactCanvasPayload, loadWorkspaces, clearViewTransitionTimers]);

  const handleRenameWorkspace = useCallback(async (wsId, nextName) => {
    const clean = String(nextName || "").trim();
    if (!wsId || !clean) return;
    try {
      const res = await apiRequest(API.workspaceRename, {
        method: "POST",
        body: { id: wsId, name: clean }
      });
      if (Array.isArray(res?.workspaces)) setWorkspaces(res.workspaces);
      else await loadWorkspaces();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [loadWorkspaces]);

  const handleDeleteWorkspace = useCallback(async (ws) => {
    if (!ws || !ws.id) return;
    try {
      const res = await apiRequest(API.workspaceDelete, {
        method: "POST",
        body: { id: ws.id }
      });
      if (Array.isArray(res?.workspaces)) setWorkspaces(res.workspaces);
      else await loadWorkspaces();
      try {
        localStorage.removeItem(getWorkspaceChatSessionsKey(ws.id));
      } catch {}
      setInfoMsg(`已删除工程「${ws.name || "未命名"}」。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [loadWorkspaces]);

  const [leftDrawer, setLeftDrawer] = useState(null);
  const leftDrawerRef = useRef(leftDrawer);
  useEffect(() => {
    leftDrawerRef.current = leftDrawer;
  }, [leftDrawer]);
  const [renderedDrawer, setRenderedDrawer] = useState(null);
  const [drawerClosing, setDrawerClosing] = useState(false);
  const drawerCloseTimerRef = useRef(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [nodeCtxMenu, setNodeCtxMenu] = useState(null);
  const [openStackMap, setOpenStackMap] = useState({});
  const [confirmDeleteStackTaskId, setConfirmDeleteStackTaskId] = useState("");
  const [sparseGenerateConfirm, setSparseGenerateConfirm] = useState(null);
  const [renamingCanvasProjId, setRenamingCanvasProjId] = useState(null);
  const [renamingCanvasName, setRenamingCanvasName] = useState("");
  const [pendingDeleteProject, setPendingDeleteProject] = useState(null);
  const [promptEditorState, setPromptEditorState] = useState(null);
  const [skillEditorState, setSkillEditorState] = useState(null);
  const [syncedChatDraft, setSyncedChatDraft] = useState(null);

  // Infinite canvas pan / zoom & draggable project nodes state
  const [canvasView, setCanvasView] = useState(() => restoredCanvasRef.current.canvasView || { x: 0, y: 0, scale: DEFAULT_CANVAS_SCALE });
  const [dragMode, setDragMode] = useState(null); // null | "pan" | "node"
  const [draggingProjectId, setDraggingProjectId] = useState(null);
  const [alignmentGuides, setAlignmentGuides] = useState({ vertical: null, horizontal: null });
  const [hasSelectedCanvasNode, setHasSelectedCanvasNode] = useState(true);
  const hasSelectedCanvasNodeRef = useRef(hasSelectedCanvasNode);
  useEffect(() => {
    hasSelectedCanvasNodeRef.current = hasSelectedCanvasNode;
  }, [hasSelectedCanvasNode]);
  const canvasViewportRef = useRef(null);
  const canvasViewRef = useRef(canvasView);
  const cameraTargetRef = useRef(null);
  const drawerAvoidShiftRef = useRef({ active: false, baseX: 0, baseY: 0, baseScale: DEFAULT_CANVAS_SCALE, shiftX: 0 });
  const resetDrawerAvoidShift = useCallback(() => {
    drawerAvoidShiftRef.current = { active: false, baseX: 0, baseY: 0, baseScale: DEFAULT_CANVAS_SCALE, shiftX: 0 };
  }, []);
  const prevDrawerAvoidStateRef = useRef({ assets: false, agent: false });
  const drawerOpenStateRef = useRef({ assets: false, agent: false });
  const dragMetaRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const handleAddProjectNodeRef = useRef(null);

  useEffect(() => {
    canvasViewRef.current = canvasView;
  }, [canvasView]);

  // Debounced auto-persistence of canvas projects & viewport to localStorage + workspace store
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const payload = buildCompactCanvasPayload(projects, activeProjectId, canvasView);
        localStorage.setItem(CANVAS_PROJECTS_STORAGE_KEY, JSON.stringify(payload));
        if (activeWorkspaceIdRef.current) {
          apiRequest(API.workspaces, {
            method: "POST",
            body: { id: activeWorkspaceIdRef.current, canvasState: payload }
          })
            .then((res) => {
              if (Array.isArray(res?.workspaces)) setWorkspaces(res.workspaces);
            })
            .catch(() => {});
        }
      } catch {}
    }, 450);
    return () => clearTimeout(timer);
  }, [projects, activeProjectId, canvasView, activeWorkspaceId, buildCompactCanvasPayload]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const updateProject = useCallback((projectId, updater) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return typeof updater === "function" ? updater(p) : { ...p, ...updater };
      })
    );
  }, []);

  const insertTextAtProjectPrompt = useCallback((proj, snippet, triggerMention = false) => {
    if (!proj) return;
    const el = projectTextareaRefs.current[proj.id];
    const cur = proj.prompt || "";
    const start = el && typeof el.selectionStart === "number" ? el.selectionStart : cur.length;
    const end = el && typeof el.selectionEnd === "number" ? el.selectionEnd : cur.length;
    const nextText = cur.slice(0, start) + snippet + cur.slice(end);
    const nextPos = start + snippet.length;
    updateProject(proj.id, { prompt: nextText });
    setTimeout(() => {
      const ta = projectTextareaRefs.current[proj.id];
      if (ta) {
        ta.focus();
        try { ta.setSelectionRange(nextPos, nextPos); } catch {}
        if (triggerMention) ta.click();
      }
    }, 0);
  }, [updateProject]);

  const [showCanvasHint, setShowCanvasHint] = useState(false);
  const [newlyAddedProjectId, setNewlyAddedProjectId] = useState(null);
  const newlyAddedTimerRef = useRef(null);
  const cameraAnimRef = useRef(null);

  const cancelCameraAnim = useCallback(() => {
    if (cameraAnimRef.current) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    cameraTargetRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelCameraAnim();
      if (newlyAddedTimerRef.current) clearTimeout(newlyAddedTimerRef.current);
      if (drawerCloseTimerRef.current) clearTimeout(drawerCloseTimerRef.current);
      if (settingsCloseTimerRef.current) clearTimeout(settingsCloseTimerRef.current);
      if (promptChatCloseTimerRef.current) clearTimeout(promptChatCloseTimerRef.current);
    };
  }, [cancelCameraAnim]);

  const animateCanvasTo = useCallback((targetX, targetY, targetScale, durationMs = 420) => {
    cancelCameraAnim();
    const start = canvasViewRef.current || { x: 0, y: 0, scale: 1 };
    const endX = Math.round(targetX);
    const endY = Math.round(targetY);
    const endScale = Number.isFinite(targetScale) ? targetScale : start.scale || 1;
    const dx = endX - start.x;
    const dy = endY - start.y;
    const ds = endScale - start.scale;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(ds) < 0.0005) {
      const snapped = { x: endX, y: endY, scale: endScale };
      canvasViewRef.current = snapped;
      setCanvasView(snapped);
      return;
    }
    cameraTargetRef.current = { x: endX, y: endY, scale: endScale };
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - p, 3);
      const nextView =
        p >= 1
          ? { x: endX, y: endY, scale: endScale }
          : {
              x: Math.round(start.x + dx * ease),
              y: Math.round(start.y + dy * ease),
              scale: Number((start.scale + ds * ease).toFixed(4))
            };
      canvasViewRef.current = nextView;
      setCanvasView(nextView);
      if (p < 1) {
        cameraAnimRef.current = requestAnimationFrame(step);
      } else {
        cameraAnimRef.current = null;
        cameraTargetRef.current = null;
      }
    };
    cameraAnimRef.current = requestAnimationFrame(step);
  }, [cancelCameraAnim]);

  const focusProjectInView = useCallback((proj, nextScale = DEFAULT_CANVAS_SCALE, animate = true) => {
    if (!proj) return;
    const requestedScale = Number.isFinite(nextScale) ? nextScale : canvasViewRef.current.scale || DEFAULT_CANVAS_SCALE;
    const vp = canvasViewportRef.current;
    const viewportW = vp?.clientWidth || window.innerWidth || 1000;
    const viewportH = vp?.clientHeight || window.innerHeight || 760;
    const stageEl = vp?.querySelector?.(`[data-project-stage-id="${proj.id}"]`);
    const measuredH = stageEl ? stageEl.offsetHeight : 0;
    const isPortrait = (proj.aspectRatio || "9:16") === "9:16";
    const estimatedExpandedH = isPortrait ? 750 : 640;
    const stageH = Math.max(measuredH || 560, estimatedExpandedH);
    const stageW = 600;
    const leftRailReserve = 88;
    const rightMarginReserve = 24;
    const usableW = Math.max(360, viewportW - leftRailReserve - rightMarginReserve);
    const maxFittingScaleH = Math.max(0.45, Number(((viewportH - 108) / stageH).toFixed(4)));
    const maxFittingScaleW = Math.max(0.45, Number((usableW / stageW).toFixed(4)));
    const finalScale = Math.min(requestedScale, maxFittingScaleH, maxFittingScaleW);
    const worldCenterY = (Number(proj.y) || 0) - 290 + stageH / 2;
    const horizontalShift = Math.round((leftRailReserve - rightMarginReserve) / 2);
    const targetX = Math.round(-(Number(proj.x) || 0) * finalScale + horizontalShift);
    const targetY = Math.round(-worldCenterY * finalScale + 10);
    resetDrawerAvoidShift();
    if (animate) {
      animateCanvasTo(targetX, targetY, finalScale, 420);
    } else {
      cancelCameraAnim();
      const snapped = { x: targetX, y: targetY, scale: finalScale };
      canvasViewRef.current = snapped;
      setCanvasView(snapped);
    }
  }, [animateCanvasTo, cancelCameraAnim, resetDrawerAvoidShift]);

  const focusActiveProject = useCallback(() => {
    const list = projectsRef.current;
    const cur = list.find((p) => p.id === activeProjectIdRef.current) || list[0];
    if (cur) focusProjectInView(cur, DEFAULT_CANVAS_SCALE);
  }, [focusProjectInView]);

  const isProjectEmpty = useCallback((proj) => {
    if (!proj) return true;
    return (
      !String(proj.prompt || "").trim() &&
      (proj.selectedScenePaths || []).length === 0 &&
      (proj.productImages || []).length === 0 &&
      (proj.referenceVideos || []).length === 0 &&
      (proj.referenceAudios || []).length === 0
    );
  }, []);

  const cleanupUnreferencedVideoCache = useCallback((candidatePaths, nextProjects) => {
    const raw = (Array.isArray(candidatePaths) ? candidatePaths : [])
      .map((p) => (typeof p === "string" ? p.trim() : ""))
      .filter((p) => p && /[\\/]video_cache[\\/]/i.test(p));
    if (raw.length === 0) return;
    const activeRefs = new Set();
    for (const p of Array.isArray(nextProjects) ? nextProjects : []) {
      for (const im of Array.isArray(p?.productImages) ? p.productImages : []) {
        if (im?.existingPath) activeRefs.add(String(im.existingPath).trim().toLowerCase());
      }
      for (const v of Array.isArray(p?.referenceVideos) ? p.referenceVideos : []) {
        if (v?.existingPath) activeRefs.add(String(v.existingPath).trim().toLowerCase());
      }
      for (const a of Array.isArray(p?.referenceAudios) ? p.referenceAudios : []) {
        if (a?.existingPath) activeRefs.add(String(a.existingPath).trim().toLowerCase());
      }
    }
    const toDelete = Array.from(new Set(raw.filter((p) => !activeRefs.has(p.toLowerCase()))));
    if (toDelete.length === 0) return;
    apiRequest(API.videoCacheDelete, {
      method: "POST",
      body: { workspaceId: activeWorkspaceIdRef.current || "", paths: toDelete }
    }).catch(() => {});
  }, []);

  const persistFileToVideoCache = useCallback(async (file, dataUrl) => {
    const wsId = activeWorkspaceIdRef.current;
    if (!wsId) return null;
    try {
      const payload =
        file && typeof file.path === "string" && file.path.trim()
          ? { workspaceId: wsId, name: file.name || "media", sourcePath: file.path.trim() }
          : { workspaceId: wsId, name: file?.name || "media", dataUrl };
      const res = await apiRequest(API.videoCache, { method: "POST", body: payload });
      if (res?.item?.path) return res.item;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "");
      if (msg && /不支持|编码|音轨|格式|超限/.test(msg)) {
        return { validationError: msg };
      }
    }
    return null;
  }, []);

  const performDeleteProject = useCallback((projectId) => {
    const list = projectsRef.current;
    if (list.length <= 1) {
      setInfoMsg("画布至少保留 1 个视频工程。");
      return;
    }
    const deletedProj = list.find((p) => p.id === projectId);
    const nextList = list.filter((p) => p.id !== projectId);
    setProjects(nextList);
    if (deletedProj) {
      const removedPaths = [
        ...(Array.isArray(deletedProj.productImages) ? deletedProj.productImages.map((x) => x?.existingPath) : []),
        ...(Array.isArray(deletedProj.referenceVideos) ? deletedProj.referenceVideos.map((x) => x?.existingPath) : []),
        ...(Array.isArray(deletedProj.referenceAudios) ? deletedProj.referenceAudios.map((x) => x?.existingPath) : [])
      ].filter(Boolean);
      cleanupUnreferencedVideoCache(removedPaths, nextList);
    }
    const deletedOrder = deletedProj?.createdOrder || 0;
    const earlier = nextList
      .filter((p) => (p.createdOrder || 0) < deletedOrder)
      .sort((a, b) => (b.createdOrder || 0) - (a.createdOrder || 0));
    const target =
      earlier[0] ||
      [...nextList].sort((a, b) => (b.createdOrder || 0) - (a.createdOrder || 0))[0] ||
      nextList[0];
    if (target) {
      setActiveProjectId(target.id);
      focusProjectInView(target, canvasViewRef.current.scale || DEFAULT_CANVAS_SCALE, true);
    }
  }, [focusProjectInView, cleanupUnreferencedVideoCache]);

  const requestDeleteProject = useCallback((projOrId, e) => {
    if (e) e.stopPropagation();
    const list = projectsRef.current;
    if (list.length <= 1) {
      setInfoMsg("画布至少保留 1 个视频工程。");
      return;
    }
    const proj = typeof projOrId === "string" ? list.find((p) => p.id === projOrId) : projOrId;
    if (!proj) return;
    if (isProjectEmpty(proj)) {
      performDeleteProject(proj.id);
    } else {
      setPendingDeleteProject(proj);
    }
  }, [isProjectEmpty, performDeleteProject]);

  // Commit any active inline rename input whenever the user clicks anywhere outside it
  useEffect(() => {
    const onGlobalMouseDownCapture = (e) => {
      const renameInput = document.querySelector(".sv-proj-rename-input, .sv-home-rename-input, .sv-asset-rename-input");
      if (!renameInput) return;
      if (e.target && renameInput.contains(e.target)) return;
      if (document.activeElement !== renameInput) {
        try { renameInput.focus({ preventScroll: true }); } catch {}
      }
      try { renameInput.blur(); } catch {}
    };
    window.addEventListener("mousedown", onGlobalMouseDownCapture, true);
    return () => window.removeEventListener("mousedown", onGlobalMouseDownCapture, true);
  }, []);

  // Track Spacebar hold for canvas panning, Home key to jump back, Delete key to remove active project
  useEffect(() => {
    const isEditableTarget = (el) => {
      if (!el) return false;
      const tag = (el.tagName || "").toUpperCase();
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el.isContentEditable;
    };
    const onKeyDown = (e) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (String(e.key || "").toLowerCase() === "s" || e.code === "KeyS")
      ) {
        if (!activeWorkspaceIdRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        if (document.activeElement && String(document.activeElement.tagName || "").toUpperCase() === "VIDEO") {
          try { document.activeElement.blur(); } catch {}
        }
        if (!e.repeat && handleAddProjectNodeRef.current) {
          const list = projectsRef.current;
          const cur = list.find((p) => p.id === activeProjectIdRef.current) || list[0] || null;
          handleAddProjectNodeRef.current(cur);
        }
        return;
      }
      if (e.key === "Escape") {
        setContextMenu(null);
        setNodeCtxMenu(null);
        setConfirmDeleteStackTaskId("");
        setSparseGenerateConfirm(null);
        setPendingDeleteProject(null);
        return;
      }
      if (!activeWorkspaceIdRef.current) return;
      if (isEditableTarget(document.activeElement)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          adjustZoom(1.15);
          return;
        }
        if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          adjustZoom(1 / 1.15);
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          focusActiveProject();
          return;
        }
      }
      if (e.key === "Home") {
        e.preventDefault();
        focusActiveProject();
      } else if (e.key === "Delete" && !e.repeat) {
        if (!hasSelectedCanvasNodeRef.current) return;
        e.preventDefault();
        const list = projectsRef.current;
        const cur = list.find((p) => p.id === activeProjectIdRef.current) || list[0];
        if (cur) requestDeleteProject(cur);
      }
    };
    const onGlobalClick = () => {
      setContextMenu(null);
      setNodeCtxMenu(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onGlobalClick);
    window.addEventListener("contextmenu", onGlobalClick, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onGlobalClick);
      window.removeEventListener("contextmenu", onGlobalClick, true);
    };
  }, [focusActiveProject, requestDeleteProject]);

  // Ctrl + Mouse Wheel zooms canvas around cursor (re-binds whenever entering a workspace)
  useEffect(() => {
    if (!activeWorkspaceId) return;
    const el = canvasViewportRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      cancelCameraAnim();
      const rect = el.getBoundingClientRect();
      const rx = e.clientX - rect.left - rect.width / 2;
      const ry = e.clientY - rect.top - rect.height / 2;
      const cur = canvasViewRef.current;
      const zoomFactor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const rawNextScale = Math.min(2.0, Math.max(0.25, Number((cur.scale * zoomFactor).toFixed(4))));
      const nextScale = Math.abs(rawNextScale - 1) < 0.03 ? 1 : rawNextScale;
      if (nextScale === cur.scale) return;
      const wx = (rx - cur.x) / cur.scale;
      const wy = (ry - cur.y) / cur.scale;
      const nextX = Math.round(rx - wx * nextScale);
      const nextY = Math.round(ry - wy * nextScale);
      resetDrawerAvoidShift();
      const nextView = { x: nextX, y: nextY, scale: nextScale };
      canvasViewRef.current = nextView;
      setCanvasView(nextView);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [activeWorkspaceId, cancelCameraAnim, resetDrawerAvoidShift]);

  // Clean up any active window drag listeners on unmount
  useEffect(() => {
    return () => {
      if (typeof dragCleanupRef.current === "function") {
        dragCleanupRef.current();
        dragCleanupRef.current = null;
      }
    };
  }, []);

  const getNodeCardWorldBox = (proj, overrideX = null, overrideY = null) => {
    const px = overrideX !== null ? overrideX : Number(proj?.x) || 0;
    const py = overrideY !== null ? overrideY : Number(proj?.y) || 0;
    const ratio = proj?.aspectRatio || "9:16";
    let w = 440;
    let hgt = 248;
    if (ratio === "9:16") { w = 225; hgt = 400; }
    else if (ratio === "1:1") { w = 310; hgt = 310; }
    else if (ratio === "4:3") { w = 384; hgt = 288; }
    else if (ratio === "3:4") { w = 270; hgt = 360; }
    const centerX = px - 40;
    const top = py - 248;
    return { left: centerX - w / 2, right: centerX + w / 2, top, bottom: top + hgt, width: w, height: hgt };
  };

  const attachWindowDragListeners = () => {
    if (typeof dragCleanupRef.current === "function") {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
    const onMouseMove = (ev) => {
      const meta = dragMetaRef.current;
      if (!meta) return;
      const dx = ev.clientX - meta.startClientX;
      const dy = ev.clientY - meta.startClientY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        meta.moved = true;
      }
      if (meta.mode === "pan") {
        if (meta.moved) {
          resetDrawerAvoidShift();
        }
        setCanvasView((prev) => {
          const nextView = {
            ...prev,
            x: Math.round(meta.startX + dx),
            y: Math.round(meta.startY + dy)
          };
          canvasViewRef.current = nextView;
          return nextView;
        });
      } else if (meta.mode === "node" && meta.projectId) {
        const sc = canvasViewRef.current.scale || 1;
        let nx = Math.round(meta.startX + dx / sc);
        let ny = Math.round(meta.startY + dy / sc);
        const SNAP = 7;
        const allProjs = projectsRef.current || [];
        const movingProj = allProjs.find((p) => p.id === meta.projectId);
        let verticalGuide = null;
        let horizontalGuide = null;
        if (movingProj && allProjs.length > 1) {
          const curBox = getNodeCardWorldBox(movingProj, nx, ny);
          let bestVDist = SNAP + 1;
          let bestVSnapX = nx;
          let bestHDist = SNAP + 1;
          let bestHSnapY = ny;
          for (const other of allProjs) {
            if (!other || other.id === meta.projectId) continue;
            const ob = getNodeCardWorldBox(other);
            const vPairs = [
              { cur: curBox.left, target: ob.left },
              { cur: curBox.left, target: ob.right },
              { cur: curBox.right, target: ob.left },
              { cur: curBox.right, target: ob.right }
            ];
            for (const vp of vPairs) {
              const dist = Math.abs(vp.cur - vp.target);
              if (dist < bestVDist) {
                bestVDist = dist;
                bestVSnapX = Math.round(nx + (vp.target - vp.cur));
                verticalGuide = {
                  x: Math.round(vp.target),
                  y1: Math.round(Math.min(curBox.top, ob.top) - 36),
                  y2: Math.round(Math.max(curBox.bottom, ob.bottom) + 36)
                };
              }
            }
            const hPairs = [
              { cur: curBox.top, target: ob.top },
              { cur: curBox.top, target: ob.bottom },
              { cur: curBox.bottom, target: ob.top },
              { cur: curBox.bottom, target: ob.bottom }
            ];
            for (const hp of hPairs) {
              const dist = Math.abs(hp.cur - hp.target);
              if (dist < bestHDist) {
                bestHDist = dist;
                bestHSnapY = Math.round(ny + (hp.target - hp.cur));
                horizontalGuide = {
                  y: Math.round(hp.target),
                  x1: Math.round(Math.min(curBox.left, ob.left) - 36),
                  x2: Math.round(Math.max(curBox.right, ob.right) + 36)
                };
              }
            }
          }
          if (verticalGuide) nx = bestVSnapX;
          if (horizontalGuide) ny = bestHSnapY;
        }
        setAlignmentGuides({ vertical: verticalGuide, horizontal: horizontalGuide });
        setProjects((prev) =>
          prev.map((p) => (p.id === meta.projectId ? { ...p, x: nx, y: ny } : p))
        );
      }
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", onMouseUp);
      dragCleanupRef.current = null;
    };
    const onMouseUp = () => {
      cleanup();
      const meta = dragMetaRef.current;
      dragMetaRef.current = null;
      setDragMode(null);
      setDraggingProjectId(null);
      setAlignmentGuides({ vertical: null, horizontal: null });
      if (meta && meta.mode === "node" && meta.fromVideoElement) {
        const suppressNextClick = (clickEv) => {
          clickEv.preventDefault();
          clickEv.stopPropagation();
        };
        window.addEventListener("click", suppressNextClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", suppressNextClick, { capture: true }), 180);
      }
      if (meta && meta.mode === "node" && meta.fromVideoCard && !meta.moved && meta.projectId) {
        const targetProj = projectsRef.current.find((p) => p.id === meta.projectId);
        if (targetProj) {
          setHasSelectedCanvasNode(true);
          setClickedProjectId(targetProj.id);
          setActiveProjectId(targetProj.id);
          if (!drawerOpenStateRef.current.assets && !drawerOpenStateRef.current.agent) {
            requestAnimationFrame(() => {
              focusProjectInView(targetProj, canvasViewRef.current.scale || DEFAULT_CANVAS_SCALE, true);
            });
          }
        }
      }
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", onMouseUp);
    dragCleanupRef.current = cleanup;
  };

  const startCanvasPan = (e) => {
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
      try { document.activeElement.blur(); } catch {}
    }
    e.preventDefault();
    cancelCameraAnim();
    const cur = canvasViewRef.current;
    dragMetaRef.current = {
      mode: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: cur.x,
      startY: cur.y
    };
    setDragMode("pan");
    attachWindowDragListeners();
  };

  const startNodeDrag = (proj, e, fromVideoCard = false) => {
    if (e.button !== 0) return;
    setShowCanvasHint(false);
    setHasSelectedCanvasNode(true);
    setActiveProjectId(proj.id);
    bringProjectToFront(proj.id);
    if (e.target && e.target.closest && e.target.closest("button, a, input, select, textarea, [contenteditable='true']")) {
      return;
    }
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
      try { document.activeElement.blur(); } catch {}
    }
    const videoEl = e.target && e.target.closest ? e.target.closest("video") : null;
    if (videoEl) {
      const isFs = document.fullscreenElement === videoEl || document.webkitFullscreenElement === videoEl;
      const rect = videoEl.getBoundingClientRect();
      const sc = isFs ? 1 : (canvasViewRef.current.scale || 1);
      const controlsZoneH = isFs ? 76 : Math.min(rect.height * 0.3, Math.max(44, 56 * sc));
      if (rect.bottom - e.clientY <= controlsZoneH) {
        if (fromVideoCard && !isFs) {
          setClickedProjectId(proj.id);
        }
        return;
      }
      if (isFs) {
        const suppressFsClick = (clickEv) => {
          clickEv.preventDefault();
          clickEv.stopPropagation();
        };
        window.addEventListener("click", suppressFsClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", suppressFsClick, { capture: true }), 300);
        return;
      }
    }
    e.preventDefault();
    e.stopPropagation();
    dragMetaRef.current = {
      mode: "node",
      projectId: proj.id,
      fromVideoCard,
      fromVideoElement: Boolean(videoEl),
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: proj.x,
      startY: proj.y
    };
    setDraggingProjectId(proj.id);
    setDragMode("node");
    attachWindowDragListeners();
  };

  const adjustZoom = (deltaFactor) => {
    cancelCameraAnim();
    resetDrawerAvoidShift();
    setCanvasView((prev) => {
      const nextScale = Math.min(2.0, Math.max(0.25, Number((prev.scale * deltaFactor).toFixed(4))));
      const nextView = { ...prev, scale: nextScale };
      canvasViewRef.current = nextView;
      return nextView;
    });
  };

  const findNonOverlappingPos = (list, anchor) => {
    const base = anchor || list[list.length - 1] || { x: 0, y: 0 };
    const collides = (cx, cy) =>
      list.some((p) => Math.abs(cx - p.x) < 710 && Math.abs(cy - p.y) < 580);
    const candidates = [];
    for (let step = 1; step <= 10; step++) {
      candidates.push({ x: base.x + step * NODE_SPACING_X, y: base.y });
    }
    for (let step = 1; step <= 4; step++) {
      candidates.push({ x: base.x - step * NODE_SPACING_X, y: base.y });
    }
    for (let row = 1; row <= 3; row++) {
      for (let col = 0; col <= 4; col++) {
        candidates.push({ x: base.x + col * NODE_SPACING_X, y: base.y + row * 640 });
      }
    }
    for (const c of candidates) {
      if (!collides(c.x, c.y)) return c;
    }
    const maxX = list.reduce((m, p) => Math.max(m, p.x), 0);
    return { x: maxX + NODE_SPACING_X, y: base.y };
  };

  const getNextAvailableSeq = (list) => {
    const used = new Set(
      (list || []).map((p) => Number(p.seq)).filter((n) => Number.isInteger(n) && n >= 1)
    );
    let seq = 1;
    while (used.has(seq)) seq++;
    return seq;
  };

  const handleAddProjectNode = (anchorProj = null, preferredWorldPos = null) => {
    const list = projectsRef.current;
    if (list.length >= MAX_CANVAS_PROJECTS) {
      setErrorMsg(`同一画布最多可同时添加 ${MAX_CANVAS_PROJECTS} 个视频工程，可先删除闲置工程后再添加。`);
      return;
    }
    const seq = getNextAvailableSeq(list);
    const collides = (cx, cy) =>
      list.some((p) => Math.abs(cx - p.x) < 710 && Math.abs(cy - p.y) < 580);
    let pos;
    if (preferredWorldPos && !collides(preferredWorldPos.x, preferredWorldPos.y)) {
      pos = { x: Math.round(preferredWorldPos.x), y: Math.round(preferredWorldPos.y) };
    } else {
      // Place right next to the previous/active project's current position with spacing
      const latestCreated = [...list].sort((a, b) => (b.createdOrder || 0) - (a.createdOrder || 0))[0];
      const anchor = anchorProj || list.find((p) => p.id === activeProjectIdRef.current) || latestCreated || list[list.length - 1];
      pos = findNonOverlappingPos(list, anchor);
    }
    const newProj = createCanvasProject(seq, pos, config);
    const nextProjects = [...list, newProj].sort((a, b) => a.seq - b.seq);
    projectsRef.current = nextProjects;
    activeProjectIdRef.current = newProj.id;
    setProjects(nextProjects);
    setActiveProjectId(newProj.id);
    setHasSelectedCanvasNode(true);
    setClickedProjectId(newProj.id);
    setShowCanvasHint(false);
    setNewlyAddedProjectId(newProj.id);
    if (newlyAddedTimerRef.current) clearTimeout(newlyAddedTimerRef.current);
    newlyAddedTimerRef.current = setTimeout(() => {
      setNewlyAddedProjectId((cur) => (cur === newProj.id ? null : cur));
    }, 450);
    focusProjectInView(newProj, canvasViewRef.current.scale || 1, true);
    setErrorMsg("");
    setInfoMsg(`已新建「视频工程 ${seq}」（画布当前 ${list.length + 1}/${MAX_CANVAS_PROJECTS} 个工程，按 Delete 可删除）。`);
  };

  const handleCloseProjectNode = (projectId, e) => {
    requestDeleteProject(projectId, e);
  };

  useEffect(() => {
    ensureStyleInjected();
  }, []);

  // Strictly allow only ONE <video> element to play at a time across the workstation
  useEffect(() => {
    const onAnyVideoPlay = (e) => {
      const target = e.target;
      if (!target || target.tagName !== "VIDEO") return;
      const videos = document.querySelectorAll("video");
      for (const v of videos) {
        if (v !== target && !v.paused) {
          try {
            v.pause();
          } catch {}
        }
      }
    };
    document.addEventListener("play", onAnyVideoPlay, true);
    return () => document.removeEventListener("play", onAnyVideoPlay, true);
  }, []);

  const loadConfig = useCallback(async () => {
    const data = await apiRequest(API.config);
    setConfig(data);
    setProjects((prev) =>
      prev.map((p, idx) =>
        idx === 0 && !p.taskId
          ? {
              ...p,
              providerId: data.activeProviderId || p.providerId || "sandai-cn",
              model: data.model || p.model || "magi-2",
              resolution: data.defaultResolution || p.resolution || "1080p",
              generateAudio: data.defaultGenerateAudio !== false,
              enhancePrompt: false
            }
          : p
      )
    );
  }, []);

  const loadTasks = useCallback(async () => {
    const data = await apiRequest(API.tasks);
    const list = data.tasks || [];
    setTasks(list);
    if (data.concurrency) setConcurrency(data.concurrency);
  }, []);

  useEffect(() => {
    loadConfig().catch((e) => setErrorMsg(e.message));
    loadTasks().catch((e) => setErrorMsg(e.message));
  }, [loadConfig, loadTasks]);

  const handleRenameCanvasProject = (proj, rawName) => {
    setRenamingCanvasProjId(null);
    const clean = String(rawName || "").trim();
    updateProject(proj.id, { name: clean });
  };

  const hasActiveTask = useMemo(
    () => tasks.some((t) => isTaskInProgress(t)),
    [tasks]
  );

  const offlineStats = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const t of tasks) {
      if (!t || t.generationMode !== "offline") continue;
      if (!isTaskInProgress(t)) continue;
      active += 1;
      if (t.status === "batch_paused" || t.batchPauseReason === "insufficient_credits") {
        paused += 1;
      }
    }
    return { active, paused };
  }, [tasks]);

  useEffect(() => {
    if (!hasActiveTask) return;
    const timer = setInterval(() => {
      loadTasks().catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [hasActiveTask, loadTasks]);

  const getProjectMediaStats = (proj) => {
    const totalImageRefs = proj.selectedScenePaths.length + proj.productImages.length;
    const totalVideoDurationSec = proj.referenceVideos.reduce((sum, v) => sum + (Number(v.durationSec) || 0), 0);
    const totalAudioDurationSec = proj.referenceAudios.reduce((sum, a) => sum + (Number(a.durationSec) || 0), 0);
    const totalAllMedia = totalImageRefs + proj.referenceVideos.length + proj.referenceAudios.length;
    return { totalImageRefs, totalVideoDurationSec, totalAudioDurationSec, totalAllMedia };
  };

  const activeStats = getProjectMediaStats(activeProject);

  const toggleSceneForProject = (projectId, scenePath) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const existIdx = proj.selectedScenePaths.indexOf(scenePath);
    if (existIdx !== -1) {
      const nextPrompt = reindexPromptMentions(proj.prompt, "image", existIdx + 1);
      updateProject(projectId, (p) => ({
        ...p,
        selectedScenePaths: p.selectedScenePaths.filter((x) => x !== scenePath),
        prompt: nextPrompt
      }));
      if (nextPrompt !== proj.prompt) {
        setInfoMsg("已移除场景图，并自动同步重排提示词中的 @Image 编号。");
      }
      return;
    }
    if (proj.selectedScenePaths.length + proj.productImages.length >= MAX_REFS) {
      setErrorMsg(`单个工程最多选择 ${MAX_REFS} 张参考图片（场景图 + 产品图合计）。`);
      return;
    }
    setErrorMsg("");
    updateProject(projectId, (p) => ({
      ...p,
      selectedScenePaths: [...p.selectedScenePaths, scenePath]
    }));
  };

  const removeProductImageForProject = (projectId, itemId) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const idx = proj.productImages.findIndex((x) => x.id === itemId);
    if (idx === -1) return;
    const removed = proj.productImages[idx];
    const globalImgIdx = proj.selectedScenePaths.length + idx + 1;
    const nextPrompt = reindexPromptMentions(proj.prompt, "image", globalImgIdx);
    const nextProjects = projectsRef.current.map((p) =>
      p.id === projectId
        ? { ...p, productImages: p.productImages.filter((x) => x.id !== itemId), prompt: nextPrompt }
        : p
    );
    updateProject(projectId, (p) => ({
      ...p,
      productImages: p.productImages.filter((x) => x.id !== itemId),
      prompt: nextPrompt
    }));
    if (removed?.existingPath) {
      cleanupUnreferencedVideoCache([removed.existingPath], nextProjects);
    }
    if (nextPrompt !== proj.prompt) {
      setInfoMsg("已移除参考图，并自动同步重排提示词中的 @Image 编号。");
    }
  };

  const removeVideoForProject = (projectId, vid) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const idx = proj.referenceVideos.findIndex((x) => x.id === vid);
    if (idx === -1) return;
    const removed = proj.referenceVideos[idx];
    const nextPrompt = reindexPromptMentions(proj.prompt, "video", idx + 1);
    const nextProjects = projectsRef.current.map((p) =>
      p.id === projectId
        ? { ...p, referenceVideos: p.referenceVideos.filter((x) => x.id !== vid), prompt: nextPrompt }
        : p
    );
    updateProject(projectId, (p) => ({
      ...p,
      referenceVideos: p.referenceVideos.filter((x) => x.id !== vid),
      prompt: nextPrompt
    }));
    if (removed?.existingPath) {
      cleanupUnreferencedVideoCache([removed.existingPath], nextProjects);
    }
    if (nextPrompt !== proj.prompt) {
      setInfoMsg("已移除参考视频，并自动同步重排提示词中的 @Video 编号。");
    }
  };

  const removeAudioForProject = (projectId, aid) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const idx = proj.referenceAudios.findIndex((x) => x.id === aid);
    if (idx === -1) return;
    const removed = proj.referenceAudios[idx];
    const nextPrompt = reindexPromptMentions(proj.prompt, "audio", idx + 1);
    const nextProjects = projectsRef.current.map((p) =>
      p.id === projectId
        ? { ...p, referenceAudios: p.referenceAudios.filter((x) => x.id !== aid), prompt: nextPrompt }
        : p
    );
    updateProject(projectId, (p) => ({
      ...p,
      referenceAudios: p.referenceAudios.filter((x) => x.id !== aid),
      prompt: nextPrompt
    }));
    if (removed?.existingPath) {
      cleanupUnreferencedVideoCache([removed.existingPath], nextProjects);
    }
    if (nextPrompt !== proj.prompt) {
      setInfoMsg("已移除参考音频，并自动同步重排提示词中的 @Audio 编号。");
    }
  };

  const addProductFilesForProject = async (projectId, fileList) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const rawFiles = Array.from(fileList || []);
    if (rawFiles.length === 0) return;
    const rejected = [];
    const validFiles = [];
    for (const f of rawFiles) {
      if (!ALLOWED_IMAGE_RE.test(f.name || "")) {
        rejected.push(`${f.name}（仅支持 JPEG/PNG/WEBP/BMP/TIFF/GIF/HEIC/HEIF）`);
        continue;
      }
      if (f.size >= MAX_IMAGE_FILE_BYTES) {
        rejected.push(`${f.name}（${formatFileSize(f.size)}，需小于 30,000,000 字节）`);
        continue;
      }
      validFiles.push(f);
    }
    const remaining = MAX_REFS - (proj.selectedScenePaths.length + proj.productImages.length);
    if (remaining <= 0) {
      setErrorMsg(`图片总数已达上限 ${MAX_REFS} 张（场景图 + 产品图合计）。`);
      return;
    }
    const toRead = validFiles.slice(0, remaining);
    if (validFiles.length > remaining) {
      rejected.push(`超出单任务 ${MAX_REFS} 张上限，已忽略其余 ${validFiles.length - remaining} 张`);
    }
    setErrorMsg(rejected.length > 0 ? `部分图片未导入：${rejected.join("；")}` : "");

    const items = [];
    for (let i = 0; i < toRead.length; i++) {
      const file = toRead[i];
      const dataUrl = await readFileAsDataUrl(file);
      const cached = await persistFileToVideoCache(file, dataUrl);
      const defaultAngle = ANGLE_OPTIONS[(proj.productImages.length + i) % ANGLE_OPTIONS.length];
      items.push({
        id: `prod_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: cached?.size || file.size,
        angle: defaultAngle,
        ...(cached?.path ? { existingPath: cached.path, previewUrl: cached.url } : { dataUrl })
      });
    }
    if (items.length > 0) {
      updateProject(projectId, (p) => ({ ...p, productImages: [...p.productImages, ...items] }));
    }
  };

  const addVideoFilesForProject = async (projectId, fileList) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const rawFiles = Array.from(fileList || []);
    if (rawFiles.length === 0) return;
    const remaining = MAX_VIDEO_REFS - proj.referenceVideos.length;
    if (remaining <= 0) {
      setErrorMsg(`参考视频已达上限 ${MAX_VIDEO_REFS} 段。`);
      return;
    }
    let runningTotalDur = proj.referenceVideos.reduce((s, v) => s + (Number(v.durationSec) || 0), 0);
    const rejected = [];
    const items = [];
    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      if (items.length >= remaining) {
        rejected.push(`${file.name}（单任务最多 ${MAX_VIDEO_REFS} 段视频）`);
        continue;
      }
      if (!ALLOWED_VIDEO_RE.test(file.name || "")) {
        rejected.push(`${file.name}（仅支持 MP4 / MOV，H.264/AVC 或 H.265/HEVC）`);
        continue;
      }
      if (file.size > MAX_VIDEO_FILE_BYTES) {
        rejected.push(`${file.name}（${formatFileSize(file.size)}，需 ≤ 200,000,000 字节）`);
        continue;
      }
      const dur = await readMediaDuration(file, "video");
      if (dur !== null) {
        if (dur < MIN_CLIP_DURATION - 0.05 || dur > MAX_CLIP_DURATION + 0.05) {
          rejected.push(`${file.name}（时长 ${dur.toFixed(1)}s，单段需 2–30 秒）`);
          continue;
        }
        if (runningTotalDur + dur > MAX_TOTAL_VIDEO_DURATION + 0.05) {
          rejected.push(`${file.name}（总时长将达 ${(runningTotalDur + dur).toFixed(1)}s，超出 30 秒上限）`);
          continue;
        }
        runningTotalDur += dur;
      }
      const dataUrl = await readFileAsDataUrl(file);
      const cached = await persistFileToVideoCache(file, dataUrl);
      if (cached?.validationError) {
        rejected.push(cached.validationError);
        continue;
      }
      items.push({
        id: `vid_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: cached?.size || file.size,
        durationSec: dur,
        ...(cached?.path ? { existingPath: cached.path, previewUrl: cached.url } : { dataUrl })
      });
    }
    setErrorMsg(rejected.length > 0 ? `部分视频未导入：${rejected.join("；")}` : "");
    if (items.length > 0) {
      updateProject(projectId, (p) => ({ ...p, referenceVideos: [...p.referenceVideos, ...items] }));
    }
  };

  const addAudioFilesForProject = async (projectId, fileList) => {
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj) return;
    const rawFiles = Array.from(fileList || []);
    if (rawFiles.length === 0) return;
    const remaining = MAX_AUDIO_REFS - proj.referenceAudios.length;
    if (remaining <= 0) {
      setErrorMsg(`参考音频已达上限 ${MAX_AUDIO_REFS} 段。`);
      return;
    }
    let runningTotalDur = proj.referenceAudios.reduce((s, a) => s + (Number(a.durationSec) || 0), 0);
    const rejected = [];
    const items = [];
    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      if (items.length >= remaining) {
        rejected.push(`${file.name}（单任务最多 ${MAX_AUDIO_REFS} 段音频）`);
        continue;
      }
      if (!ALLOWED_AUDIO_RE.test(file.name || "")) {
        rejected.push(`${file.name}（仅支持 WAV / MP3）`);
        continue;
      }
      if (file.size > MAX_AUDIO_FILE_BYTES) {
        rejected.push(`${file.name}（${formatFileSize(file.size)}，需 ≤ 15,000,000 字节）`);
        continue;
      }
      const dur = await readMediaDuration(file, "audio");
      if (dur !== null) {
        if (dur < MIN_CLIP_DURATION - 0.05 || dur > MAX_CLIP_DURATION + 0.05) {
          rejected.push(`${file.name}（时长 ${dur.toFixed(1)}s，单段需 2–30 秒）`);
          continue;
        }
        if (runningTotalDur + dur > MAX_TOTAL_AUDIO_DURATION + 0.05) {
          rejected.push(`${file.name}（总时长将达 ${(runningTotalDur + dur).toFixed(1)}s，超出 30 秒上限）`);
          continue;
        }
        runningTotalDur += dur;
      }
      const dataUrl = await readFileAsDataUrl(file);
      const cached = await persistFileToVideoCache(file, dataUrl);
      if (cached?.validationError) {
        rejected.push(cached.validationError);
        continue;
      }
      items.push({
        id: `aud_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: cached?.size || file.size,
        durationSec: dur,
        ...(cached?.path ? { existingPath: cached.path, previewUrl: cached.url } : { dataUrl })
      });
    }
    setErrorMsg(rejected.length > 0 ? `部分音频未导入：${rejected.join("；")}` : "");
    if (items.length > 0) {
      updateProject(projectId, (p) => ({ ...p, referenceAudios: [...p.referenceAudios, ...items] }));
    }
  };

  const handleMixedDropForProject = (projectId, fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setActiveProjectId(projectId);
    const imgs = [];
    const vids = [];
    const auds = [];
    for (const f of files) {
      const n = f.name || "";
      if (ALLOWED_VIDEO_RE.test(n) || (f.type || "").startsWith("video/")) vids.push(f);
      else if (ALLOWED_AUDIO_RE.test(n) || (f.type || "").startsWith("audio/")) auds.push(f);
      else imgs.push(f);
    }
    if (imgs.length) addProductFilesForProject(projectId, imgs);
    if (vids.length) addVideoFilesForProject(projectId, vids);
    if (auds.length) addAudioFilesForProject(projectId, auds);
  };

  const triggerUploadForProject = (projectId, kind) => {
    setActiveProjectId(projectId);
    uploadTargetProjectIdRef.current = projectId;
    if (kind === "media") mediaInputRef.current?.click();
    else if (kind === "image") imageInputRef.current?.click();
    else if (kind === "video") videoInputRef.current?.click();
    else if (kind === "audio") audioInputRef.current?.click();
  };

  const handleDurationChangeForProject = (projectId, val) => {
    if (val === "") {
      updateProject(projectId, { durationInput: "" });
      return;
    }
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    if (num > MAX_DURATION) {
      updateProject(projectId, { durationInput: String(MAX_DURATION) });
    } else if (num < MIN_DURATION) {
      updateProject(projectId, { durationInput: String(MIN_DURATION) });
    } else {
      updateProject(projectId, { durationInput: String(Math.round(num)) });
    }
  };

  const videoModelOptions = useMemo(() => {
    const list = [];
    const providers = Array.isArray(config?.videoProviders) ? config.videoProviders : [];
    for (const p of providers) {
      const models = Array.isArray(p.models) && p.models.length > 0 ? p.models : [p.activeModel || "magi-2"];
      for (const m of models) {
        list.push({
          key: `${p.id}::${m}`,
          providerId: p.id,
          providerName: p.name || "视频 API",
          model: m,
          hasApiKey: Boolean(p.hasApiKey),
          label: providers.length > 1 ? `${p.name || "API"} · ${m}` : m
        });
      }
    }
    if (list.length === 0) {
      list.push({
        key: `sandai-cn::${config?.model || "magi-2"}`,
        providerId: "sandai-cn",
        providerName: "Sand AI 国内站",
        model: config?.model || "magi-2",
        hasApiKey: Boolean(config?.hasApiKey),
        label: config?.model || "magi-2"
      });
    }
    return list;
  }, [config]);

  const getAspectFrameStyle = (ratio) => {
    switch (ratio) {
      case "9:16":
        return { width: "225px", height: "400px" };
      case "1:1":
        return { width: "310px", height: "310px" };
      case "4:3":
        return { width: "384px", height: "288px" };
      case "3:4":
        return { width: "270px", height: "360px" };
      case "16:9":
      default:
        return { width: "440px", height: "248px" };
    }
  };

  const handleDropOnProject = (projectId, e) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingDockProjectId(null);
    const rawScene = e.dataTransfer?.getData("application/x-sv-scene");
    if (rawScene) {
      try {
        const parsed = JSON.parse(rawScene);
        if (parsed?.kind === "scenes" && Array.isArray(parsed.paths) && parsed.paths.length > 0) {
          setActiveProjectId(projectId);
          const proj = projectsRef.current.find((p) => p.id === projectId);
          if (proj) {
            const remaining = MAX_REFS - (proj.selectedScenePaths.length + proj.productImages.length);
            const toAdd = parsed.paths.filter((sp) => sp && !proj.selectedScenePaths.includes(sp)).slice(0, Math.max(0, remaining));
            if (toAdd.length > 0) {
              updateProject(projectId, (p) => ({
                ...p,
                selectedScenePaths: [...p.selectedScenePaths, ...toAdd]
              }));
              setInfoMsg(`已将 ${toAdd.length} 张公用库图片拖入「视频工程 ${proj.seq}」。`);
            } else {
              setInfoMsg(`选中的公用库图片已在「视频工程 ${proj.seq}」中或已达上限。`);
            }
          }
          return;
        }
        if (parsed?.kind === "scene" && typeof parsed.path === "string" && parsed.path.trim()) {
          setActiveProjectId(projectId);
          const proj = projectsRef.current.find((p) => p.id === projectId);
          if (proj && !proj.selectedScenePaths.includes(parsed.path)) {
            toggleSceneForProject(projectId, parsed.path);
            setInfoMsg(`已将场景图「${parsed.name || "场景"}」拖入「视频工程 ${proj.seq}」。`);
          } else if (proj) {
            setInfoMsg(`该场景图已在「视频工程 ${proj.seq}」中。`);
          }
          return;
        }
      } catch {
        // ignore
      }
    }
    const rawAsset = e.dataTransfer?.getData("application/x-sv-asset");
    if (rawAsset) {
      try {
        const parsed = JSON.parse(rawAsset);
        if (parsed?.kind === "assets" && Array.isArray(parsed.items) && parsed.items.length > 0) {
          setActiveProjectId(projectId);
          handleReferenceAssetsToProject(parsed.items, projectId);
          return;
        }
      } catch {
        // Fall through to file drop if payload is invalid
      }
    }
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      setActiveProjectId(projectId);
      handleMixedDropForProject(projectId, e.dataTransfer.files);
    }
  };

  const handleExportTaskToFolder = async (task) => {
    if (!task?.id) return;
    setErrorMsg("");
    try {
      const targetDir = (config?.outputDir || config?.defaultOutputDir || "").trim();
      const res = await apiRequest(API.exportTask, {
        method: "POST",
        body: { id: task.id, ...(targetDir ? { targetDir } : {}) }
      });
      if (res?.exportedPath) {
        setInfoMsg(`视频已导出至：${res.exportedPath}`);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    }
  };

  handleAddProjectNodeRef.current = handleAddProjectNode;

  const getSparseGenerateReason = (proj) => {
    const cleanPrompt = String(proj?.prompt || "").trim();
    const hasText = cleanPrompt.length > 0;
    const totalImages = (proj?.selectedScenePaths?.length || 0) + (proj?.productImages?.length || 0);
    const totalVideos = proj?.referenceVideos?.length || 0;
    const totalAudios = proj?.referenceAudios?.length || 0;
    const totalAllMedia = totalImages + totalVideos + totalAudios;

    if (!hasText && totalAllMedia === 0) {
      return "当前工程没有任何提示词和参考素材，确定要直接开始生成吗？";
    }
    if (hasText && totalAllMedia === 0 && cleanPrompt.length === 1) {
      return `当前工程只有单个文字「${cleanPrompt}」且无任何参考素材，确定要开始生成吗？`;
    }
    if (!hasText && totalImages === 1 && totalVideos === 0 && totalAudios === 0) {
      return "当前工程只有单张图片且未填写提示词，确定要开始生成吗？";
    }
    return null;
  };

  const hasActiveTaskForProject = (projectId, projObj) => {
    const bound = projObj?.taskId ? tasksRef.current.find((t) => t.id === projObj.taskId) : null;
    const groupKey = projObj?.viewMode === "task" && bound ? (bound.projectId || bound.id) : projectId;
    return tasksRef.current.some(
      (t) =>
        (t.projectId === projectId ||
          (groupKey && (t.projectId || t.id) === groupKey) ||
          (projObj?.taskId && t.id === projObj.taskId)) &&
        isTaskInProgress(t)
    );
  };

  const handleGenerateForProject = async (projectId, opts = {}) => {
    if (submittingProjectIdsRef.current.has(projectId)) return;
    const proj = projectsRef.current.find((p) => p.id === projectId);
    if (!proj || proj.submitting || hasActiveTaskForProject(projectId, proj)) return;
    if (isProjectInputInsufficient(proj)) return;
    setActiveProjectId(projectId);
    setErrorMsg("");
    setInfoMsg("");
    const targetProviderId = proj.providerId || config?.activeProviderId || "sandai-cn";
    const targetModel = proj.model || config?.model || "magi-2";
    const targetProv = (config?.videoProviders || []).find((p) => p.id === targetProviderId);
    const hasKey = targetProv ? Boolean(targetProv.hasApiKey) : Boolean(config?.hasApiKey);
    if (!hasKey) {
      openSettings();
      setErrorMsg(`请先在设置中为「${targetProv?.name || "视频 API"}」配置 API 密钥`);
      return;
    }
    const cleanPrompt = String(proj.prompt || "").trim();
    if (cleanPrompt.length > MAX_PROMPT_CHARS) {
      setErrorMsg(`视频提示词最多支持 ${MAX_PROMPT_CHARS} 字符（当前 ${cleanPrompt.length} 字符，超出 ${cleanPrompt.length - MAX_PROMPT_CHARS} 字符），请精简后再生成。`);
      return;
    }
    const parsedDuration = Number(proj.durationInput);
    if (!Number.isFinite(parsedDuration) || parsedDuration < MIN_DURATION || parsedDuration > MAX_DURATION) {
      setErrorMsg(`视频时长必须在 ${MIN_DURATION} 到 ${MAX_DURATION} 秒之间。`);
      return;
    }
    if (opts?.skipSparseCheck !== true) {
      const sparseReason = getSparseGenerateReason(proj);
      if (sparseReason) {
        setSparseGenerateConfirm({
          projectId: proj.id,
          seq: proj.seq,
          reason: sparseReason
        });
        return;
      }
    }
    submittingProjectIdsRef.current.add(projectId);
    updateProject(projectId, { submitting: true });
    try {
      const angleSummary = proj.productImages
        .map((p, i) => `产品图${i + 1}(${p.angle || "视角"})`)
        .join("、");
      const trimmedPrompt = proj.prompt.trim();
      const finalPrompt =
        angleSummary && trimmedPrompt && !trimmedPrompt.includes("产品图")
          ? `${trimmedPrompt}\n[参考视角说明：${angleSummary}]`
          : trimmedPrompt;

      const res = await apiRequest(API.generate, {
        method: "POST",
        body: {
          workspaceId: activeWorkspaceIdRef.current || "",
          projectId: proj.id,
          prompt: finalPrompt,
          allowEmptyPrompt: !finalPrompt,
          providerId: targetProviderId,
          model: targetModel,
          duration: Math.round(parsedDuration),
          aspectRatio: proj.aspectRatio,
          resolution: proj.resolution,
          generateAudio: proj.generateAudio,
          enhancePrompt: false,
          generationMode: proj.generationMode === "offline" ? "offline" : "realtime",
          completionWindowHours:
            proj.generationMode === "offline"
              ? Math.max(1, Math.min(168, Math.round(Number(proj.completionWindowHours) || DEFAULT_OFFLINE_WINDOW_HOURS)))
              : undefined,
          scenePaths: proj.selectedScenePaths,
          productImages: proj.productImages.map((p) => ({
            name: p.name,
            angle: p.angle,
            dataUrl: p.dataUrl,
            existingPath: p.existingPath
          })),
          referenceVideos: proj.referenceVideos.map((v) => ({
            name: v.name,
            durationSec: v.durationSec,
            dataUrl: v.dataUrl,
            existingPath: v.existingPath
          })),
          referenceAudios: proj.referenceAudios.map((a) => ({
            name: a.name,
            durationSec: a.durationSec,
            dataUrl: a.dataUrl,
            existingPath: a.existingPath
          }))
        }
      });
      if (res?.concurrency) {
        setConcurrency(res.concurrency);
      }
      if (res?.task) {
        tasksRef.current = [res.task, ...tasksRef.current];
        setTasks((prev) => [res.task, ...prev]);
        setOpenStackMap((prev) => (prev[projectId] ? { ...prev, [projectId]: false } : prev));
        updateProject(projectId, {
          taskId: res.task.id,
          viewMode: "task",
          modeLocked: true,
          submitting: false
        });
        if (res.task.generationMode === "offline") {
          setInfoMsg(`已提交离线生成（最大等待 ${res.task.completionWindowHours || DEFAULT_OFFLINE_WINDOW_HOURS}h），完成后将自动下载并回填至工程卡片。`);
        }
      } else {
        updateProject(projectId, { submitting: false });
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
      updateProject(projectId, { submitting: false });
    } finally {
      submittingProjectIdsRef.current.delete(projectId);
    }
  };

  const handleCancelQueuedTask = async (taskId, e = null) => {
    if (e) e.stopPropagation();
    if (!taskId) return;
    setErrorMsg("");
    try {
      const res = await apiRequest(API.cancelTask, {
        method: "POST",
        body: { id: taskId }
      });
      if (res?.concurrency) setConcurrency(res.concurrency);
      if (res?.task) {
        setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      }
      setInfoMsg("已取消排队等待中的视频工程。");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRetryTask = async (task, targetProjectId = null, e = null) => {
    if (e) e.stopPropagation();
    if (!task || !task.id) return;
    const pid = targetProjectId || task.projectId || activeProjectIdRef.current;
    const proj = pid ? projectsRef.current.find((p) => p.id === pid) : null;
    if (pid && (submittingProjectIdsRef.current.has(pid) || proj?.submitting || hasActiveTaskForProject(pid, proj))) {
      return;
    }
    setErrorMsg("");
    if (pid) {
      submittingProjectIdsRef.current.add(pid);
      if (proj) updateProject(pid, { submitting: true });
    }
    try {
      const res = await apiRequest(API.retryTask, {
        method: "POST",
        body: { id: task.id }
      });
      if (res?.concurrency) setConcurrency(res.concurrency);
      if (res?.task) {
        tasksRef.current = [res.task, ...tasksRef.current];
        setTasks((prev) => [res.task, ...prev]);
        if (pid) {
          setOpenStackMap((prev) => (prev[pid] ? { ...prev, [pid]: false } : prev));
          updateProject(pid, { taskId: res.task.id, viewMode: "task", modeLocked: true, submitting: false });
        }
        setInfoMsg(
          res.task.generationMode === "offline"
            ? `已重新提交离线生成（最大等待 ${res.task.completionWindowHours || DEFAULT_OFFLINE_WINDOW_HOURS}h）。`
            : res.task.status === "waiting"
              ? "已重新加入等待队列，空闲后自动开始生成。"
              : "已重新提交视频生成。"
        );
      } else if (pid && proj) {
        updateProject(pid, { submitting: false });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      if (pid && proj) updateProject(pid, { submitting: false });
    } finally {
      if (pid) submittingProjectIdsRef.current.delete(pid);
    }
  };

  const handleDeleteSingleTaskFromStack = async (projId, task, e = null) => {
    if (e) e.stopPropagation();
    if (!task || !task.id) return;
    setConfirmDeleteStackTaskId("");
    try {
      await apiRequest(API.deleteTask, {
        method: "POST",
        body: { id: task.id, deleteGroup: false, deleteFiles: false }
      });
      const groupKey = task.projectId || task.id;
      const remainingGroupTasks = tasks
        .filter((t) => t.id !== task.id && (t.projectId || t.id) === groupKey && t.status !== "failed" && t.status !== "canceled")
        .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setProjects((prev) =>
        prev.map((p) => {
          if (p.taskId !== task.id) return p;
          if (remainingGroupTasks.length > 0) {
            return { ...p, taskId: remainingGroupTasks[0].id, viewMode: "task" };
          }
          return { ...p, taskId: null, viewMode: "draft" };
        })
      );
      if (remainingGroupTasks.length < 2) {
        setOpenStackMap((prev) => ({ ...prev, [projId]: false }));
      }
      setInfoMsg("已从历史视频堆栈中删除该条视频。");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleReferenceAssetsToProject = (assetItems, targetProjectId) => {
    const list = Array.isArray(assetItems) ? assetItems.filter((a) => a && a.exists && a.sourcePath) : [];
    if (list.length === 0) {
      setErrorMsg("没有可引用的有效素材文件。");
      return;
    }
    const tid = targetProjectId || activeProject.id;
    const proj = projectsRef.current.find((p) => p.id === tid) || activeProject;
    if (!proj) return;

    const imgAssets = list.filter((a) => (a.mediaType || "image") === "image");
    const vidAssets = list.filter((a) => a.mediaType === "video");
    const audAssets = list.filter((a) => a.mediaType === "audio");

    const addedImgs = [];
    const addedVids = [];
    const addedAuds = [];

    if (imgAssets.length > 0) {
      const remainingImg = MAX_REFS - (proj.selectedScenePaths.length + proj.productImages.length);
      if (remainingImg <= 0) {
        setErrorMsg(`视频工程 ${proj.seq} 图片总数已达上限 ${MAX_REFS} 张。`);
      } else {
        imgAssets.slice(0, remainingImg).forEach((a, idx) => {
          addedImgs.push({
            id: `assetref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            name: a.name || "参考图.png",
            size: a.size || 0,
            angle: "",
            existingPath: a.sourcePath,
            previewUrl: a.url
          });
        });
      }
    }
    if (vidAssets.length > 0) {
      const remainingVid = 5 - proj.referenceVideos.length;
      if (remainingVid <= 0) {
        setErrorMsg(`视频工程 ${proj.seq} 参考视频已达上限 5 段。`);
      } else {
        vidAssets.slice(0, remainingVid).forEach((a, idx) => {
          addedVids.push({
            id: `assetvid_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            name: a.name || "参考视频.mp4",
            size: a.size || 0,
            existingPath: a.sourcePath,
            previewUrl: a.url
          });
        });
      }
    }
    if (audAssets.length > 0) {
      const remainingAud = 5 - proj.referenceAudios.length;
      if (remainingAud <= 0) {
        setErrorMsg(`视频工程 ${proj.seq} 参考音频已达上限 5 段。`);
      } else {
        audAssets.slice(0, remainingAud).forEach((a, idx) => {
          addedAuds.push({
            id: `assetaud_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            name: a.name || "参考音频.mp3",
            size: a.size || 0,
            existingPath: a.sourcePath,
            previewUrl: a.url
          });
        });
      }
    }

    const totalAdded = addedImgs.length + addedVids.length + addedAuds.length;
    if (totalAdded === 0) return;

    setActiveProjectId(proj.id);
    updateProject(proj.id, (p) => ({
      ...p,
      productImages: [...p.productImages, ...addedImgs],
      referenceVideos: [...p.referenceVideos, ...addedVids],
      referenceAudios: [...p.referenceAudios, ...addedAuds]
    }));
    setErrorMsg("");
    setInfoMsg(`已将 ${totalAdded} 个素材拖入「视频工程 ${proj.seq}」。`);
  };

  const handleImportChatImagesToProject = (imgs, targetProjectId) => {
    const list = Array.isArray(imgs) ? imgs : [];
    if (list.length === 0) return;
    const tid = targetProjectId || activeProject.id;
    const proj = projectsRef.current.find((p) => p.id === tid) || activeProject;
    if (!proj) return;
    const remaining = MAX_REFS - (proj.selectedScenePaths.length + proj.productImages.length);
    if (remaining <= 0) {
      setErrorMsg(`视频工程 ${proj.seq} 的图片总数已达上限 ${MAX_REFS} 张（场景图 + 产品图合计）。`);
      return;
    }
    const toAdd = list
      .filter((im) => im && (im.dataUrl || im.existingPath))
      .slice(0, remaining)
      .map((im, idx) => ({
        id: `chatref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        name: im.name || `对话参考图_${idx + 1}.png`,
        size: 0,
        angle: ANGLE_OPTIONS[(proj.productImages.length + idx) % ANGLE_OPTIONS.length],
        dataUrl: im.dataUrl,
        existingPath: im.existingPath,
        previewUrl: im.previewUrl || im.dataUrl
      }));
    if (toAdd.length === 0) {
      setErrorMsg("该历史图片无可用原图数据，请重新上传。");
      return;
    }
    setActiveProjectId(proj.id);
    updateProject(proj.id, (p) => ({ ...p, productImages: [...p.productImages, ...toAdd] }));
    setErrorMsg("");
    setInfoMsg(`已将 ${toAdd.length} 张 AI 对话图片引用至「视频工程 ${proj.seq}」作为产品参考图。`);
  };

  const openLeftDrawer = useCallback((name) => {
    if (drawerCloseTimerRef.current) {
      clearTimeout(drawerCloseTimerRef.current);
      drawerCloseTimerRef.current = null;
    }
    drawerOpenStateRef.current.assets = name === "assets";
    setDrawerClosing(false);
    setLeftDrawer(name);
    setRenderedDrawer(name);
  }, []);

  const closeLeftDrawer = useCallback(() => {
    drawerOpenStateRef.current.assets = false;
    setLeftDrawer(null);
    setRenderedDrawer((cur) => {
      if (!cur) return null;
      setDrawerClosing(true);
      if (drawerCloseTimerRef.current) clearTimeout(drawerCloseTimerRef.current);
      drawerCloseTimerRef.current = setTimeout(() => {
        setRenderedDrawer(null);
        setDrawerClosing(false);
        drawerCloseTimerRef.current = null;
      }, 200);
      return cur;
    });
  }, []);

  const toggleLeftDrawer = useCallback((name) => {
    if (leftDrawer === name) {
      closeLeftDrawer();
    } else {
      openLeftDrawer(name);
    }
  }, [leftDrawer, openLeftDrawer, closeLeftDrawer]);

  const openPromptChat = useCallback(() => {
    if (promptChatCloseTimerRef.current) {
      clearTimeout(promptChatCloseTimerRef.current);
      promptChatCloseTimerRef.current = null;
    }
    drawerOpenStateRef.current.agent = true;
    setPromptChatClosing(false);
    setRenderedPromptChat(true);
  }, []);

  const closePromptChat = useCallback(() => {
    drawerOpenStateRef.current.agent = false;
    setRenderedPromptChat((cur) => {
      if (!cur) return false;
      setPromptChatClosing(true);
      if (promptChatCloseTimerRef.current) clearTimeout(promptChatCloseTimerRef.current);
      promptChatCloseTimerRef.current = setTimeout(() => {
        setRenderedPromptChat(false);
        setPromptChatClosing(false);
        promptChatCloseTimerRef.current = null;
      }, 280);
      return cur;
    });
  }, []);

  // Auto-pan canvas viewport to make room for Assets Drawer (shift right) / Agent Drawer (shift left, higher priority)
  // and smoothly restore exact pre-shift position when closed; closing Agent while Assets remains open shifts right for Assets.
  const isAssetsDrawerOpen = leftDrawer === "assets";
  const isAgentDrawerOpen = isAgentEnabled && renderedPromptChat && !promptChatClosing;
  drawerOpenStateRef.current = { assets: isAssetsDrawerOpen, agent: isAgentDrawerOpen };
  useEffect(() => {
    const prev = prevDrawerAvoidStateRef.current;
    if (prev.assets === isAssetsDrawerOpen && prev.agent === isAgentDrawerOpen) return;
    prevDrawerAvoidStateRef.current = { assets: isAssetsDrawerOpen, agent: isAgentDrawerOpen };

    const curView = canvasViewRef.current || { x: 0, y: 0, scale: 1 };
    const effectiveCur = cameraTargetRef.current || curView;
    const saved = drawerAvoidShiftRef.current;

    // Both closed -> smoothly return to the exact saved pre-shift baseX
    if (!isAssetsDrawerOpen && !isAgentDrawerOpen) {
      resetDrawerAvoidShift();
      if (saved.active && Math.abs(saved.shiftX) >= 2) {
        animateCanvasTo(saved.baseX, effectiveCur.y, effectiveCur.scale, 280);
      }
      return;
    }

    const list = projectsRef.current || [];
    const targetId = clickedProjectId || activeProjectIdRef.current;
    const targetProj = list.find((p) => p.id === targetId) || null;
    const hasSelectedOrExpanded = Boolean(clickedProjectId || hasSelectedCanvasNodeRef.current || saved.active);
    if (!targetProj || !hasSelectedOrExpanded) {
      return;
    }

    const baseX = saved.active ? saved.baseX : effectiveCur.x;
    const baseY = effectiveCur.y;
    const sc = effectiveCur.scale || 1;
    const vp = canvasViewportRef.current;
    const fullW = vp?.parentElement?.clientWidth || vp?.clientWidth || window.innerWidth || 1200;
    let desiredShiftX = 0;

    if (isAgentDrawerOpen) {
      // Agent has higher priority than Assets when both are open
      const availW = Math.max(360, fullW - 370);
      const screenLeft = availW / 2 + baseX + ((Number(targetProj.x) || 0) - 340) * sc;
      const screenRight = availW / 2 + baseX + ((Number(targetProj.x) || 0) + 260) * sc;
      const safeLeft = 92;
      const safeRight = availW - 24;
      if (screenRight > safeRight) {
        const neededLeft = safeRight - screenRight;
        const maxLeftWithoutHittingRail = safeLeft - screenLeft;
        desiredShiftX = maxLeftWithoutHittingRail < 0 ? Math.max(neededLeft, maxLeftWithoutHittingRail) : neededLeft;
      } else {
        const gentleLeft = Math.min(84, Math.max(0, screenLeft - safeLeft));
        desiredShiftX = -gentleLeft;
      }
    } else if (isAssetsDrawerOpen) {
      // Only Assets drawer is open (or Agent just closed while Assets stays open)
      const availW = fullW;
      const screenLeft = availW / 2 + baseX + ((Number(targetProj.x) || 0) - 340) * sc;
      const screenRight = availW / 2 + baseX + ((Number(targetProj.x) || 0) + 260) * sc;
      const safeLeft = 428; // left rail + assets drawer (88 + 320) + 20px breathing room
      const safeRight = availW - 20;
      if (screenLeft < safeLeft) {
        const neededRight = safeLeft - screenLeft;
        const roomOnRight = Math.max(0, safeRight - screenRight);
        desiredShiftX = roomOnRight >= neededRight ? neededRight : Math.min(neededRight, Math.max(roomOnRight, neededRight * 0.72));
      } else {
        desiredShiftX = 0;
      }
    }

    desiredShiftX = Math.round(desiredShiftX);
    drawerAvoidShiftRef.current = {
      active: true,
      baseX,
      baseY,
      baseScale: sc,
      shiftX: desiredShiftX
    };
    const targetX = Math.round(baseX + desiredShiftX);
    if (Math.abs(targetX - curView.x) >= 2 || Math.abs(baseY - curView.y) >= 2 || Math.abs(sc - curView.scale) >= 0.001) {
      animateCanvasTo(targetX, baseY, sc, 280);
    }
  }, [isAssetsDrawerOpen, isAgentDrawerOpen, clickedProjectId, animateCanvasTo, resetDrawerAvoidShift]);

  const openSettings = useCallback(() => {
    if (settingsCloseTimerRef.current) {
      clearTimeout(settingsCloseTimerRef.current);
      settingsCloseTimerRef.current = null;
    }
    setSettingsClosing(false);
    setRenderedSettings(true);
  }, []);

  const closeSettings = useCallback(() => {
    setRenderedSettings((cur) => {
      if (!cur) return false;
      setSettingsClosing(true);
      if (settingsCloseTimerRef.current) clearTimeout(settingsCloseTimerRef.current);
      settingsCloseTimerRef.current = setTimeout(() => {
        setRenderedSettings(false);
        setSettingsClosing(false);
        settingsCloseTimerRef.current = null;
      }, 180);
      return cur;
    });
  }, []);

  const activeNodeLabel = String(activeProject.name || "").trim() || `视频工程 ${activeProject.seq}`;

  const nodeHandlersRef = useRef(null);
  nodeHandlersRef.current = {
    getProjectMediaStats,
    getAspectFrameStyle,
    onSetDraggingDockProjectId: setDraggingDockProjectId,
    onDropOnProject: handleDropOnProject,
    onStartNodeDrag: startNodeDrag,
    onOpenNodeContextMenu: (targetProj, e) => {
      e.preventDefault();
      e.stopPropagation();
      setActiveProjectId(targetProj.id);
      bringProjectToFront(targetProj.id);
      setHasSelectedCanvasNode(true);
      const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 150));
      const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 96));
      setNodeCtxMenu({ x, y, project: targetProj });
    },
    onStartRenameCanvasProject: (targetProj) => {
      setRenamingCanvasProjId(targetProj.id);
      setRenamingCanvasName(targetProj.name || `视频工程 ${targetProj.seq}`);
    },
    onChangeRenamingCanvasName: setRenamingCanvasName,
    onCommitRenameCanvasProject: handleRenameCanvasProject,
    onCancelRenameCanvasProject: () => setRenamingCanvasProjId(null),
    onExportTaskToFolder: handleExportTaskToFolder,
    onUpdateProject: updateProject,
    onSelectProject: (pid) => {
      setActiveProjectId(pid);
      bringProjectToFront(pid);
      setHasSelectedCanvasNode(true);
    },
    onOpenAssetsDrawer: () => openLeftDrawer("assets"),
    onToggleStackOpen: (pid) => setOpenStackMap((prev) => ({ ...prev, [pid]: !prev[pid] })),
    onCloseStackPanel: (pid) => setOpenStackMap((prev) => ({ ...prev, [pid]: false })),
    onSetConfirmDeleteStackTaskId: setConfirmDeleteStackTaskId,
    onDeleteSingleTaskFromStack: handleDeleteSingleTaskFromStack,
    onCancelQueuedTask: handleCancelQueuedTask,
    onRetryTask: handleRetryTask,
    onAddProjectNode: (anchor) => handleAddProjectNode(anchor),
    onHideCanvasHint: () => setShowCanvasHint(false),
    onTriggerUploadForProject: triggerUploadForProject,
    onOpenProjectPromptEditor: (targetProj) =>
      setPromptEditorState({
        mode: "project",
        title: "编辑",
        text: targetProj.prompt,
        targetProjectId: targetProj.id
      }),
    onInsertTextAtProjectPrompt: insertTextAtProjectPrompt,
    onToggleSceneForProject: toggleSceneForProject,
    onRemoveProductImageForProject: removeProductImageForProject,
    onRemoveVideoForProject: removeVideoForProject,
    onRemoveAudioForProject: removeAudioForProject,
    onOpenSettings: openSettings,
    onDurationChangeForProject: handleDurationChangeForProject,
    onGenerateForProject: handleGenerateForProject,
    onCancelPendingDelete: () => setPendingDeleteProject(null),
    onConfirmPendingDelete: (id) => {
      setPendingDeleteProject(null);
      performDeleteProject(id);
    },
    onSetInfoMsg: setInfoMsg
  };

  return h(
    "div",
    { "data-dsh-sandai-video": "", "data-dsh-plugin": "dsh-sandai-video" },

    // Hidden file inputs targeting whichever project node clicked upload
    h("input", {
      ref: mediaInputRef,
      type: "file",
      accept: ".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.heic,.heif,video/mp4,video/quicktime,.mp4,.mov,audio/wav,audio/mpeg,audio/mp3,.wav,.mp3",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        handleMixedDropForProject(uploadTargetProjectIdRef.current || activeProject.id, e.target.files);
        e.target.value = "";
      }
    }),
    h("input", {
      ref: imageInputRef,
      type: "file",
      accept: ".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.heic,.heif",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        addProductFilesForProject(uploadTargetProjectIdRef.current || activeProject.id, e.target.files);
        e.target.value = "";
      }
    }),
    h("input", {
      ref: videoInputRef,
      type: "file",
      accept: "video/mp4,video/quicktime,.mp4,.mov",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        addVideoFilesForProject(uploadTargetProjectIdRef.current || activeProject.id, e.target.files);
        e.target.value = "";
      }
    }),
    h("input", {
      ref: audioInputRef,
      type: "file",
      accept: "audio/wav,audio/mpeg,audio/mp3,.wav,.mp3",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        addAudioFilesForProject(uploadTargetProjectIdRef.current || activeProject.id, e.target.files);
        e.target.value = "";
      }
    }),

    !activeWorkspaceId
      ? h(HomeLobbyView, {
          workspaces,
          workspacesLoading,
          errorMsg,
          onClearError: () => setErrorMsg(""),
          infoMsg,
          transitionClass:
            viewTransition === "home-leap-out"
              ? "sv-trans-home-leap-out"
              : viewTransition === "home-shrink-in"
                ? "sv-trans-home-shrink-in"
                : "",
          onCreateWorkspace: handleCreateWorkspace,
          onOpenWorkspace: handleOpenWorkspace,
          onRenameWorkspace: handleRenameWorkspace,
          onDeleteWorkspace: handleDeleteWorkspace,
          onOpenSettings: openSettings
        })
      : h(
          "div",
          {
            className: `sv-studio-shell ${renderedDrawer && !drawerClosing ? "drawer-open" : ""} ${
              viewTransition === "studio-leap-in"
                ? "sv-trans-studio-leap-in"
                : viewTransition === "studio-shrink-out"
                  ? "sv-trans-studio-shrink-out"
                  : ""
            }`.trim(),
            onMouseDownCapture: (e) => {
              if (e.button !== 0) return;
              const isAssetsOpen = Boolean(leftDrawer && !drawerClosing);
              const isAgentOpen = Boolean(isAgentEnabled && renderedPromptChat && !promptChatClosing);
              if (!isAssetsOpen && !isAgentOpen) return;
              const target = e.target;
              if (
                target &&
                target.closest &&
                target.closest(
                  ".sv-left-drawer, .sv-agent-panel, .sv-rail, .sv-agent-fab, .sv-modal-backdrop, .sv-modal, .sv-asset-context-menu, .sv-canvas-ctx-menu, .sv-mention-menu, .sv-hover-preview-pop"
                )
              ) {
                return;
              }
              const isInsideCanvas = Boolean(target && target.closest && target.closest(".sv-canvas-main"));
              const isInteractiveCanvasEl = Boolean(
                target &&
                target.closest &&
                target.closest(
                  ".sv-node-header, .sv-node-card, .sv-node-plus, .sv-dock-wrap, .sv-node-delete-confirm, .sv-canvas-status-pills, .sv-error, .sv-canvas-zoom-bar"
                )
              );
              const isBlankCanvas = isInsideCanvas && !isInteractiveCanvasEl;
              if (!isBlankCanvas) return;
              // Intercept blank-canvas click cleanly in capture phase so <main onMouseDown>
              // cannot collapse the prompt composer or cancel the drawer return animation.
              e.stopPropagation();
              setContextMenu(null);
              setNodeCtxMenu(null);
              if (isAssetsOpen) {
                closeLeftDrawer();
              } else if (isAgentOpen) {
                closePromptChat();
              }
            }
          },

          // 1. Far-left Narrow Icon Rail
          h(CanvasSidebarRail, {
            leftDrawer,
            projectsCount: projects.length,
            hasApiKey: Boolean(config?.hasApiKey),
            onBackToHome: handleBackToHome,
            onToggleAssetsDrawer: () => toggleLeftDrawer("assets"),
            onAddProjectNode: () => handleAddProjectNode(activeProject),
            onFocusActiveProject: focusActiveProject,
            onOpenSettings: openSettings
          }),

          // 2. Left Slide-out Drawer (Workspace Asset Library)
          renderedDrawer === "assets"
            ? h(AssetLibraryDrawer, {
                key: `drawer-assets-${activeWorkspaceId}`,
                workspaceId: activeWorkspaceId,
                workspaceName: currentWorkspace?.name || "未命名",
                closing: drawerClosing,
                onInteract: () => setHasSelectedCanvasNode(false),
                projects,
                activeProject,
                onSelectProject: (pid) => setActiveProjectId(pid),
                onReferenceAssetsToProject: handleReferenceAssetsToProject,
                onUploadVideo: () => triggerUploadForProject(activeProject.id, "video"),
                onUploadAudio: () => triggerUploadForProject(activeProject.id, "audio"),
                onRemoveProjectVideo: (vid) => removeVideoForProject(activeProject.id, vid),
                onRemoveProjectAudio: (aid) => removeAudioForProject(activeProject.id, aid),
                onClose: closeLeftDrawer,
                onNotify: (msg) => {
                  setErrorMsg("");
                  setInfoMsg(msg);
                },
                onError: (err) => setErrorMsg(err)
              })
            : null,

          // 3. Center Infinite Dotted Canvas Workspace
          h(
            "main",
            {
              ref: canvasViewportRef,
              className: `sv-canvas-main ${dragMode === "pan" ? "panning" : ""}`,
              style: (() => {
                const dotStep = Math.max(10, 22 * canvasView.scale);
                const crossStep = dotStep * 8;
                return {
                  backgroundSize: `${dotStep}px ${dotStep}px, ${crossStep}px ${crossStep}px`,
                  backgroundPosition: `${canvasView.x}px ${canvasView.y}px, ${canvasView.x}px ${canvasView.y}px`
                };
              })(),
              onMouseDown: (e) => {
                setContextMenu(null);
                const isBlankCanvasClick =
                  e.target === e.currentTarget ||
                  !(
                    e.target &&
                    e.target.closest &&
                    e.target.closest(
                      ".sv-node-header, .sv-node-card, .sv-node-plus, .sv-dock-wrap, .sv-node-delete-confirm, .sv-canvas-status-pills, .sv-error, .sv-canvas-zoom-bar"
                    )
                  );
                if (isBlankCanvasClick) {
                  if (e.button === 0 && (isAssetsDrawerOpen || isAgentDrawerOpen || drawerOpenStateRef.current.assets || drawerOpenStateRef.current.agent)) {
                    return;
                  }
                  if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
                    try { document.activeElement.blur(); } catch {}
                  }
                  setShowCanvasHint(true);
                  setClickedProjectId("");
                  setHasSelectedCanvasNode(false);
                }
                if (e.button === 1 || (e.button === 0 && isBlankCanvasClick)) {
                  startCanvasPan(e);
                }
              },
              onContextMenu: (e) => {
                if (e.target && e.target.closest && e.target.closest(".sv-canvas-stage, .sv-canvas-hud-top, .sv-canvas-zoom-bar")) {
                  return;
                }
                e.preventDefault();
                setShowCanvasHint(true);
                setClickedProjectId("");
                const rect = canvasViewportRef.current?.getBoundingClientRect();
                if (!rect) return;
                const rx = e.clientX - rect.left - rect.width / 2;
                const ry = e.clientY - rect.top - rect.height / 2;
                const cur = canvasViewRef.current;
                const worldX = (rx - cur.x) / (cur.scale || 1);
                const worldY = (ry - cur.y) / (cur.scale || 1);
                setContextMenu({
                  clientX: e.clientX,
                  clientY: e.clientY,
                  worldX,
                  worldY
                });
              }
            },

            dragMode === "pan" && !pendingDeleteProject
              ? h("div", {
                  className: "sv-pan-shield panning",
                  onMouseDown: (e) => {
                    if (e.button === 0 || e.button === 1) startCanvasPan(e);
                  }
                })
              : null,

            // Fixed Top HUD
            h(CanvasTopHud, {
              config,
              offlineStats,
              projectsCount: projects.length,
              errorMsg,
              onClearError: () => setErrorMsg(""),
              infoMsg,
              onOpenSettings: openSettings
            }),

            // Infinite Canvas World Layer
            h(
              "div",
              {
                className: "sv-canvas-world",
                style:
                  Math.abs((canvasView.scale || 1) - 1) < 0.0005
                    ? {
                        left: `calc(50% + ${Math.round(canvasView.x)}px)`,
                        top: `calc(50% + ${Math.round(canvasView.y)}px)`,
                        transform: "none"
                      }
                    : {
                        left: "50%",
                        top: "50%",
                        transform: `translate(${Math.round(canvasView.x)}px, ${Math.round(canvasView.y)}px) scale(${canvasView.scale})`
                      }
              },
              alignmentGuides.vertical
                ? h("div", {
                    className: "sv-align-guide vertical",
                    style: {
                      left: `${alignmentGuides.vertical.x}px`,
                      top: `${alignmentGuides.vertical.y1}px`,
                      height: `${Math.max(40, alignmentGuides.vertical.y2 - alignmentGuides.vertical.y1)}px`
                    }
                  })
                : null,
              alignmentGuides.horizontal
                ? h("div", {
                    className: "sv-align-guide horizontal",
                    style: {
                      left: `${alignmentGuides.horizontal.x1}px`,
                      top: `${alignmentGuides.horizontal.y}px`,
                      width: `${Math.max(40, alignmentGuides.horizontal.x2 - alignmentGuides.horizontal.x1)}px`
                    }
                  })
                : null,
              projects.map((proj) => {
                const zPos = projectZOrder.indexOf(proj.id);
                const stageZIndex = (zPos >= 0 ? zPos + 1 : 1) + (draggingProjectId === proj.id ? 20 : 0);
                return h(CanvasProjectNode, {
                  key: proj.id,
                  proj,
                  stageZIndex,
                  projectsCount: projects.length,
                  isSelectedProj: hasSelectedCanvasNode && proj.id === activeProject.id,
                  isClickedProj: clickedProjectId === proj.id,
                  isDraggingProj: draggingProjectId === proj.id,
                  isDraggingDockProj: draggingDockProjectId === proj.id,
                  isNewlyAddedProj: newlyAddedProjectId === proj.id,
                  isActiveProj: activeProjectId === proj.id,
                  tasks,
                  scenes,
                  config,
                  concurrency,
                  videoModelOptions,
                  isStackOpenProp: Boolean(openStackMap[proj.id]),
                  confirmDeleteStackTaskId: openStackMap[proj.id] ? confirmDeleteStackTaskId : "",
                  isRenamingProj: renamingCanvasProjId === proj.id,
                  renamingCanvasName: renamingCanvasProjId === proj.id ? renamingCanvasName : "",
                  isPendingDeleteProj: Boolean(pendingDeleteProject && pendingDeleteProject.id === proj.id),
                  projectTextareaRefs,
                  handlersRef: nodeHandlersRef
                });
              })
            ),

            // Bottom-left Canvas Controls Bar
            h(CanvasZoomBar, {
              scale: canvasView.scale,
              showCanvasHint,
              onZoomOut: () => adjustZoom(1 / 1.15),
              onZoomIn: () => adjustZoom(1.15),
              onFocusActiveProject: focusActiveProject
            })
          ),

          h(CanvasNodeContextMenu, {
            nodeCtxMenu,
            onRename: (target) => {
              setNodeCtxMenu(null);
              setRenamingCanvasProjId(target.id);
              setRenamingCanvasName(target.name || `视频工程 ${target.seq}`);
            },
            onDelete: (target) => {
              setNodeCtxMenu(null);
              requestDeleteProject(target);
            }
          }),

          // 4. Right Floating Creative Agent Panel (scoped per workspace; skills remain global)
          isAgentEnabled ? h(PromptChatDrawer, {
            key: `prompt-chat-${activeWorkspaceId}`,
            workspaceId: activeWorkspaceId,
            hidden: !renderedPromptChat,
            closing: promptChatClosing,
            onClose: closePromptChat,
            onSendingChange: setAgentSending,
            activeNodeLabel,
            projects,
            activeProjectId: activeProject.id,
            onSelectProject: (pid) => setActiveProjectId(pid),
            onImportImagesToProject: handleImportChatImagesToProject,
            onOpenPromptEditor: (payload) => setPromptEditorState({ mode: "ai", ...payload }),
            onOpenSkillEditor: (payload) => setSkillEditorState(payload),
            syncedChatDraft,
            onApplyPrompt: (text, targetId) => {
              const tid = targetId || activeProject.id;
              const target = projectsRef.current.find((p) => p.id === tid) || activeProject;
              setActiveProjectId(target.id);
              updateProject(target.id, { prompt: text });
              setInfoMsg(`已将创作 Agent 生成的提示词填入「视频工程 ${target.seq}」。`);
            }
          }) : null,
          isAgentEnabled && !renderedPromptChat
            ? h(
                "button",
                {
                  type: "button",
                  className: `sv-agent-fab ${agentSending ? "busy" : ""}`,
                  title: agentSending ? "创作 Agent 正在后台编写提示词，点击查看" : "点击展开创作 Agent 对话框",
                  onClick: openPromptChat
                },
                h(AgentMascotAvatar, { className: "sv-agent-fab-orb" }),
                h("span", { className: "sv-agent-fab-label" }, agentSending ? "创作 Agent · 编写中…" : "创作 Agent")
              )
            : null
        ),

    h(CanvasOverlays, {
      contextMenu,
      projects,
      activeNodeLabel,
      onCloseContextMenu: () => setContextMenu(null),
      onAddProjectAtPos: (pos) => handleAddProjectNode(null, pos),
      onFocusActiveProject: focusActiveProject,
      sparseGenerateConfirm,
      onCloseSparseConfirm: () => setSparseGenerateConfirm(null),
      onConfirmSparseGenerate: (pid) => {
        setSparseGenerateConfirm(null);
        handleGenerateForProject(pid, { skipSparseCheck: true });
      },
      promptEditorState,
      skillEditorState,
      onCloseSkillEditor: () => setSkillEditorState(null),
      scenes,
      activeProject,
      onSelectProject: (pid) => setActiveProjectId(pid),
      onClosePromptEditor: () => setPromptEditorState(null),
      onLiveChangePrompt: (text, targetId) => {
        const tid = targetId || promptEditorState?.targetProjectId || activeProject.id;
        updateProject(tid, { prompt: text });
      },
      onImportPromptToCanvas: (text, targetId) => {
        const tid = targetId || activeProject.id;
        const target = projectsRef.current.find((p) => p.id === tid) || activeProject;
        setActiveProjectId(target.id);
        updateProject(target.id, { prompt: text });
        setInfoMsg(`已将修改后的提示词一键导入「视频工程 ${target.seq}」。`);
      },
      renderedSettings,
      config,
      settingsClosing,
      onCloseSettings: closeSettings,
      onSavedSettings: (updated) => {
        setConfig(updated);
        if (updated?.activeProviderId && updated?.model && activeProjectIdRef.current) {
          updateProject(activeProjectIdRef.current, {
            providerId: updated.activeProviderId,
            model: updated.model
          });
        }
      }
    })
  );
}
