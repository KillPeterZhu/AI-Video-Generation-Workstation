import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");
const SRC_DIR = resolve(ROOT_DIR, "src", "client");
const OUT_FILE = resolve(ROOT_DIR, "lib", "client.js");
const MASCOT_FILE = resolve(ROOT_DIR, "lib", "agent-mascot.webp");
const CSS_FILE = resolve(SRC_DIR, "styles.css");

// Ordered functional modules assembled into lib/client.js (DSH __ModuleLoader__ format)
const MODULES = [
  "01-constants.js",
  "02-utils.js",
  "03-settings-modal.js",
  "04-ui-common.js",
  "05-skill-modal.js",
  "06-agent-chat.js",
  "07-prompt-editor.js",
  "08-asset-library.js",
  "09-quick-prompts.js",
  "10-home-lobby.js",
  "11-canvas-sidebar.js",
  "12-canvas-node.js",
  "13-canvas-overlays.js",
  "14-studio-app.js",
  "15-entry.js"
];

function indentBlock(text, spaces = 4) {
  const pad = " ".repeat(spaces);
  return text
    .replace(/\r\n/g, "\n")
    .trimEnd()
    .split("\n")
    .map((line) => (line.length ? pad + line : ""))
    .join("\n");
}

function buildClientSource() {
  if (!existsSync(CSS_FILE)) {
    throw new Error(`Missing stylesheet: ${CSS_FILE}`);
  }
  if (!existsSync(MASCOT_FILE)) {
    throw new Error(`Missing mascot asset: ${MASCOT_FILE}`);
  }

  const cssRaw = readFileSync(CSS_FILE, "utf8").replace(/\r\n/g, "\n");
  const mascotDataUri = `data:image/webp;base64,${readFileSync(MASCOT_FILE).toString("base64")}`;

  const chunks = [];
  chunks.push(
`// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.
// Edit modular sources under src/client/ and run: npm run build:client
window.__ModuleLoader__.load({
  id: "dsh-sandai-video",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    const h = React.createElement;`
  );

  for (const modName of MODULES) {
    const modPath = resolve(SRC_DIR, modName);
    if (!existsSync(modPath)) {
      throw new Error(`Missing client module: ${modPath}`);
    }
    let code = readFileSync(modPath, "utf8");
    if (modName === "01-constants.js") {
      if (!code.includes("__INLINE_MASCOT_DATA_URI__")) {
        throw new Error("01-constants.js is missing __INLINE_MASCOT_DATA_URI__ placeholder");
      }
      code = code.replace("__INLINE_MASCOT_DATA_URI__", JSON.stringify(mascotDataUri));
    }

    chunks.push(
`\n    // ========================================================================\n    // MODULE: src/client/${modName}\n    // ========================================================================\n${indentBlock(code, 4)}`
    );

    // Inject STYLE_TEXT right after 01-constants.js (before 02-utils.js ensureStyleInjected)
    if (modName === "01-constants.js") {
      chunks.push(
`\n    // ========================================================================\n    // MODULE: src/client/styles.css\n    // ========================================================================\n    const STYLE_TEXT = ${JSON.stringify("\n" + cssRaw)};`
      );
    }
  }

  chunks.push(
`    return module.exports;
  }
});
`
  );

  return chunks.join("\n");
}

function checkSyntax(filePath) {
  const res = spawnSync(process.execPath, ["--check", filePath], { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`Syntax check failed for ${filePath}:\n${res.stderr || res.stdout}`);
  }
}

const isCheckMode = process.argv.includes("--check");

// 1. Syntax-check every individual source module first
for (const modName of MODULES) {
  checkSyntax(resolve(SRC_DIR, modName));
}

// 2. Assemble lib/client.js
const output = buildClientSource();

if (isCheckMode) {
  const existing = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, "utf8").replace(/\r\n/g, "\n") : "";
  if (existing !== output) {
    console.error("[FAIL] lib/client.js is out of sync with src/client/. Run: npm run build:client");
    process.exit(1);
  }
  checkSyntax(OUT_FILE);
  console.log(`[PASS] lib/client.js is in sync with ${MODULES.length} modules + styles.css`);
  process.exit(0);
}

writeFileSync(OUT_FILE, output, "utf8");
checkSyntax(OUT_FILE);

const kb = (Buffer.byteLength(output, "utf8") / 1024).toFixed(1);
const lines = output.split("\n").length - 1;
console.log(`[OK] Built lib/client.js (${lines} lines, ${kb} KB) from ${MODULES.length} modules + styles.css`);
