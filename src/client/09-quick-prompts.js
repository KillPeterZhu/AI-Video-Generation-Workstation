function QuickPromptManagerModal({ quickPrompts, onClose, onSaveList, onPick, projects = [], activeProjectId = "", onSelectProject }) {
  const [editingId, setEditingId] = useState(null);
  const [labelInput, setLabelInput] = useState("");
  const [textInput, setTextInput] = useState("");
  const [err, setErr] = useState("");
  const importFileRef = useRef(null);

  const startNew = () => {
    setEditingId(null);
    setLabelInput("");
    setTextInput("");
    setErr("");
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setLabelInput(item.label || "");
    setTextInput(item.text || "");
    setErr("");
  };

  const handleSave = () => {
    const cleanText = textInput.trim();
    if (!cleanText) {
      setErr("提示词内容不能为空");
      return;
    }
    const cleanLabel = labelInput.trim() || cleanText.slice(0, 12);
    let next;
    if (editingId) {
      next = quickPrompts.map((q) => (q.id === editingId ? { ...q, label: cleanLabel, text: cleanText } : q));
    } else {
      next = [{ id: `qp_${Date.now()}`, label: cleanLabel, text: cleanText }, ...quickPrompts];
    }
    onSaveList(next);
    startNew();
  };

  const handleDelete = (id) => {
    const next = quickPrompts.filter((q) => q.id !== id);
    onSaveList(next);
    if (editingId === id) startNew();
  };

  const handleImportFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    const added = [];
    for (const f of files) {
      try {
        const raw = String((await f.text()) || "").trim();
        if (!raw) continue;
        const base = f.name.replace(/\.(txt|md|markdown)$/i, "") || "导入提示词";
        added.push({
          id: `qp_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: base.slice(0, 18),
          text: raw
        });
      } catch {
        // ignore unreadable file
      }
    }
    if (added.length > 0) {
      onSaveList([...added, ...quickPrompts]);
      setErr("");
    }
  };

  return h(
    "div",
    { className: "sv-modal-mask", onClick: (e) => { if (e.target === e.currentTarget) onClose(); } },
    h(
      "div",
      { className: "sv-modal", style: { width: "min(680px, 94vw)" } },
      h(
        "div",
        { className: "sv-modal-head" },
        h("strong", null, "常用提示词管理与导入"),
        h(
          "div",
          { style: { display: "flex", gap: "6px", alignItems: "center" } },
          projects.length > 0
            ? h(
                "select",
                {
                  className: "sv-node-select-inline",
                  value: activeProjectId,
                  title: "选择一键填入的目标工程",
                  onChange: (e) => onSelectProject && onSelectProject(e.target.value)
                },
                projects.map((p) => h("option", { key: p.id, value: p.id }, `导入至 视频工程 ${p.seq}`))
              )
            : null,
          h("button", { className: "sv-btn sm primary", type: "button", onClick: () => importFileRef.current?.click() }, "导入 .txt / .md"),
          h("button", { className: "sv-btn sm", type: "button", onClick: startNew }, "+ 新建"),
          h("button", { className: "sv-btn sm", type: "button", onClick: onClose }, "关闭"),
          h("input", {
            ref: importFileRef,
            type: "file",
            accept: ".txt,.md,.markdown,text/plain,text/markdown",
            multiple: true,
            style: { display: "none" },
            onChange: (e) => {
              handleImportFiles(e.target.files);
              e.target.value = "";
            }
          })
        )
      ),
      h(
        "div",
        { className: "sv-modal-body" },
        h(AutoFadeErrorBanner, { message: err, onClear: () => setErr("") }),
        h(
          "div",
          { className: "sv-skill-mgr-grid" },
          h(
            "div",
            { className: "sv-skill-mgr-list" },
            quickPrompts.length === 0
              ? h("div", { className: "sv-empty" }, "暂无常用提示词，请在右侧新建或导入文件。")
              : quickPrompts.map((item) =>
                  h(
                    "div",
                    {
                      key: item.id,
                      className: `sv-skill-mgr-item ${editingId === item.id ? "active" : ""}`,
                      onClick: () => startEdit(item)
                    },
                    h("div", { style: { fontWeight: 600, fontSize: "12px", marginBottom: "3px" } }, item.label),
                    h(
                      "div",
                      { style: { fontSize: "11px", color: "var(--sv-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                      item.text
                    ),
                    h(
                      "div",
                      { style: { display: "flex", gap: "5px", marginTop: "6px" } },
                      h(
                        "button",
                        {
                          className: "sv-btn sm primary",
                          type: "button",
                          onClick: (e) => {
                            e.stopPropagation();
                            onPick(item.text, activeProjectId);
                            onClose();
                          }
                        },
                        "一键填入"
                      ),
                      h(
                        "button",
                        {
                          className: "sv-btn sm danger",
                          type: "button",
                          onClick: (e) => {
                            e.stopPropagation();
                            handleDelete(item.id);
                          }
                        },
                        "删除"
                      )
                    )
                  )
                )
          ),
          h(
            "div",
            { className: "sv-skill-mgr-editor" },
            h(
              "div",
              { className: "sv-field" },
              h("span", { className: "sv-label" }, "名称（按钮显示名）"),
              h("input", {
                className: "sv-input",
                value: labelInput,
                placeholder: "例如：棚拍环绕 / 极简特写",
                onChange: (e) => setLabelInput(e.target.value)
              })
            ),
            h(
              "div",
              { className: "sv-field" },
              h("span", { className: "sv-label" }, "常用提示词内容"),
              h("textarea", {
                className: "sv-textarea",
                style: { minHeight: "150px" },
                value: textInput,
                placeholder: "输入可复用的视频提示词模板...",
                onChange: (e) => setTextInput(e.target.value)
              })
            ),
            h(
              "div",
              { style: { display: "flex", justifyContent: "flex-end", gap: "6px" } },
              h("button", { className: "sv-btn primary", type: "button", onClick: handleSave }, editingId ? "保存修改" : "添加到常用")
            )
          )
        )
      )
    )
  );
}
