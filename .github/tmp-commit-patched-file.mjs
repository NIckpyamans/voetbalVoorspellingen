import fs from "node:fs";

const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const branch = "codex/step3b-layout";
const path = "scripts/import-free-sources.js";
if (!token || !repo) throw new Error("GITHUB_TOKEN of GITHUB_REPOSITORY ontbreekt");
const api = `https://api.github.com/repos/${repo}/contents/${path}`;
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "freebuff-temp-workflow",
};
const currentRes = await fetch(`${api}?ref=${encodeURIComponent(branch)}`, { headers });
if (!currentRes.ok) throw new Error(`GET contents failed: ${currentRes.status} ${await currentRes.text()}`);
const current = await currentRes.json();
const content = fs.readFileSync(path);
const body = {
  message: "Reuse canonical clubs via aliases in upsertClub\n\n🤖 Generated with Codebuff\n\nCo-Authored-By: Codebuff <noreply@codebuff.com>",
  content: content.toString("base64"),
  sha: current.sha,
  branch,
};
const putRes = await fetch(api, {
  method: "PUT",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
if (!putRes.ok) throw new Error(`PUT contents failed: ${putRes.status} ${await putRes.text()}`);
const result = await putRes.json();
console.log(JSON.stringify({ commit: result.commit?.sha, html_url: result.commit?.html_url }, null, 2));
