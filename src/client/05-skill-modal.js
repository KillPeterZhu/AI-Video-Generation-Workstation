function SkillManagerModal({ skills, onClose, onUpdated }) {
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!okMsg) return;
    const t = setTimeout(() => setOkMsg(""), 2500);
    return () => clearTimeout(t);
  }, [okMsg]);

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

  const handleImportFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;
    setSaving(true);
    setErr("");
    setOkMsg("");
    try {
      let latestSkills = null;
      let lastCreatedId = null;
      const importedNames = [];
      for (const file of files) {
        const text = await file.text();
        const trimmed = String(text || "").trim();
        if (!trimmed) continue;
        // Extract title from frontmatter `name:` or first `# Heading`, fallback to filename
        const fmName = /^name:\s*(.+)$/m.exec(trimmed)?.[1]?.trim()?.replace(/^["']|["']$/g, "");
        const h1Name = /^#\s+(.+)$/m.exec(trimmed)?.[1]?.trim();
        const baseName = file.name.replace(/\.(md|txt|markdown)$/i, "");
        const resolvedName = (fmName || h1Name || baseName || "未命名 Skill").trim();
        const fmDesc = /^description:\s*(.+)$/m.exec(trimmed)?.[1]?.trim()?.replace(/^["']|["']$/g, "") || "";
        const res = await apiRequest(API.skills, {
          method: "POST",
          body: {
            name: resolvedName,
            description: fmDesc,
            content: trimmed
          }
        });
        latestSkills = res.skills || latestSkills;
        if (res.skill?.id) lastCreatedId = res.skill.id;
        importedNames.push(resolvedName);
      }
      if (importedNames.length === 0) {
        setErr("导入的文件内容为空");
        return;
      }
      if (latestSkills) onUpdated(latestSkills, lastCreatedId);
      setOkMsg(
        importedNames.length === 1
          ? `已直接导入 Skill：${importedNames[0]}`
          : `已直接导入 ${importedNames.length} 个 Skill`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setErr("请填写必填项：Skill 名称");
      return;
    }
    if (!content.trim()) {
      setErr("请填写必填项：提示词模板内容");
      return;
    }
    setSaving(true);
    setErr("");
    setOkMsg("");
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
      setOkMsg(editingId ? `已保存修改：${name.trim()}` : `已手动创建 Skill：${name.trim()}`);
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
        editingId
          ? h("button", { className: "sv-btn sm", type: "button", onClick: startCreate }, "+ 新建 Skill")
          : null
      ),
      h("input", {
        ref: fileInputRef,
        type: "file",
        accept: ".md,.txt,.markdown,text/markdown,text/plain",
        multiple: true,
        style: { display: "none" },
        onChange: (e) => {
          handleImportFiles(e.target.files);
          e.target.value = "";
        }
      }),
      h(AutoFadeErrorBanner, { message: err, onClear: () => setErr("") }),
      okMsg
        ? h(
            "div",
            {
              style: {
                padding: "7px 10px",
                marginBottom: "10px",
                borderRadius: "8px",
                fontSize: "12px",
                color: "#6ee7b7",
                background: "rgba(16, 185, 129, 0.12)",
                border: "1px solid rgba(16, 185, 129, 0.35)"
              }
            },
            okMsg
          )
        : null,
      h(
        "div",
        { className: "sv-field" },
        h(
          "div",
          { className: "sv-label" },
          editingId ? "编辑 Skill 名称" : "Skill 名称",
          h("span", { style: { color: "#f87171", marginLeft: "4px" } }, "*必填")
        ),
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
        h(
          "div",
          { className: "sv-label" },
          "Skill 规则 / 提示词模板内容",
          h("span", { style: { color: "#f87171", marginLeft: "4px" } }, "*必填")
        ),
        h("textarea", {
          className: "sv-textarea",
          style: { minHeight: "120px" },
          placeholder: "写下希望模型严格遵循的镜头语法、布光要求、材质描写规范、禁止项或固定结构...",
          value: content,
          onChange: (e) => setContent(e.target.value)
        }),
        h("div", { className: "sv-field-hint" }, "保存在 ~/.dsh/sandai-video/skills.json；在对话窗口点亮 Skill 标签后，AI 生成提示词时会自动注入并严格遵守。")
      ),
      h(
        "div",
        { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginBottom: "14px" } },
        editingId ? h("button", { className: "sv-btn", type: "button", onClick: startCreate }, "取消编辑") : null,
        h(
          "button",
          {
            className: "sv-btn",
            type: "button",
            disabled: saving,
            onClick: handleSave
          },
          saving ? "保存中..." : (editingId ? "保存修改" : "手动创建 Skill")
        ),
        h(
          "button",
          {
            className: "sv-btn primary",
            type: "button",
            disabled: saving,
            title: "选择 .md / SKILL.md 文件后直接导入，无需二次确认",
            onClick: () => fileInputRef.current?.click()
          },
          saving ? "导入中..." : "导入 Skill 文件"
        )
      ),
      h("div", { className: "sv-label" }, `已有视频提示词 Skill (${skills.length})`),
      skills.length === 0
        ? h("div", { className: "sv-empty", style: { padding: "12px" } }, "暂无已保存的 Skill，可点击上方「导入 Skill 文件」或「手动创建 Skill」。")
        : h(
            "div",
            { className: "sv-skill-list-scroll" },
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
