function VideoStudioPage() {
  return h(VideoStudioApp, null);
}

const inject = ["slots", "layout"];

function apply(ctx) {
  const slots = ctx.slots;
  const disposers = [];
  try {
    disposers.push(
      slots.inject("sidebar.panellist", () =>
        slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: PANEL_ORDER,
            label: () => "Movies"
          },
          VideoPanelIcon
        )
      )
    );
    disposers.push(
      slots.inject("main", () =>
        slots.register(
          {
            name: "main",
            key: PANEL_ID,
            inject: () => ({})
          },
          VideoStudioPage
        )
      )
    );
  } catch (err) {
    console.warn("[dsh-sandai-video] panel registration failed:", err);
  }

  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose();
  }, "dsh-sandai-video: ui mounts");
}

exports.inject = inject;
exports.apply = apply;
