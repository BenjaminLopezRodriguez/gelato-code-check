// Looks for ways an agent on this computer could reach the database without Gelato. Reports places, never values.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { gather, placed, resets, SECRETS } from "./commands.mjs";

const URLS = /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?):\/\/([^:@/\s"'`]+):([^@\s"'`]+)@([^:/\s"'`?]+)/g;
const KEYS = /\b(NEON_API_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD|PGPASSWORD|VERCEL_TOKEN|RAILWAY_TOKEN|RAILWAY_API_TOKEN|AWS_SECRET_ACCESS_KEY)\s*[=:]\s*["']?[^\s"'$<]{6,}/g;
/** What's in some text, in words that never include the value. Gelato's own limited login, local databases and addresses still to be filled in are fine. */
export function found(text) {
  const out = new Set();
  for (const [, user, pass, host] of text.matchAll(URLS)) if (!user.startsWith("gelato_") && !/^(\$|<|localhost|127\.|0\.0\.0\.0|\[?::1|(?:db|postgres|mysql|mariadb|mongo|mongodb)$|host\.docker)/.test(host) && !/^(\$|<|\*|pass(?:word)?$|pwd$|secret$|your|x{3}|change)/i.test(pass)) out.add("a database login");
  if (/\bprisma\+postgres:\/\/(?!localhost)[^\s"'`]*api_key=\w{6,}/.test(text)) out.add("a database login");
  for (const [, name] of text.matchAll(KEYS)) out.add(name);
  // A login kept in parts. One for this computer is fine. Any address counts, since a commented one can come first.
  const parts = [...text.matchAll(/\b((?:DB|DATABASE|POSTGRES|MYSQL|MONGO)_PASS(?:WORD)?)[ \t]*[=:][ \t]*["']?(?!\$|<|pass|pwd|secret|your|change|postgres|root|x{3})[^\s"'#]{6,}/gi)], hosts = [...text.matchAll(/\b(?:DB|DATABASE|POSTGRES|MYSQL|MONGO)_HOST(?:NAME)?[ \t]*[=:][ \t]*["']?([^\s"'#]+)/gi)];
  if (hosts.some(([, host]) => !/^(\$|<|localhost|127\.|0\.0\.0\.0|\[?::1|host\.docker|your|process\.|env\.|(?:db|postgres|mysql|mariadb|mongo)\b[^.]*$)/i.test(host))) for (const [, name] of parts) out.add(name.toUpperCase());
  return [...out];
}
const read = (p) => { try { return statSync(p).size < 5_000_000 ? readFileSync(p, "utf8") : ""; } catch { return ""; } };

function* envFiles(dir, depth = 0) {
  let all = [];
  try { all = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const f of all) {
    if (f.isFile() && /^\.(env|dev\.vars)/.test(f.name)) yield join(dir, f.name);
    else if (f.isDirectory() && depth < 4 && !/^(node_modules|\.git|\.next.*|dist|build|\.venv|venv)$/.test(f.name)) yield* envFiles(join(dir, f.name), depth + 1);
  }
}
function history(cwd, look = found, near = "(postgres(ql)?|mysql|mariadb|mongodb([+]srv)?)://|(NEON|SUPABASE|VERCEL|RAILWAY)_[A-Z_]*(KEY|TOKEN)|AWS_SECRET_ACCESS_KEY|PGPASSWORD|(DB|DATABASE|POSTGRES|MYSQL|MONGO|db|database|postgres|mysql|mongo)_(PASS|pass)") {
  const out = new Map();
  try {
    let commit = "", file = "", top = false, added = [];
    // A login can be spread over lines, so each file's new lines are read together.
    const done = () => { if (added.length) for (const w of look(added.join("\n"))) out.set(`${file}${w}`, { where: `git history, ${file} (commit ${commit})`, what: w }); added = []; };
    const text = execFileSync("git", ["log", "--all", "-p", "--unified=0", "--no-color", "--no-ext-diff", "--no-textconv", "--format=commit %h", "-G", near], { cwd, maxBuffer: 200_000_000, stdio: ["ignore", "pipe", "ignore"] }).toString();
    for (const line of text.split("\n")) {
      if (line.startsWith("commit ")) { done(); commit = line.slice(7); }
      else if (line.startsWith("diff --git ")) { done(); top = true; }
      else if (line.startsWith("@@")) top = false;
      else if (top) { if (line.startsWith("+++ ")) file = line.slice(6); } // under the top, "++ " is a line of theirs
      else if (line.startsWith("+")) added.push(line.slice(1));
    }
    done();
  } catch { return []; } // not a git folder
  return [...out.values()];
}

/** Keys typed into the code, now or in an old commit. Places and kinds, never values. */
export function savedSecrets(cwd) {
  const kinds = (text) => SECRETS.filter(([, shape]) => text.search(shape) >= 0).map(([what]) => what), now = [];
  for (const [f, text] of Object.entries(gather(cwd).files)) text.split("\n").forEach((l, i) => { for (const what of kinds(l)) now.push({ where: `${f}:${i + 1}`, what }); });
  const old = history(cwd, kinds, "sk_live_|rk_live_|whsec_|sk-[A-Za-z0-9]|sbp_|sb_secret_|npg_|napi_|gh[pousr]_|github_pat_|AKIA|PRIVATE KEY|(postgres(ql)?|mysql|mariadb|mongodb([+]srv)?)://");
  return [...now, ...old.filter((h) => !now.some((n) => h.where.startsWith(`git history, ${n.where.replace(/:\d+$/, "")} `) && n.what === h.what))];
}

/** `own` marks what's on this computer rather than in the app. */
export function doctor({ cwd, home, env }) {
  const out = [], add = (where, what, fix) => out.push({ where, what, fix, own: !where.startsWith("git history") });
  const MOVE = "Move it to your host's settings, use a separate development database here, then replace it: an agent may have seen it.";
  for (const f of envFiles(cwd)) for (const w of found(read(f))) add(relative(cwd, f), w, MOVE);
  for (const w of found(Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n"))) add("your shell's variables", w, "Don't remove it yet: a deploy may use it. Find out what does, then run your agent from a shell that doesn't have it.");
  for (const h of history(cwd)) add(h.where, h.what, "Replace it. Deleting the file doesn't take it out of history.");
  const near = (p) => (p.startsWith(join(cwd, "/")) ? relative(cwd, p) : `~${p.slice(home.length)}`);
  for (const p of [join(cwd, ".mcp.json"), join(cwd, ".cursor/mcp.json"), join(cwd, ".vscode/mcp.json"), join(home, ".claude.json"), join(home, ".cursor/mcp.json"), join(home, ".codex/config.toml"), join(home, "Library/Application Support/Claude/claude_desktop_config.json")]) {
    const text = read(p);
    if (/mcp\.neon\.tech|mcp-server-neon|mcp\.supabase\.com|mcp-server-supabase|server-postgres|postgres-mcp/i.test(text)) add(near(p), "a connection that lets an agent use a database directly", "Remove it, or make it read only and signed in to a different account.");
    for (const w of found(text)) add(near(p), w, "Find out what uses it, then move it somewhere your agent can't read.");
  }
  for (const [p, what] of [[".config/neonctl/credentials.json", "Neon"], [".config/neon/credentials.json", "Neon"], [".supabase/access-token", "Supabase"], ["Library/Application Support/com.vercel.cli/auth.json", "Vercel"], [".local/share/com.vercel.cli/auth.json", "Vercel"], [".railway/config.json", "Railway"], [".pgpass", "Postgres"]]) {
    if (existsSync(join(home, p))) add(`~/${p}`, `a saved ${what} login`, `Sign out of ${what} on this computer, or run your agent as a different user.`);
  }
  return out;
}

const DIRECT = /database|NEON|Neon|SUPABASE|Supabase|PASS|RAILWAY|Railway|Postgres/, once = (list) => list.filter((x, i) => list.findIndex((y) => y.where === x.where && y.what === x.what) === i);
/** For their coding agent: the same question, so the biggest danger isn't left out of what they paste. */
export function wipePrompt(list) {
  const at = [...new Set(list.filter((x) => DIRECT.test(x.what) && !/^~|shell/.test(x.where)).map((x) => placed(x.where)))];
  return at.length ? `First, without showing me any values, tell me whether the database login in ${at.slice(0, 5).join(", ")} is for the live database my customers use. If it is, explain how to move it to my host's settings and set up another database for development. Don't change it yourself.` : "";
}
/** The first thing an owner wants to know, from what `doctor` and `savedSecrets` found. Resets are the commonest way people say an agent emptied their database, so those scripts are named. */
export function couldWipe(list, files) {
  const ask = "Could an agent wipe a live database from this folder?", all = once(list), ways = all.filter((x) => DIRECT.test(x.what)), maybe = all.filter((x) => /VERCEL|Vercel|AWS/.test(x.what)), scripts = [...new Set(resets(files))];
  const show = (some) => some.slice(0, 5).map((x) => `  ${x.where}: ${x.what}`).join("\n") + (some.length > 5 ? `\n  and ${some.length - 5} more, below` : "");
  if (!ways.length && maybe.length) return `${ask} Maybe. No database login turned up, but these open the place an app runs, and one may be kept there.\n${show(maybe)}`;
  if (!ways.length) return `${ask} No login for one turned up. This only looks in the usual places.`;
  return `${ask} It looks possible.\n${show(ways)}${scripts.length ? `\n  ${scripts[0]} can empty whichever database it's pointed at` : ""}\n  Gelato can't tell whether that's the database your customers use. Find out first: if it is, fix this before anything else.`;
}
