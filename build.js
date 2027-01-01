/* Build step for Annotation Marks.
   The plugin is a single CommonJS file with no dependencies beyond the
   `obsidian` module that the app provides, so there is nothing to bundle:
   the build validates the source and emits main.js byte for byte. */
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "src", "main.js");
const OUT = path.join(__dirname, "main.js");

const code = fs.readFileSync(SRC, "utf8");

if (!code.includes('require("obsidian")') && !code.includes("require('obsidian')")) {
  throw new Error("src/main.js does not import the obsidian module");
}
if (!code.includes("module.exports")) {
  throw new Error("src/main.js does not export the plugin class");
}
if (/\brequire\(["'](?:fs|path|child_process|os|crypto)["']\)/.test(code)) {
  throw new Error("Node built-ins found in src/main.js; Obsidian's review disallows them off desktop");
}

const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
if (current === code) {
  console.log(`main.js is already up to date (${Buffer.byteLength(code)} bytes)`);
} else {
  fs.writeFileSync(OUT, code);
  console.log(`built main.js (${Buffer.byteLength(code)} bytes) from src/main.js`);
}
