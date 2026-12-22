function SettingsModal({ config, closing = false, onClose, onSaved }) {
  const buildInitialProviders = () => {
    if (Array.isArray(config?.videoProviders) && config.videoProviders.length > 0) {
      return config.videoProviders.map((p) => ({
        id: p.id,
        name: p.name || "视频 API",
        baseUrl: p.baseUrl || "https://api.sandai.cn",
        hasApiKey: Boolean(p.hasApiKey),
        apiKeyPreview: p.apiKeyPreview || "",
        apiKeyInput: "",
        clearApiKey: false,
        modelsText: Array.isArray(p.models) && p.models.length > 0 ? p.models.join(", ") : p.activeModel || "magi-2",
        activeModel: p.activeModel || (Array.isArray(p.models) && p.models[0]) || "magi-2",
        isBuiltin: Boolean(p.isBuiltin)
      }));
    }
    return [
      {
        id: "sandai-cn",
        name: "Sand AI 国内站",
        baseUrl: config?.baseUrl || "https://api.sandai.cn",
        hasApiKey: Boolean(config?.hasApiKey),
        apiKeyPreview: config?.apiKeyPreview || "",
        apiKeyInput: "",
        clearApiKey: false,
        modelsText: config?.model || "magi-2",
        activeModel: config?.model || "magi-2",
        isBuiltin: true
      }
    ];
  };

  const [providers, setProviders] = useState(buildInitialProviders);
  const [activeProviderId, setActiveProviderId] = useState(
    config?.activeProviderId || (config?.videoProviders?.[0]?.id) || "sandai-cn"
  );
  const [outputDir, setOutputDir] = useState(config?.outputDir || config?.defaultOutputDir || "");
  const [agentEnabled, setAgentEnabled] = useState(config?.agentEnabled === true);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const selectedProv = providers.find((p) => p.id === activeProviderId) || providers[0];

  const parseModelTags = (text) => {
    const list = String(text || "")
      .split(/[\r\n,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return list.length > 0 ? Array.from(new Set(list)) : ["magi-2"];
  };

  const updateSelectedProvider = (patch) => {
    if (!selectedProv) return;
    setProviders((prev) =>
      prev.map((p) => {
        if (p.id !== selectedProv.id) return p;
        const next = { ...p, ...patch };
        if (patch.modelsText !== undefined) {
          const parsed = parseModelTags(patch.modelsText);
          if (!parsed.includes(next.activeModel)) {
            next.activeModel = parsed[0];
          }
        }
        return next;
      })
    );
  };

  const handleAddProvider = () => {
    const newId = `vp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextIdx = providers.length + 1;
    const newProv = {
      id: newId,
      name: `自定义视频 API ${nextIdx}`,
      baseUrl: "",
      hasApiKey: false,
      apiKeyPreview: "",
      apiKeyInput: "",
      clearApiKey: false,
      modelsText: "magi-2",
      activeModel: "magi-2",
      isBuiltin: false
    };
    setProviders((prev) => [...prev, newProv]);
    setActiveProviderId(newId);
  };

  const handleDeleteProvider = (id) => {
    const target = providers.find((p) => p.id === id);
    if (!target || target.isBuiltin || providers.length <= 1) return;
    const remaining = providers.filter((p) => p.id !== id);
    setProviders(remaining);
    if (activeProviderId === id) {
      setActiveProviderId(remaining[0].id);
    }
  };

  const handlePickOutputFolder = async () => {
    setPickingFolder(true);
    setErr("");
    try {
      const res = await apiRequest(API.pickFolder, {
        method: "POST",
        body: { title: "选择视频导出目录", initialDir: outputDir.trim() }
      });
      if (res?.path) {
        setOutputDir(res.path);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPickingFolder(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErr("");
    try {
      const videoProviders = providers.map((p) => {
        const models = parseModelTags(p.modelsText);
        const activeModel = models.includes(p.activeModel) ? p.activeModel : models[0];
        const entry = {
          id: p.id,
          name: p.name.trim() || (p.isBuiltin ? "Sand AI 国内站" : "自定义视频 API"),
          baseUrl: p.baseUrl.trim() || "https://api.sandai.cn",
          models,
          activeModel,
          isBuiltin: p.isBuiltin
        };
        if (p.clearApiKey) {
          entry.clearApiKey = true;
        } else if (p.apiKeyInput.trim()) {
          entry.apiKey = p.apiKeyInput.trim();
        }
        return entry;
      });
      const payload = {
        videoProviders,
        activeProviderId,
        outputDir: outputDir.trim(),
        agentEnabled
      };
      const updated = await apiRequest(API.config, { method: "POST", body: payload });
      onSaved(updated);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const selectedModels = selectedProv ? parseModelTags(selectedProv.modelsText) : ["magi-2"];

  return h(
    "div",
    { className: `sv-modal-backdrop ${closing ? "closing" : ""}`, onClick: (e) => { if (e.target === e.currentTarget) onClose(); } },
    h(
      "div",
      { className: `sv-modal ${closing ? "closing" : ""}`, style: { maxWidth: "620px", maxHeight: "88vh", overflowY: "auto" } },
      h("h3", { className: "sv-modal-title" }, "视频 API 与导出设置"),
      h(AutoFadeErrorBanner, { message: err, onClear: () => setErr("") }),

      // Multi-provider Video API Key & Model Section
      h(
        "div",
        {
          className: "sv-field",
          style: {
            padding: "12px",
            borderRadius: "10px",
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.09)"
          }
        },
        h(
          "div",
          { className: "sv-label", style: { marginBottom: "8px" } },
          h("span", { style: { fontWeight: 600, color: "#e5e7eb" } }, "视频 API 密钥配置（支持添加多个并切换模型）"),
          h(
            "button",
            { className: "sv-btn sm primary", type: "button", onClick: handleAddProvider },
            "+ 添加其他视频 API"
          )
        ),
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" } },
          providers.map((p) => {
            const isAct = p.id === selectedProv?.id;
            const keyReady = Boolean((p.hasApiKey && !p.clearApiKey) || p.apiKeyInput.trim());
            return h(
              "button",
              {
                key: p.id,
                type: "button",
                className: `sv-btn sm ${isAct ? "primary" : ""}`,
                style: { display: "inline-flex", alignItems: "center", gap: "5px" },
                onClick: () => setActiveProviderId(p.id)
              },
              h("span", {
                style: {
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  background: keyReady ? "#34d399" : "#fbbf24",
                  display: "inline-block"
                }
              }),
              h("span", null, p.name || "未命名 API"),
              isAct ? h("span", { style: { fontSize: "10px", opacity: 0.85 } }, "(当前)") : null
            );
          })
        ),

        selectedProv
          ? h(
              "div",
              { style: { display: "flex", flexDirection: "column", gap: "10px" } },
              h(
                "div",
                { style: { display: "flex", gap: "8px", alignItems: "flex-end" } },
                h(
                  "div",
                  { style: { flex: 1 } },
                  h("div", { className: "sv-label" }, "API 名称"),
                  h("input", {
                    className: "sv-input",
                    placeholder: "例如：Sand AI 国内站 / 可灵 / 自建中转",
                    value: selectedProv.name,
                    onChange: (e) => updateSelectedProvider({ name: e.target.value })
                  })
                ),
                !selectedProv.isBuiltin && providers.length > 1
                  ? h(
                      "button",
                      {
                        className: "sv-btn sm danger",
                        type: "button",
                        style: { height: "34px" },
                        onClick: () => handleDeleteProvider(selectedProv.id)
                      },
                      "删除此 API"
                    )
                  : null
              ),

              h(
                "div",
                null,
                h(
                  "div",
                  { className: "sv-label" },
                  h("span", null, "API 密钥 (Bearer API Key)"),
                  selectedProv.hasApiKey && !selectedProv.clearApiKey
                    ? h(
                        "span",
                        { style: { fontSize: "11px", color: "#34d399" } },
                        `已配置 (${selectedProv.apiKeyPreview}) `,
                        h(
                          "button",
                          {
                            className: "sv-btn sm danger",
                            type: "button",
                            onClick: () => updateSelectedProvider({ clearApiKey: true, apiKeyInput: "" })
                          },
                          "清除"
                        )
                      )
                    : h("span", { style: { fontSize: "11px", color: "#fbbf24" } }, selectedProv.clearApiKey ? "保存后将清除" : "未配置")
                ),
                h("input", {
                  className: "sv-input",
                  type: "password",
                  placeholder:
                    selectedProv.hasApiKey && !selectedProv.clearApiKey
                      ? "留空保持现有密钥不变，输入新值则覆盖"
                      : "粘贴此视频接口的 Bearer API Key",
                  value: selectedProv.apiKeyInput,
                  onChange: (e) => updateSelectedProvider({ apiKeyInput: e.target.value, clearApiKey: false })
                })
              ),

              h(
                "div",
                null,
                h(
                  "div",
                  { className: "sv-label" },
                  h("span", null, "API 网址 (Base URL)"),
                  h(
                    "span",
                    { style: { display: "flex", gap: "4px" } },
                    h(
                      "button",
                      {
                        className: "sv-btn sm",
                        type: "button",
                        onClick: () => updateSelectedProvider({ baseUrl: "https://api.sandai.cn" })
                      },
                      "国内站"
                    )
                  )
                ),
                h("input", {
                  className: "sv-input",
                  placeholder: "默认国内站 https://api.sandai.cn，或输入其他视频 API 网址",
                  value: selectedProv.baseUrl,
                  onChange: (e) => updateSelectedProvider({ baseUrl: e.target.value })
                })
              ),

              h(
                "div",
                { style: { display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "8px" } },
                h(
                  "div",
                  null,
                  h("div", { className: "sv-label" }, "可用模型（逗号分隔，可填多个）"),
                  h("input", {
                    className: "sv-input",
                    placeholder: "例如：magi-2, kling-v2, wan2.1",
                    value: selectedProv.modelsText,
                    onChange: (e) => updateSelectedProvider({ modelsText: e.target.value })
                  })
                ),
                h(
                  "div",
                  null,
                  h("div", { className: "sv-label" }, "当前切换模型"),
                  h(
                    "select",
                    {
                      className: "sv-input",
                      value: selectedModels.includes(selectedProv.activeModel) ? selectedProv.activeModel : selectedModels[0],
                      onChange: (e) => updateSelectedProvider({ activeModel: e.target.value })
                    },
                    selectedModels.map((m) => h("option", { key: m, value: m }, m))
                  )
                )
              ),
              h("div", { className: "sv-field-hint" }, "密钥仅保存在本机 ~/.dsh/sandai-video/config.json；画布底部也可随时在不同 API 密钥与模型间切换。")
            )
          : null
      ),

      // Selectable Video Export Directory (Defaults to Desktop)
      h(
        "div",
        { className: "sv-field" },
        h(
          "div",
          { className: "sv-label" },
          h("span", null, "视频导出路径"),
          h(
            "span",
            { style: { display: "flex", gap: "4px" } },
            h(
              "button",
              {
                className: "sv-btn sm primary",
                type: "button",
                disabled: pickingFolder,
                onClick: handlePickOutputFolder
              },
              pickingFolder ? "选择中..." : "📁 选择导出目录"
            ),
            config?.defaultOutputDir
              ? h(
                  "button",
                  {
                    className: "sv-btn sm",
                    type: "button",
                    onClick: () => setOutputDir(config.defaultOutputDir)
                  },
                  "恢复默认（桌面）"
                )
              : null
          )
        ),
        h("input", {
          className: "sv-input",
          placeholder: "默认导出到桌面（Desktop），可点击右侧修改导出目录",
          value: outputDir,
          onChange: (e) => setOutputDir(e.target.value)
        }),
        h("div", { className: "sv-field-hint" }, "生成的视频会自动归档在所属工程内，点击导出时默认保存到此路径（默认为桌面）。")
      ),

      // Creative Agent Chat On/Off Switch
      h(
        "div",
        { className: "sv-field" },
        h(
          "div",
          { className: "sv-label" },
          h("span", null, "创作 Agent 智能体对话"),
          h(
            "button",
            {
              type: "button",
              role: "switch",
              "aria-checked": agentEnabled ? "true" : "false",
              className: `sv-switch ${agentEnabled ? "on" : ""}`,
              title: agentEnabled ? "已开启，点击关闭" : "已关闭，点击开启",
              onClick: () => setAgentEnabled((v) => !v)
            },
            h("span", { className: "sv-switch-knob" })
          )
        ),
        h(
          "div",
          { className: "sv-field-hint" },
          agentEnabled
            ? "已开启：画布右下角显示「创作 Agent」入口，可展开对话编写提示词。"
            : "已关闭：隐藏右下角「创作 Agent」入口与对话面板；历史对话记录保留，重新开启后可继续使用。"
        )
      ),

      h(
        "div",
        { className: "sv-modal-footer" },
        h("button", { className: "sv-btn", type: "button", onClick: onClose }, "取消"),
        h("button", { className: "sv-btn primary", type: "button", disabled: saving, onClick: handleSave }, saving ? "保存中..." : "保存设置")
      )
    )
  );
}
