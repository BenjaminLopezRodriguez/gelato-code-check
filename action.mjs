// Code check on GitHub. On a pull request it compares the code before and after, lists only the problems the pull request adds,
// and fails on Confirmed ones. On the main branch it lists everything and never fails.
// The code is read out of git as text. It's never run, installed or sent anywhere. Only report.mjs makes a connection.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

import { check, fits, pieces, SECRETS } from "./commands.mjs";
import { found } from "./doctor.mjs";
import { report } from "./report.mjs";
import { library } from "./skills.mjs";

class Stop extends Error {}
const { GITHUB_WORKSPACE: cwd = process.cwd(), GITHUB_EVENT_NAME: event, GITHUB_SHA: sha, GITHUB_STEP_SUMMARY: page } = process.env;
const ROOM = { files: 10_000, each: 1_000_000, all: 20_000_000 }, SHOWN = 100;
const ENV = /(^|\/)\.(env(\.[\w.-]+)?|dev\.vars)$/, SAMPLE = /(^|\/)node_modules\/|(example|sample|template)[^/]*$/i;
/** Code to check. A page's address can be called "test" or "build", so those folders only count as not code above `app` or `pages/api`. */
const reads = (p) => fits(p) || (/(^|\/)(app\/(.+\/)?route|pages\/api\/.+)\.[jt]sx?$/.test(p) && !/\.(test|spec)\./.test(p) && fits(`${/^(.*?)(?:^|\/)(?:app|pages\/api)\//.exec(p)[1]}/x.ts`));

// ---- text from the pull request is only ever shown, never obeyed

/** For GitHub's log, where a line can be an order. */
const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replaceAll("##[", "# # [");
const data = (s) => oneLine(s).replaceAll("%", "%25");
const property = (s) => String(s).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A").replaceAll(":", "%3A").replaceAll(",", "%2C").replaceAll("##[", "%23%23[");
/** For the summary page, which is Markdown and HTML. */
const shown = (s) => oneLine(s).replace(/[^\p{L}\p{N} .,/'-]/gu, (c) => `&#${c.codePointAt(0)};`).replace(/www\./gi, (w) => `${w.slice(0, 3)}&#46;`);

// ---- reading

// Never asks the network for anything that's missing.
const git = (args, input) => execFileSync("git", ["-c", `safe.directory=${cwd}`, ...args], { cwd, input, maxBuffer: 1e9, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" } });
const tryGit = (...args) => { try { return git(args).toString().trim(); } catch { return ""; } };

/** Files at a commit, by path, with their size. Links and submodules aren't files, so they're left out. */
function list(commit) {
  const out = new Map();
  for (const row of git(["ls-tree", "-r", "-z", "-l", commit]).toString().split("\0")) {
    const m = /^(100\d{3}) blob (\w+) +(\d+)\t([\s\S]+)$/.exec(row);
    if (m) out.set(m[4], { id: m[2], size: Number(m[3]) });
  }
  return out;
}
function read(all, paths) {
  const want = paths.filter((p) => all.has(p)), files = {};
  if (!want.length) return files;
  const got = git(["cat-file", "--batch"], want.map((p) => all.get(p).id).join("\n") + "\n");
  let at = 0;
  for (const p of want) { const start = got.indexOf(10, at) + 1, end = start + all.get(p).size; files[p] = got.toString("utf8", start, end); at = end + 1; }
  return files;
}
/** What changed, and which files only moved. */
function changes(before, after) {
  const parts = git(["diff-tree", "-r", "-z", "-M", "--name-status", before, after]).toString().split("\0"), touched = new Set(), was = new Map();
  for (let i = 0; i + 1 < parts.length; ) {
    const kind = parts[i++], from = parts[i++], to = /^[RC]/.test(kind) ? parts[i++] : from;
    touched.add(to);
    if (kind[0] === "R") was.set(to, from);
  }
  return { touched, was };
}

// ---- finding

const lineAt = (text, i) => text.slice(0, i).split("\n").length;
function problems(files, envs) {
  const parts = pieces(files), out = check(files).map((x) => {
    const p = parts.filter((p) => p.file === x.file && p.from <= x.line && p.to >= x.line).sort((a, b) => a.to - a.from - (b.to - b.from))[0];
    return { ...x, code: (p?.text ?? files[x.file].split("\n")[x.line - 1]).replace(/\s+/g, " ").trim() };
  });
  // `code` holds the key itself here, only to tell it from another one. It's never shown.
  const key = (file, line, what, code) => out.push({ skill: "saved-secrets", file, line, note: `There's ${what} here.`, sure: true, code });
  for (const [f, text] of Object.entries(files)) for (const [what, shape] of SECRETS) for (const m of text.matchAll(shape)) key(f, lineAt(text, m.index), what, m[0]);
  for (const [f, text] of Object.entries(envs)) text.split("\n").forEach((l, i) => { for (const what of new Set([...found(l), ...SECRETS.filter(([, s]) => l.search(s) >= 0).map(([w]) => w)])) key(f, i + 1, what, l.trim()); });
  return out;
}
/** Problems that are about one thing in the whole app, wherever it's written. */
const ONCE = new Set(["browser-keys", "open-tables", "spreading-deletes"]);
/** A changed key is a new key, and a changed access rule can be a looser one. */
const EXACT = new Set(["saved-secrets", "open-policies"]);
/** What's in `after` and wasn't in `before`. Code that moved, or was edited around an old problem, isn't new. */
function added(before, after, was = new Map()) {
  let old = [...before], left = after.filter((x) => !(ONCE.has(x.skill) && before.some((b) => b.skill === x.skill && b.note === x.note)) && !(x.skill === "saved-secrets" && before.some((b) => b.code === x.code)));
  const home = (x) => was.get(x.file) ?? x.file;
  // Closest match first, so with two alike it's the new one that's reported.
  for (const same of [(a, b) => home(a) === b.file && a.note === b.note && a.code === b.code, (a, b) => a.code === b.code, (a, b) => !EXACT.has(a.skill) && home(a) === b.file && a.note === b.note]) {
    left = left.filter((a) => { const i = old.findIndex((b) => a.skill === b.skill && same(a, b)); if (i < 0) return true; old.splice(i, 1); return false; });
  }
  return left;
}

// ---- the run

const WHOLE = ["push", "schedule", "workflow_dispatch"];
function run() {
  if (event !== "pull_request" && !WHOLE.includes(event)) throw new Stop(`This check only runs with "on: pull_request", push, schedule or workflow_dispatch. This run was started by ${event || "something else"}.`);
  if (event !== "pull_request") return whole();
  const after = tryGit("rev-parse", "--verify", "HEAD"), before = tryGit("rev-parse", "--verify", "HEAD^1"), theirs = tryGit("rev-parse", "--verify", "HEAD^2");
  if (!before || !theirs || (sha && after !== sha)) throw new Stop("Couldn't see the code from before this pull request, so nothing was checked. Use actions/checkout with fetch-depth: 2 and no ref, as in the example.");

  return compare(list(before), list(after), changes(before, after));
}
/** Everything in the code as it is, new or not. */
function whole() {
  const at = tryGit("rev-parse", "--verify", "HEAD");
  if (!at || (sha && at !== sha)) throw new Stop("Couldn't see the code, so nothing was checked. Use actions/checkout with no ref, as in the example.");
  return { ...compare(new Map(), list(at), { touched: new Set(), was: new Map() }), whole: true };
}
function compare(then, now, { touched, was }) {
  const left = [];
  // The same files on both sides, changed ones first, so a big project can't look like it has new problems.
  const paths = [...new Set([...touched, ...was.values(), ...[...now.keys(), ...then.keys()].sort()])].filter((p) => reads(p) || (ENV.test(p) && !SAMPLE.test(p))), take = [];
  let all = 0;
  for (const p of paths) {
    const size = Math.max(then.get(p)?.size ?? 0, now.get(p)?.size ?? 0);
    if (size > ROOM.each || all + size > ROOM.all || take.length >= ROOM.files) { if (now.has(p)) left.push(p); continue; }
    all += size; take.push(p);
  }
  const code = take.filter(reads), envs = take.filter((p) => !reads(p)), at = (tree) => problems(read(tree, code), read(tree, envs));
  return { fresh: added(at(then), at(now), was), count: code.filter((p) => now.has(p)).length, left, missed: left.filter((p) => touched.has(p)) };
}

function tell({ fresh, count, left, missed, whole }, sent) {
  const skills = library(), of = (name) => skills.find((s) => s.name === name), lines = ["## Code check", ""], say = (...x) => lines.push(...x), n = (c, one) => `${c} ${one}${c === 1 ? "" : "s"}`;
  const sure = fresh.filter((x) => x.sure), look = fresh.filter((x) => !x.sure);
  for (const x of [...sure, ...look]) console.log(`::${x.sure && !whole ? "error" : "warning"} file=${property(x.file)},line=${x.line},title=${property(of(x.skill).title)}::${data(`${x.note} ${x.sure ? "" : "Check that this is real first. "}${of(x.skill).fix.replace(/\s+/g, " ")}`)}`);
  for (const f of missed.slice(0, 20)) console.log(`::warning file=${property(f)},title=Not checked::This file is too big, so Code check didn't read it.`);
  say(whole ? (fresh.length ? `${n(fresh.length, "problem")} in the code. This run lists them and never fails.` : left.length ? "Some files were too big to check. Nothing was found in the rest." : "Nothing that Code check looks for.") : fresh.length ? `This pull request adds ${n(fresh.length, "problem")}.` : missed.length ? "Some files changed here were too big to check. Nothing was found in the rest." : "This pull request adds no problems that Code check looks for.", "");
  for (const [some, title, about] of [[sure, "Confirmed", whole ? "These fail a pull request that adds them." : "These fail the check."], [look, "Worth a look", "Plain checks can be wrong about these, so they don't fail the check."]]) {
    if (!some.length) continue;
    say(`### ${title}`, "", about, "");
    for (const skill of new Set(some.map((x) => x.skill))) {
      const same = some.filter((x) => x.skill === skill);
      say(`**${of(skill).title}**`, "", ...same.slice(0, SHOWN).map((x) => `- ${shown(x.file)}, line ${x.line}: ${shown(x.note)}`), ...(same.length > SHOWN ? [`- and ${same.length - SHOWN} more`] : []), "", `Fix: ${of(skill).fix}`, "");
    }
  }
  if (left.length) say(`${n(left.length, "file")} didn't fit, so ${left.length === 1 ? "it wasn't" : "they weren't"} checked.${missed.length ? ` Changed here: ${missed.slice(0, 20).map(shown).join(", ")}${missed.length > 20 ? ` and ${missed.length - 20} more` : ""}.` : ""}`, "");
  say(`Read ${n(count, "file")} on GitHub's computer. ${sent}${whole ? "" : " Problems that were already there aren't listed."} This can miss things, and it isn't a full review.`);
  console.log(`Code check: ${sure.length} confirmed, ${look.length} worth a look, in ${n(count, "file")}. ${sent}`);
  if (page) appendFileSync(page, `${lines.join("\n")}\n`);
  if (sure.length && !whole) process.exitCode = 1;
}

const payload = () => { try { return JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")); } catch { return {}; } };
try {
  const r = run();
  tell(r, await report({ ...r, left: r.left.length, event, payload: payload(), sure: r.fresh.filter((x) => x.sure).length }));
} catch (e) {
  // It says so and fails. Passing without having looked would be worse.
  console.log(`::error title=Code check didn't run::${data(e instanceof Stop ? e.message : `Something went wrong (${e?.code ?? e?.name ?? "unknown"}), so nothing was checked.`)}`);
  process.exitCode = 1;
}
