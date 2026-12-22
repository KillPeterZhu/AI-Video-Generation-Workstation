function SkillEditModal({ skill, onClose, onSaved }) {
  const [editName, setEditName] = useState(skill?.name || "");
  const [editDesc, setEditDesc] = useState(skill?.description || "");
  const [editContent, setEditContent] = useState(skill?.content || "");
  const [confirmSync, setConfirmSync] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setEditName(skill?.name || "");
    setEditDesc(skill?.description || "");
    setEditContent(skill?.content || "");
    setConfirmSync(false);
    setErr("");
  }, [skill?.id]);

  const hasChanges =
    editName.trim() !== String(skill?.name || "").trim() ||
    editDesc.trim() !== String(skill?.description || "").trim() ||
    editContent.trim() !== String(skill?.content || "").trim();

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !saving) {
        e.stopPropagation();
        if (confirmSync) {
          setConfirmSync(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [saving, confirmSync, onClose]);

  const handleRequestSave = () => {
    if (!skill?.id) return;
    if (!editName.trim()) {
      setErr("请填写必填项：Skill 名称");
      return;
    }
    if (!editContent.trim()) {
      setErr("请填写必填项：提示词模板内容");
      return;
    }
    if (!hasChanges) {
      onClose();
      return;
    }
    setErr("");
    setConfirmSync(true);
  };

  const handleConfirmSave = async () => {
    if (!skill?.id) return;
    setSaving(true);
    setErr("");
    try {
      const res = await apiRequest(API.skills, {
        method: "POST",
        body: {
          id: skill.id,
          name: editName.trim(),
          description: editDesc.trim(),
          content: editContent.trim()
        }
      });
      if (onSaved) onSaved(res.skills || [], res.skill?.id, editName.trim());
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setConfirmSync(false);
    } finally {
      setSaving(false);
    }
  };

  return h(
    "div",
    {
      className: "sv-modal-backdrop",
      style: { zIndex: 10020 },
      onClick: (e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }
    },
    h(
      "div",
      { className: "sv-modal sv-prompt-editor-modal" },
      h(
        "button",
        {
          className: "sv-icon-btn sv-modal-close-x",
          type: "button",
          title: "关闭（不保存）",
          "aria-label": "关闭",
          disabled: saving,
          onClick: onClose
        },
        "×"
      ),
      h(
        "div",
        { className: "sv-modal-head" },
        h(
          "div",
          { style: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" } },
          h("strong", null, "编辑 Skill 内容"),
          h("span", { className: "sv-badge" }, `${editContent.length} 字符`),
          hasChanges ? h("span", { className: "sv-badge warn" }, "有未确认修改") : null
        )
      ),
      h(
        "div",
        { className: "sv-modal-body sv-prompt-editor-body", style: { gap: "10px" } },
        h(AutoFadeErrorBanner, { message: err, onClear: () => setErr("") }),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: "10px", flexShrink: 0 } },
          h(
            "div",
            { className: "sv-field", style: { marginBottom: 0 } },
            h(
              "div",
              { className: "sv-label" },
              "Skill 名称",
              h("span", { style: { color: "#f87171", marginLeft: "4px" } }, "*必填")
            ),
            h("input", {
              className: "sv-input",
              placeholder: "请输入 Skill 名称",
              value: editName,
              onChange: (e) => {
                setEditName(e.target.value);
                if (confirmSync) setConfirmSync(false);
              }
            })
          ),
          h(
            "div",
            { className: "sv-field", style: { marginBottom: 0 } },
            h("div", { className: "sv-label" }, "简短说明（可选）"),
            h("input", {
              className: "sv-input",
              placeholder: "一句话说明该 Skill 的适用场景",
              value: editDesc,
              onChange: (e) => {
                setEditDesc(e.target.value);
                if (confirmSync) setConfirmSync(false);
              }
            })
          )
        ),
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0 } },
          h(
            "div",
            { className: "sv-label", style: { flexShrink: 0 } },
            "Skill 规则 / 提示词模板内容",
            h("span", { style: { color: "#f87171", marginLeft: "4px" } }, "*必填")
          ),
          h("textarea", {
            className: "sv-prompt-editor-textarea",
            placeholder: "在此总览并精细修改 Skill 规则或提示词模板内容...",
            value: editContent,
            onChange: (e) => {
              setEditContent(e.target.value);
              if (confirmSync) setConfirmSync(false);
            }
          })
        )
      ),
      h(
        "div",
        { className: "sv-modal-foot" },
        confirmSync
          ? h(
              "span",
              { style: { fontSize: "12px", color: "#fbbf24", fontWeight: 500 } },
              `确认将本次修改同步覆盖到原 Skill「${editName.trim() || skill?.name || ""}」吗？`
            )
          : h(
              "span",
              { style: { fontSize: "12px", color: "var(--sv-muted)" } },
              "仅在确认保存后才同步到原 Skill，取消或关闭将放弃修改"
            ),
        confirmSync
          ? h(
              "div",
              { style: { display: "flex", gap: "8px", flexShrink: 0 } },
              h("button", { className: "sv-btn", type: "button", disabled: saving, onClick: () => setConfirmSync(false) }, "返回修改"),
              h("button", { className: "sv-btn primary", type: "button", disabled: saving, onClick: handleConfirmSave }, saving ? "同步中..." : "确认同步")
            )
          : h(
              "div",
              { style: { display: "flex", gap: "8px", flexShrink: 0 } },
              h("button", { className: "sv-btn", type: "button", disabled: saving, onClick: onClose }, "取消"),
              h("button", { className: "sv-btn primary", type: "button", disabled: saving, onClick: handleRequestSave }, "保存修改")
            )
      )
    )
  );
}

function SkillManagerModal({ skills, onClose, onUpdated, onEditSkill }) {
  // 新建表单状态（现有窗口仅用于新建和导入）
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

  const resetCreateForm = () => {
    setName("");
    setDescription("");
    setContent("");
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

  const handleCreate = async () => {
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
          name: name.trim(),
          description: description.trim(),
          content: content.trim()
        }
      });
      onUpdated(res.skills || [], res.skill?.id);
      setOkMsg(`已手动创建 Skill：${name.trim()}`);
      resetCreateForm();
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
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (sk) => {
    if (!sk?.id || saving) return;
    setSaving(true);
    setErr("");
    setOkMsg("");
    try {
      const res = await apiRequest(API.skills, {
        method: "POST",
        body: { action: "togglePin", id: sk.id }
      });
      onUpdated(res.skills || []);
      setOkMsg(sk.pinned ? `已取消置顶：${sk.name}` : `已置顶 Skill：${sk.name}`);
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
        h("h3", { className: "sv-modal-title", style: { margin: 0 } }, "视频提示词 Skill 管理")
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
          "Skill 名称",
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
        h(
          "button",
          {
            className: "sv-btn",
            type: "button",
            disabled: saving,
            onClick: handleCreate
          },
          saving ? "保存中..." : "手动创建 Skill"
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
            sortSkillsList(skills).map((sk) =>
              h(
                "div",
                { key: sk.id, className: `sv-skill-item${sk.pinned ? " pinned" : ""}` },
                h(
                  "button",
                  {
                    type: "button",
                    className: `sv-skill-pin-btn${sk.pinned ? " pinned" : ""}`,
                    disabled: saving,
                    title: sk.pinned ? "取消置顶" : "置顶此 Skill",
                    onClick: () => handleTogglePin(sk)
                  },
                  h(
                    "svg",
                    {
                      width: 14,
                      height: 14,
                      viewBox: "0 0 16 16",
                      fill: sk.pinned ? "currentColor" : "none",
                      stroke: "currentColor",
                      strokeWidth: 1.5,
                      strokeLinecap: "round",
                      strokeLinejoin: "round"
                    },
                    h("path", { d: "M9.8 2.2 13.8 6.2 12.4 7.6 11.4 7.1 8.8 9.7 9.5 11.4 8.4 12.5 5.9 10 2.5 13.5 6 10.1 3.5 7.6 4.6 6.5 6.3 7.2 8.9 4.6 8.4 3.6Z" })
                  )
                ),
                h(
                  "div",
                  { style: { minWidth: 0, flex: 1 } },
                  h("div", { className: "sv-skill-item-name", title: sk.name }, sk.name),
                  sk.description ? h("div", { className: "sv-skill-item-desc", title: sk.description }, sk.description) : null
                ),
                h(
                  "div",
                  { style: { display: "flex", gap: "4px", flexShrink: 0 } },
                  h(
                    "button",
                    {
                      className: "sv-btn sm",
                      type: "button",
                      onClick: () => {
                        if (onEditSkill) {
                          onEditSkill(sk, (nextSkills, savedId, savedName) => {
                            onUpdated(nextSkills, savedId);
                            if (savedName) setOkMsg(`已保存修改：${savedName}`);
                          });
                        }
                      }
                    },
                    "编辑"
                  ),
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
