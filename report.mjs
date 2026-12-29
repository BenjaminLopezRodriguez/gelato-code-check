// Tells Gelato what the check found, if the workflow names an app. Only the kind of each problem, its file and its line go out.
// Whatever happens here, the check's own result stands.
const SITE = "https://www.gelato.host", MOST = 200, BYTES = 60_000;
const { INPUT_APP: app = "", GELATO_SITE: site = SITE, ACTIONS_ID_TOKEN_REQUEST_URL: ask, ACTIONS_ID_TOKEN_REQUEST_TOKEN: pass } = process.env;

// Fixed words, so nothing a server sends ends up in this log.
const WHY = {
  401: "GitHub's proof of who sent it wasn't accepted. Run it again.",
  403: "Gelato isn't watching this repository with that app ID. In Gelato, open Code check, choose Watch your code, and add the file it gives you.",
  409: "It already has this one.", 413: "It was too big.", 429: "This repository has sent too many this hour.",
};

/** Resolves to what to say about it. Never throws. */
export async function report({ event, payload, count, left, fresh, sure }) {
  if (!app.trim()) return "Nothing was sent anywhere.";
  const pr = payload.pull_request, home = payload.repository;
  // GitHub gives a fork's run no token either. This makes sure of it.
  if (event === "pull_request" && (!pr?.head?.repo?.id || pr.head.repo.id !== home?.id)) return "This pull request comes from a fork, so nothing was sent to Gelato.";
  if (["push", "workflow_dispatch"].includes(event) && process.env.GITHUB_REF !== `refs/heads/${home?.default_branch}`) return "This isn't the main branch, so nothing was sent to Gelato.";
  if (!ask || !pass) return "GitHub didn't let this run report, so nothing was sent to Gelato.";
  // Confirmed ones first, so they're what stays if there are too many.
  const all = [...fresh].sort((a, b) => b.sure - a.sure).map((x) => ({ type: x.skill, file: x.file, line: x.line, sure: x.sure })).filter((x) => x.file.length <= 300), problems = [];
  for (let room = BYTES; problems.length < MOST && problems.length < all.length; ) { room -= Buffer.byteLength(JSON.stringify(all[problems.length])) + 1; if (room < 0) break; problems.push(all[problems.length]); }
  try {
    const signal = AbortSignal.timeout(15_000), got = await fetch(`${ask}&audience=${encodeURIComponent(`${SITE}/code-check`)}`, { headers: { authorization: `Bearer ${pass}` }, signal });
    const { value } = await got.json();
    if (!got.ok || !value) throw new Error("no token");
    const r = await fetch(`${site}/api/code-check`, { method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${value}`, "content-type": "application/json" }, body: JSON.stringify({ app: app.trim(), failed: event === "pull_request" && sure > 0, count, left, more: fresh.length - problems.length, problems }) });
    if (r.ok) return "Sent to Gelato: the kind of each problem, its file and its line. No code.";
    return `Gelato didn't take the report (${Number(r.status)}). ${WHY[r.status] ? `${WHY[r.status]} ` : ""}The check's result stands.`;
  } catch { return "Gelato couldn't be reached. The check's result stands."; }
}
