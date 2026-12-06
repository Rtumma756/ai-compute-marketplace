// Deploy ComputeGrid to Vercel via the connector CLI (project is NOT Git-linked).
// Uploads large files with upload_file, inlines text files, then creates a
// production deployment with create_deployment.
// Usage: node scripts/deploy-vercel.mjs
// Deploys the static site files (index.html = landing page, app.html =
// the app itself, styles.css, app.js, lib.js,
// store.js, vercel.json) PLUS the Supabase browser adapter
// (adapters/supabase.js) and the serverless API routes (api/*.js —
// /api/config, /api/create-hold, /api/release-hold, /api/refund-hold,
// /api/stripe-webhook). Files under api/ become Vercel serverless
// functions; everything else ships as static files. Tests, docs, the
// supabase schema and this script stay in the repo and are not deployed.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEAM_ID = "team_RioNrdga3Q1JDQxnbYBPW1HM";
const PROJECT_ID = "prj_XEydb13AmePeU0DY54gadQp2Tq4S";
const VERCEL_CLI = "/opt/hatch/bin/vercel";

// Explicit allow-list: only these files ship.
const DEPLOY_FILES = [
  "index.html", "app.html", "styles.css", "app.js", "lib.js", "store.js", "vercel.json",
  "adapters/supabase.js",
  "api/_lib.js", "api/stripe-lib.js", "api/config.js",
  "api/create-hold.js", "api/release-hold.js", "api/refund-hold.js", "api/stripe-webhook.js",
];
const INLINE_LIMIT = 32 * 1024;

function callTool(name, args) {
  return new Promise((resolve, reject) => {
    execFile(
      VERCEL_CLI,
      ["call-tool", "--name", name, "--arguments-json", JSON.stringify(args)],
      { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(`${name} failed: ${stderr || err.message}`));
        try {
          const outer = JSON.parse(stdout);
          const text = outer?.content?.[0]?.text;
          resolve(text ? JSON.parse(text) : outer);
        } catch (e) {
          reject(new Error(`${name} unparsable output: ${stdout.slice(0, 500)}`));
        }
      }
    );
  });
}

console.log(`Uploading ${DEPLOY_FILES.length} files...`);
const deploymentFiles = [];
for (const rel of DEPLOY_FILES) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  if (buf.length > INLINE_LIMIT) {
    const sha = createHash("sha1").update(buf).digest("hex");
    const res = await callTool("upload_file", {
      teamId: TEAM_ID,
      xVercelDigest: sha,
      contentLength: buf.length,
      requestBody: buf.toString("base64"),
    });
    console.log(`  uploaded ${rel} (${buf.length} bytes, sha ${sha.slice(0, 8)}) ->`, JSON.stringify(res).slice(0, 200));
    deploymentFiles.push({ file: rel, sha, size: buf.length });
  } else {
    deploymentFiles.push({ file: rel, data: buf.toString("utf-8"), encoding: "utf-8" });
  }
}

console.log("Creating production deployment...");
const dep = await callTool("create_deployment", {
  teamId: TEAM_ID,
  requestBody: {
    name: "ai-compute-marketplace",
    project: PROJECT_ID,
    target: "production",
    files: deploymentFiles,
  },
});
console.log(JSON.stringify(dep, null, 2));
