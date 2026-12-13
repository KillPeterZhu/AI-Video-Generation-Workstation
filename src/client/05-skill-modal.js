function SkillManagerModal({ skills, onClose, onUpdated }) {
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const fileInputRef = useRef(null);

  const startCreate = () => {
    setEditingId("");
    setName("");
    setDescription("");
    setContent("");
    setErr("");
  };

  const startEdit = (skill) => {
    setEditingId(skill.id);
    setName(skill.name || "");
    setDescription(skill.description || "");
    setContent(skill.content || "");
    setErr("");
  };

  const handleImportFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      const trimmed = String(text || "").trim();
      if (!trimmed) {
        setErr("导入的文件内容为空");
        return;
      }
      // Try extracting title from frontmatter `name:` or first `# Heading`, fallback to filename
      const fmName = /^name:\s*(.+)$/m.exec(trimmed)?.[1]?.trim()?.replace(/^["']|["']$/g, "");
      const h1Name = /^#\s+(.+)$/m.exec(trimmed)?.[1]?.trim();
      const baseName = file.name.replace(/\.(md|txt|markdown)$/i, "");
      if (!name.trim()) setName(fmName || h1Name || baseName);
      const fmDesc = /^description:\s*(.+)$/m.exec(trimmed)?.[1]?.trim()?.replace(/^["']|["']$/g, "");
      if (!description.trim() && fmDesc) setDescription(fmDesc);
      setContent(trimmed);
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setErr("请输入 Skill 名称");
      return;
    }
    if (!content.trim()) {
      setErr("请输入 Skill 提示词规范内容");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const res = await apiRequest(API.skills, {
        method: "POST",
        body: {
          id: editingId || undefined,
          name: name.trim(),
          description: description.trim(),
          content: content.trim()
        }
      });
      onUpdated(res.skills || [], res.skill?.id);
      startCreate();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setSaving(true);
    setErr("");
    try {
      const res = await apiRequest(API.deleteSkill, { method: "POST", body: { id } });
      onUpdated(res.skills || []);
      if (editingId === id) startCreate();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return h(
    "div",
    { className: "sv-modal-backdrop", onClick: (e) => { if (e.target === e.currentTarget) onClose(); } },
    h(
      "div",
      { className: "sv-modal", style: { maxWidth: "640px" } },
      h(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" } },
        h("h3", { className: "sv-modal-title", style: { margin: 0 } }, "视频提示词 Skill 管理"),
        h(
          "div",
          { style: { display: "flex", gap: "6px" } },
          h("button", { className: "sv-btn sm", type: "button", onClick: () => fileInputRef.current?.click() }, "导入 .md / SKILL.md"),
          editingId ? h("button", { className: "sv-btn sm", type: "button", onClick: startCreate }, "+ 新建 Skill") : null,
          h("input", {
            ref: fileInputRef,
            type: "file",
            accept: ".md,.txt,.markdown,text/markdown,text/plain",
            style: { display: "none" },
            onChange: (e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = "";
            }
          })
        )
      ),
      h(AutoFadeErrorBanner, { message: err, onClear: () => setErr("") }),
      h(
        "div",
        { className: "sv-field" },
        h("div", { className: "sv-label" }, editingId ? "编辑 Skill 名称" : "新建 Skill 名称"),
        h("input", {
          className: "sv-input",
          placeholder: "例如：电商3C棚拍规范 / 汉服古风运镜模板 / 美食微距慢动作",
          value: name,
          onChange: (e) => setName(e.target.value)
        })
      ),
      h(
        "div",
        { className: "sv-field" },
        h("div", { className: "sv-label" }, "简短说明（可选）"),
        h("input", {
          className: "sv-input",
          placeholder: "一句话说明该 Skill 的适用场景",
          value: description,
          onChange: (e) => setDescription(e.target.value)
        })
      ),
      h(
        "div",
        { className: "sv-field" },
        h("div", { className: "sv-label" }, "Skill 规则 / 提示词模板内容"),
        h("textarea", {
          className: "sv-textarea",
          style: { minHeight: "120px" },
          placeholder: "写下希望 DeepSeek 严格遵循的镜头语法、布光要求、材质描写规范、禁止项或固定结构...",
          value: content,
          onChange: (e) => setContent(e.target.value)
        }),
        h("div", { className: "sv-field-hint" }, "保存在 ~/.dsh/sandai-video/skills.json；在对话窗口点亮 Skill 标签后，AI 生成提示词时会自动注入并严格遵守。")
      ),
      h(
        "div",
        { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginBottom: "14px" } },
        editingId ? h("button", { className: "sv-btn", type: "button", onClick: startCreate }, "取消编辑") : null,
        h("button", { className: "sv-btn primary", type: "button", disabled: saving, onClick: handleSave }, saving ? "保存中..." : (editingId ? "保存修改" : "添加 Skill"))
      ),
      h("div", { className: "sv-label" }, `已有视频提示词 Skill (${skills.length})`),
      skills.length === 0
        ? h("div", { className: "sv-empty", style: { padding: "12px" } }, "暂无已保存的 Skill，可在上方新建或导入 .md 文件。")
        : h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: "6px", maxHeight: "200px", overflowY: "auto" } },
            skills.map((sk) =>
              h(
                "div",
                { key: sk.id, className: `sv-skill-item ${editingId === sk.id ? "editing" : ""}` },
                h(
                  "div",
                  { style: { minWidth: 0, flex: 1 } },
                  h("div", { style: { fontWeight: 600, fontSize: "12px" } }, sk.name),
                  sk.description ? h("div", { style: { fontSize: "11px", color: "var(--sv-muted)", marginTop: "2px" } }, sk.description) : null
                ),
                h(
                  "div",
                  { style: { display: "flex", gap: "4px", flexShrink: 0 } },
                  h("button", { className: "sv-btn sm", type: "button", onClick: () => startEdit(sk) }, "编辑"),
                  h("button", { className: "sv-btn sm danger", type: "button", disabled: saving, onClick: () => handleDelete(sk.id) }, "删除")
                )
              )
            )
          ),
      h(
        "div",
        { className: "sv-modal-footer" },
        h("button", { className: "sv-btn", type: "button", onClick: onClose }, "关闭")
      )
    )
  );
}
