// What Checkup can do with an app's code: read it, never change it. This one file runs on the owner's computer, and again in a
// sandbox with no internet, where the only things the model can run are the names in `commands`. It needs nothing but Node.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const CODE = /\.(tsx?|jsx?|mjs|cjs|sql|prisma|vue|svelte)$|(^|\/)(package|vercel)\.json$/;
const SKIP = /(^|\/)(node_modules|\.git|\.next[^/]*|dist|build|out|coverage|vendor|public|generated|__tests__|tests?|e2e)(\/|$)|\.(min\.js|d\.ts)$|\.(test|spec|stories)\./;
export const MOST = { files: 1500, each: 200_000, all: 3_000_000 };

/** Whether a file is code worth reading, by its path. */
export const fits = (path) => CODE.test(path) && !SKIP.test(path);

/** The code files in a folder, by path. Links are never followed. `left` counts what didn't fit. */
export function gather(dir) {
  const files = {};
  let all = 0, left = 0;
  const walk = (at) => {
    for (const f of readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(at, f.name), path = relative(dir, full).split(sep).join("/");
      if (SKIP.test(path)) continue;
      if (f.isDirectory()) { try { walk(full); } catch { left++; } continue; }
      if (!f.isFile() || !CODE.test(path)) continue;
      const size = statSync(full).size;
      if (size > MOST.each || all + size > MOST.all || Object.keys(files).length >= MOST.files) { left++; continue; }
      all += size;
      files[path] = readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return { files, left };
}

/** Shapes of real keys. The name is what people are told; the value never is. */
export const SECRETS = [
  ["a Stripe key", /\b(?:[sr]k_live|whsec)_[A-Za-z0-9]{8,}/g], ["an AI provider key", /\bsk-[A-Za-z0-9_-]{20,}/g], ["a Supabase secret key", /\bsb(?:p|_secret)_[A-Za-z0-9_-]{16,}/g],
  ["a Neon password or key", /\b(?:npg_[A-Za-z0-9]{8,}|napi_[a-z0-9]{20,})/g], ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/g], ["an AWS key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g], ["a database login", /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?):\/\/(?!gelato_)[^:\s/"'`]+:(?!password@|\$|<|\*)[^@\s"'`]{6,}@(?!localhost|127\.)[^\s"'`]+/g],
];
const blank = (s) => `[removed]${"\n".repeat(s.split("\n").length - 1)}`; // line numbers stay right
/** Takes out keys, anything that looks like a password, and rows typed into SQL files. */
export function clean(text) {
  for (const [, shape] of SECRETS) text = text.replace(shape, blank);
  return text
    .replace(/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, blank)
    .replace(/(\w*(?:key|secret|token|passw|pwd|credential)\w*["'`]?\s*[:=]\s*["'`])([^"'`\s]{12,})(?=["'`])/gi, "$1[removed]")
    .replace(/\binsert\s+into\s+[\w."]+[^;]*?\bvalues\b([^;]*)/gi, (all, rows) => all.slice(0, all.length - rows.length) + blank(rows))
    .replace(/\bcopy\s+[\w."]+[^;]*\bfrom\s+stdin[^;]*;([\s\S]*?)\n\\\./gi, (all, rows) => all.replace(rows, () => blank(rows)));
}

// ---- pieces: the app, cut where it naturally divides

const lineAt = (text, i) => text.slice(0, i).split("\n").length;
const every = (text, shape) => [...text.matchAll(shape)];
const bare = (name) => name.replaceAll('"', "").toLowerCase();
const inPublic = (name) => (bare(name).includes(".") ? bare(name) : `public.${bare(name)}`);
const plain = (name) => bare(name).replace(/^public\./, "");
const sqlOf = (text) => text.replace(/--[^\n]*/g, (s) => " ".repeat(s.length)).replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
/** Code with its comments blanked out, so "add auth later" isn't taken for a check. Text in quotes stays. `/*` inside a pattern like /\/*$/ isn't a comment. */
const PATTERN = /(?<=(?:[=(,:[!&|?{};]|\breturn|=>)[ \t]{0,8})\/(?![*/])(?:\\[^\n]|\[(?:\\[^\n]|[^\]\\\n])*\]|[^/\\[\n])+\//.source;
const QUOTED = /"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?/.source, TICKED = /`(?:\\[\s\S]|[^`\\])*`?/.source, NOTED = /(?<![\\[])\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*/.source;
const WITH = new RegExp([PATTERN, QUOTED, TICKED, NOTED].join("|"), "g"), WITHOUT = new RegExp([PATTERN, QUOTED, NOTED].join("|"), "g");
const spaces = (s) => s.replace(/[^\n]/g, " "), isNote = (s) => /^\/[/*]/.test(s), shut = (s) => s.length > 1 && s.endsWith(s[0]);
/** A lone ' or " is an apostrophe in some text, so a comment after it on that line still goes. */
const plainPart = (s) => (isNote(s) ? spaces(s) : /^["']/.test(s) && !shut(s) ? s.replace(/(?<!:)\/\/.*$|\/\*.*?\*\//g, spaces) : s);
const codeOf = (text) => text.replace(WITH, (s) => (s[0] === "`" && !shut(s) ? s[0] + s.slice(1).replace(WITHOUT, plainPart) : plainPart(s)));
const coded = (files) => Object.fromEntries(Object.entries(files).map(([f, t]) => [f, /\.(sql|prisma|json)$/.test(f) ? t : codeOf(t)]));
/** From an opening bracket to the one that closes it. */
function body(text, from) {
  for (let i = from, depth = 0; i < text.length; i++) { if (text[i] === "(" || text[i] === "{") depth++; else if ((text[i] === ")" || text[i] === "}") && !--depth) return text.slice(from, i + 1); }
  return text.slice(from);
}

/** Every route, server action, table and access rule, with where it starts and ends. */
export function pieces(files) {
  const out = [];
  // A path is the app's own text, and ends up in what an agent reads. One with spaces could be a sentence.
  const path = (s) => (/^[\w./:*[\](){}$?+@~-]{1,200}$/.test(s) ? s : "(an unusual path)");
  const add = (kind, name, file, text, start, end) => out.push({ kind, name, file, from: lineAt(text, start), to: lineAt(text, end), text: text.slice(start, end) });
  // Drizzle's table creators have a name of the app's choosing, often createTable.
  const makers = new Set(Object.values(files).flatMap((t) => every(t, /\bconst\s+(\w+)\s*=\s*(?:pg|mysql|sqlite)TableCreator\(/g).map((m) => m[1])));
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith(".sql")) {
      const sql = sqlOf(text);
      for (const m of every(sql, /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)\s*(?=\()/gi)) add("table", inPublic(m[1]), file, sql, m.index, m.index + m[0].length + body(sql, m.index + m[0].length).length);
      for (const m of every(sql, /\bcreate\s+policy\s+("[^"]+"|\w+)\s+on\s+([\w."]+)[^;]*;?/gi)) add("policy", `${m[1].replaceAll('"', "")} on ${inPublic(m[2])}`, file, sql, m.index, m.index + m[0].length);
      continue;
    }
    if (file.endsWith(".prisma")) { for (const m of every(text, /^model\s+(\w+)\s*(?=\{)/gm)) add("table", m[1], file, text, m.index, m.index + m[0].length + body(text, m.index + m[0].length).length); continue; }
    if (file.endsWith(".json")) continue;
    for (const m of every(text, /\b(?:export\s+)?const\s+\w+\s*=\s*(?:pg|mysql|sqlite)Table\(\s*["'`](\w+)["'`]/g)) { const at = text.indexOf("(", m.index); add("table", m[1], file, text, m.index, at + body(text, at).length); }
    if (makers.size) for (const m of every(text, /\bconst\s+\w+\s*=\s*(\w+)\(\s*["'`](\w+)["'`]/g)) if (makers.has(m[1])) { const at = text.indexOf("(", m.index); add("table", m[2], file, text, m.index, at + body(text, at).length); }
    const route = /(?:^|\/)app\/(.*?)\/?route\.[jt]sx?$/.exec(file), api = /(?:^|\/)pages\/(api\/.*)\.[jt]sx?$/.exec(file), actions = /^\s*["']use server["']/.test(text);
    const starts = route ? every(text, /\bexport\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g).map((m) => ["route", `${m[1]} ${path(`/${route[1]}`)}`, m.index])
      : api ? [["route", path(`/${api[1]}`), 0]]
      : actions ? every(text, /\bexport\s+(?:async\s+)?(?:function|const)\s+(\w+)/g).map((m) => ["action", m[1], m.index])
      : /trpc/i.test(text) && /\brouter\(|createTRPCRouter\(/i.test(text) ? every(text, /\n[ \t]+(\w+):\s*(?:\w+\.)?\w*[pP]rocedure\b/g).map((m) => ["trpc", m[1], m.index + m[0].indexOf(m[1])])
      : every(text, /\b(?:app|router|server)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g).map((m) => ["route", `${m[1].toUpperCase()} ${path(m[2])}`, m.index]);
    starts.forEach(([kind, name, at], i) => add(kind, name, file, text, at, starts[i + 1]?.[2] ?? text.length));
  }
  return out;
}

export function stackOf(files) {
  const deps = Object.entries(files).filter(([f]) => /(^|\/)package\.json$/.test(f)).map(([, t]) => t).join("\n"), has = (x) => deps.includes(`"${x}`), paths = Object.keys(files);
  return [
    has("next\"") && "next", (has("@supabase/") || paths.some((f) => /(^|\/)supabase\//.test(f))) && "supabase", has("@neondatabase/") && "neon", (has("@prisma/") || paths.some((f) => f.endsWith(".prisma"))) && "prisma",
    has("drizzle-orm") && "drizzle", has("stripe\"") && "stripe", has("@clerk/") && "clerk", (has("next-auth") || has("better-auth")) && "auth", has("express\"") && "express", has("vite\"") && "vite",
  ].filter(Boolean);
}

// ---- the checks plain code can make. `sure` means the code alone proves it. The rest need a closer look.

const GUARD = /auth(?!ors?\b)|getUser|session(?!s)|currentUser|require(User|Admin)|verif|protect|jwt|isAdmin|secret|signature|constructEvent|token/i;
const OWNER = /user_?id|owner|org_?id|tenant|team_?id|account_?id|admin|staff|role|email/i;
const KEPT = /(^|_)(orders?|invoices?|payments?|bookings?|appointments?|customers?|purchases?)$/i;

/** Helpers in a file that check who's asking, directly or by calling another that does. */
const known = new Map(); // for the check under way: the same helpers are asked about for every route
const once = (key, work) => { if (!known.has(key)) known.set(key, work()); return known.get(key); };
/** Asks a function of theirs who it is, and turns people away with a 401 or 403 if the answer is empty. The names can be anything. */
const turnsAway = (text) => [...text.matchAll(/\bconst\s+(\w+)\s*=\s*(?:await\s+)?\w+\(/g)].some(([, who]) => new RegExp(`\\bif\\s*\\(\\s*!\\s*${who}\\b[^{};]*\\)\\s*\\{?\\s*(?:return|throw)\\b(?:(?!\\b(?:if|return|throw)\\b)[^;])*?(?:\\bstatus:\\s*40[13]\\b|\\b(?:unauthorized|forbidden)\\(\\))`).test(text));
const guards = (text) => once(`guards ${text}`, () => guardsIn(text));
function guardsIn(text) {
  const starts = every(text, /(?:^|\n)(?:export\s+)?(?:async\s+)?(?:function|const)\s+(\w+)/g), out = new Set();
  const parts = starts.map((m, i) => [m[1], text.slice(m.index + m[0].length, starts[i + 1]?.index ?? text.length)]);
  for (let size = -1; size !== out.size;) { size = out.size; for (const [name, part] of parts) if (/\b(?:owner|currentOwner)\(/.test(part) || GUARD.test(part) || calls(part, out)) out.add(name); }
  return out;
}
const TURNS_AWAY = /\bthrow\b|\bredirect\(|\bnotFound\(|\b40[134]\b|return\s+(?:null|false|undefined|;)|return;/;
// A person's ID compared with something, or used to pick the record. Only handing back who is signed in says nothing about the record.
const ID = "(?:user\\??\\.id|user_?id|owner\\w*)\\b", NOTHING = "(?!\\s*(?:null|undefined|[\"'`]))";
const WHOSE = new RegExp(`${ID}\\s*[!=]==?${NOTHING}|[!=]==?\\s*[\\w.?!]*${ID}|\\beq\\([^;]*?${ID}|\\bwhere:\\s*\\{[^{}]*${ID}`, "i");
/** Helpers a file gets from the app's other files that check who's asking, and turn people away. `whose` asks for a check of whose record it is. */
const borrowed = (files, file, whose = false) => once(`borrowed ${whose} ${file}`, () => borrowedIn(files, file, whose));
function borrowedIn(files, file, whose) {
  const out = new Set();
  for (const m of every(files[file], /\bimport\s*\{([^}]*)\}\s*from\s*["']((?:\.{1,2}|[~@])\/[^"']+)["']/g)) {
    const up = m[2].startsWith(".") ? join(file, "..", m[2]).split(sep).join("/") : m[2].slice(2), at = up.replace(/\.[cm]?[jt]sx?$/, "");
    const home = Object.keys(files).find((f) => { const path = f.replace(/(\/index)?\.[cm]?[jt]sx?$/, ""); return path === at || (!m[2].startsWith(".") && path.endsWith(`/${at}`)); });
    if (!home) continue;
    const text = files[home], starts = every(text, /(?:^|\n)(?:export\s+)?(?:async\s+)?(?:function|const)\s+(\w+)/g), safe = guards(text);
    for (const [name, as] of m[1].split(",").map((x) => x.replace(/^\s*type\s+/, "").trim().split(/\s+as\s+/))) {
      const i = starts.findIndex((s) => s[1] === name), part = i < 0 ? "" : text.slice(starts[i].index, starts[i + 1]?.index ?? text.length);
      if (safe.has(name) && TURNS_AWAY.test(part) && (!whose || WHOSE.test(part))) out.add(as ?? name);
    }
  }
  return out;
}
const calls = (text, names) => every(text, /\b(\w+)\(/g).some((m) => names.has(m[1]));

/** How much was recognized. Drizzle and Prisma apps have each table twice: in the code, and in the SQL made from it. */
export function recognized(files) {
  const all = pieces(coded(files)), tables = all.filter((p) => p.kind === "table"), inSql = tables.filter((p) => p.file.endsWith(".sql")).length;
  return { routes: all.filter((p) => ["route", "action", "trpc"].includes(p.kind)).length, tables: Math.max(inSql, tables.length - inSql) };
}
/** A place to put in what an agent reads. A file's name could be made to read like an instruction. */
export const placed = (where) => (/^(?:git history, )?[\p{L}\p{N}_./()[\]@:+~-]{1,200}(?: \(commit \w+\))?$/u.test(where) ? where : "a file with an unusual name (the owner can see it in the results)");
/** Something to paste to the owner's own coding agent. */
export const fixPrompt = (list) => `Fix these problems, one at a time. Read the code around each first, keep everything else working, and show me each change before you make it.\n${list.map((x, i) => `${i + 1}. ${placed(x.where)}: ${x.sure ? "" : "Check that this is real first: "}${x.why} ${x.fix}`).join("\n")}`;

// Commands that change a database and agree to losing data, and the scripts that run without anyone typing them.
const FORCED = /drizzle-kit\s+push\b[^&|;]*--force\b|prisma\s+db\s+push\b[^&|;]*--(?:accept-data-loss|force-reset)\b|prisma\s+migrate\s+reset\b|supabase\s+db\s+reset\b/;
const BY_ITSELF = /^(?:pre|post)?(?:build|deploy|start|install|prepare|release|vercel-build|heroku-postbuild)$/;
const scriptsOf = (text) => { let all; try { all = JSON.parse(text); } catch { return {}; } const own = Object.entries(all?.scripts ?? {}).filter(([, s]) => typeof s === "string"); return Object.fromEntries(typeof all?.buildCommand === "string" ? [...own, ["build", all.buildCommand]] : own); };
const nameIn = (text) => { try { const n = JSON.parse(text)?.name; return typeof n === "string" ? n : undefined; } catch { return undefined; } };
const ASIDE = /^(?:--filter|-F|--workspace|--prefix|-C|--cwd|--dir)$/, EVERYWHERE = /^(?:-r|--recursive|--workspaces|-ws)$/;
/** The scripts one command starts, and in which package. Options that name a package or a folder say where. */
function started(command) {
  const [tool, ...words] = command.trim().split(/\s+/).slice(Math.max(0, command.trim().split(/\s+/).findIndex((w) => /^(?:npm|pnpm|yarn|bun|run-s|run-p|npm-run-all|turbo)$/.test(w))));
  if (!/^(?:npm|pnpm|yarn|bun|run-s|run-p|npm-run-all|turbo)$/.test(tool ?? "")) return { names: [] };
  const many = /^(?:run-|npm-run|turbo)/.test(tool), names = []; let where, all = tool === "turbo";
  for (let i = 0; i < words.length && words[i] !== "--"; i++) {
    const w = words[i], set = /^(--(?:filter|workspace|prefix|cwd|dir))=(.+)$/.exec(w);
    if (set) where = set[2];
    else if (ASIDE.test(w) || (w === "-w" && tool === "npm")) where = words[++i];
    else if (w === "workspace" && !names.length) where = words[++i];
    else if (EVERYWHERE.test(w)) all = true;
    else if (!w.startsWith("-") && !(/^run(?:-script)?$/.test(w) && !names.length)) { if (many || !names.length) names.push(w); }
  }
  return { names, where: where?.replace(/^["']|["']$/g, "").replace(/^\.{3}\^?|\^?\.{3}$/g, "").replace(/^\.\//, ""), all };
}
/** The script that forces a change to the database, if one runs by itself, directly or through another script. `packages` holds the scripts of all the app's packages. */
function forced(text, packages, file) {
  const own = scriptsOf(text), beside = packages.find((p) => file === `${p.home && `${p.home}/`}vercel.json`)?.scripts;
  for (const first of Object.keys(own).filter((n) => BY_ITSELF.test(n))) {
    const seen = new Set(), go = [[own[first], beside ?? own]];
    for (const [s, home] of go) {
      if (FORCED.test(s)) return first;
      // A quote only cuts at its edge, as in: concurrently "npm run a" "npm run b"
      for (const command of s.split(/[;&|()]+|(?:^|\s)["']|["'](?=\s|$)/)) {
        const { names, where, all } = started(command), at = where && packages.filter((p) => p.name === where || p.home === where || p.home.endsWith(`/${where}`));
        const from = at?.length ? at.map((p) => p.scripts) : all || where ? packages.map((p) => p.scripts) : [home];
        for (const n of names) for (const x of from) if (Object.hasOwn(x, n) && !seen.has(x[n])) { seen.add(x[n]); go.push([x[n], x]); }
      }
    }
  }
}
/** Scripts that empty or reset a database when someone, or an agent, runs them: a tool's own command, or a file of theirs that does it. */
export function resets(files) {
  const wipes = (text, path) => /\bdrop\s+(?:table|schema|database)\b|\btruncate\s+table\b|["'`]\s*truncate\s+["\w]+\s*["'`;,]/i.test(path.endsWith(".sql") ? sqlOf(text) : codeOf(text)) || !!emptied(codeOf(text), ["drizzle"]);
  return Object.entries(files).filter(([f]) => /(^|\/)package\.json$/.test(f)).flatMap(([f, t]) => {
    let scripts; try { scripts = Object.entries(JSON.parse(t).scripts ?? {}); } catch { return []; }
    const home = f.slice(0, -"package.json".length), theirs = (s) => s.split(/[\s"'=]+/).map((x) => home + x.replace(/^\.\//, "")).some((x) => Object.hasOwn(files, x) && wipes(files[x], x));
    return scripts.filter(([n, s]) => typeof s === "string" && /^[\w:.-]+$/.test(n) && (FORCED.test(s) || theirs(s))).map(([n]) => `"npm run ${n}"${home ? ` in ${placed(home.slice(0, -1))}` : ""}`);
  });
}
/** The table a piece of code empties, if it deletes with no filter. */
function emptied(text, stack) {
  const raw = /\bdelete\s+from\s+([\w."]+)\s*(?=[;`"'](?!\s*\+)|$)|(?:\btruncate\s+table|(?:sql|raw|query|execute|unsafe)["'`(\s]{1,60}truncate(?:\s+table)?)\s+([\w."]+)/i.exec(text), prisma = /\.(\w+)\.deleteMany\(\s*(?:\{\s*\}\s*)?\)/.exec(text);
  if (raw || prisma) return plain(raw?.[1] ?? raw?.[2] ?? prisma[1]);
  if (stack.includes("drizzle")) for (const m of every(text, /\b(?:db|tx|trx|database)\s*\.delete\(\s*(?:\w+\.)?(\w+)\s*\)/g)) if (!/^[\s\S]*?\.where\(/.test(text.slice(m.index + m[0].length, m.index + 2000).split(/;|\n\s*\n(?!\s*\.)|\.delete\(|\n\s*(?:const|let|return|await|if|for)\b/)[0])) return m[1];
}

export function check(given) {
  known.clear();
  const files = coded(given), scripts = Object.entries(given).filter(([f]) => /(^|\/)package\.json$/.test(f)).map(([f, x]) => ({ home: f.slice(0, -"package.json".length).replace(/\/$/, ""), name: nameIn(x), scripts: scriptsOf(x) }));
  const all = pieces(files), stack = stackOf(files), out = [], add = (skill, file, line, note, sure = false, table = undefined) => out.push({ skill, file, line, note, sure, ...(table && { table }) });
  const sql = Object.keys(files).filter((f) => f.endsWith(".sql")).sort().map((f) => ({ f, text: sqlOf(files[f]) })), allSql = sql.map((x) => x.text).join("\n");

  if (stack.includes("supabase")) {
    const on = new Set(), off = new Set(); // the last word counts
    for (const [, t, how] of every(allSql, /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."]+)\s+(enable|disable)\s+row\s+level\s+security/gi)) { const [to, from] = /^e/i.test(how) ? [on, off] : [off, on]; to.add(inPublic(t)); from.delete(inPublic(t)); }
    const gone = new Set(every(allSql, /\bdrop\s+table\s+(?:if\s+exists\s+)?([\w."]+)/gi).map((m) => inPublic(m[1]))), loop = /%I[^;]*enable\s+row\s+level\s+security/i.test(allSql);
    const told = new Set();
    for (const t of all) if (t.kind === "table" && t.file.endsWith(".sql") && t.name.startsWith("public.") && !on.has(t.name) && !gone.has(t.name) && !told.has(t.name) && told.add(t.name)) add("open-tables", t.file, t.from, `Row level security is ${off.has(t.name) ? "turned off" : "never turned on"} for ${plain(t.name)}.`, !loop || off.has(t.name));
    const drops = sql.flatMap(({ text }, n) => every(text, /\bdrop\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|\w+)\s+on\s+([\w."]+)/gi).map((m) => ({ key: `${m[1].replaceAll('"', "")} on ${inPublic(m[2])}`, n, line: lineAt(text, m.index) })));
    for (const p of all) {
      if (p.kind !== "policy" || !/\b(using|check)\s*\(\s*true\s*\)/i.test(p.text) || /\bto\s+service_role\b/i.test(p.text)) continue;
      const n = sql.findIndex((x) => x.f === p.file);
      if (drops.some((d) => d.key === p.name && (d.n > n || (d.n === n && d.line > p.from)))) continue;
      const reads = /\bfor\s+select\b/i.test(p.text), table = plain(p.name.split(" on ").at(-1));
      add("open-policies", p.file, p.from, reads ? `Everyone can read ${table}. That's fine only if it's meant to be public.` : `The rule on ${table} lets everyone through, for more than reading.`, !reads);
    }
  }
  const names = new Set();
  for (const [f, text] of Object.entries(files)) for (const m of every(text, /\b(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP)_\w*(?:SERVICE_ROLE|SECRET|PRIVATE_KEY|DATABASE_URL|PASSWORD|(?:OPENAI|ANTHROPIC|DEEPSEEK|GEMINI|RESEND)_\w*KEY)\w*/g)) {
    if (names.has(m[0])) continue;
    names.add(m[0]); add("browser-keys", f, lineAt(text, m.index), `${m[0]} is built into the web page, where anyone can read it.`, true);
  }
  for (const [f, text] of Object.entries(files)) if (f.endsWith(".json")) { const name = forced(text, scripts, f); if (name) add("data-wipes", f, lineAt(text, Math.max(0, text.search(FORCED))), `This runs by itself on ${/start/.test(name) ? "start" : "build or deploy"}, changes the database, and agrees to losing data.`, true); }
  for (const p of all) {
    if (["route", "action", "trpc"].includes(p.kind)) { const table = emptied(p.text, stack); if (table) add("data-wipes", p.file, p.from, `${p.name} deletes every row in ${table}.`); }
    if (p.kind === "trpc") {
      // Any procedure of their own is taken as a check. The plain ones let everyone in.
      const open = /^\w+:\s*(?:\w+\.)?(?:public|base)?procedure\b/i.test(p.text), who = /\bctx\.(?:session|user|auth)|\buser_?id\b/i.test(p.text), called = calls(p.text, guards(files[p.file])) || calls(p.text, borrowed(files, p.file, true));
      if (open && !who && !called && /\.(delete|deleteMany|update|updateMany)\(/.test(p.text)) add("open-routes", p.file, p.from, `Strangers may be able to use ${p.name}. It doesn't seem to check who is asking.`);
      else if (/^\w+:\s*protected/i.test(p.text) && !who && !called && /\beq\(\s*\w+\.id\s*,\s*input\b|where:\s*\{\s*id\s*:\s*input\b/.test(p.text)) add("swapped-ids", p.file, p.from, `${p.name} looks a record up by its ID, and doesn't seem to check whose it is. Anyone signed in could use someone else's.`);
    }
    if (p.kind === "route" || p.kind === "action") {
      const admin = /admin/i.test(`${p.file} ${p.name}`), hook = /webhook/i.test(`${p.file} ${p.name}`), changes = /\.(delete|deleteMany|update|updateMany)\(|\bdelete\s+from\b|\bupdate\s+\w+\s+set\b/i.test(p.text);
      if (hook) { if (!/constructEvent|verif|signature|svix|hmac|timingSafeEqual|secret/i.test(files[p.file])) add("open-webhooks", p.file, p.from, `${p.name} doesn't seem to check who sent the message.`); }
      else if (!GUARD.test(p.text) && !turnsAway(p.text) && !/\b(?:owner|currentOwner)\(/.test(p.text) && !calls(p.text.slice(p.text.indexOf("(")), guards(files[p.file])) && !calls(p.text, borrowed(files, p.file))) { if (changes || admin) add("open-routes", p.file, p.from, `Strangers may be able to use ${p.name}. It doesn't seem to check who is asking.`); }
      else if (/params|searchParams|\.query\b|\.json\(\)|formData/.test(p.text) && /\.eq\(\s*["']id["']|where:\s*\{\s*id\b(?![^}]*,)|\bwhere\s+id\s*=|\beq\(\s*\w+\.id\s*,/i.test(p.text) && !OWNER.test(p.text) && !calls(p.text, borrowed(files, p.file, true))) add("swapped-ids", p.file, p.from, `${p.name} looks a record up by its ID, and doesn't seem to check whose it is.`);
      const sent = new Set(every(p.text, /\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:req|request|ctx|c)\b[^;\n]*(?:json\(\)|body)/g).flatMap((m) => m[1].split(",").map((x) => x.split(":").at(-1).split("=")[0].trim())).filter((x) => /^\w+$/.test(x)));
      for (const m of every(p.text, /\b(?:unit_amount|amount|price|total|amount_cents)\s*:\s*([^,}\n]+)/g)) if ([...sent].some((s) => /price|amount|total|cost|cents/i.test(s) && new RegExp(`\\b${s}\\b`).test(m[1])) || /\b(?:body|req\.body|data)\.\w*(?:price|amount|total)/i.test(m[1])) { add("browser-prices", p.file, p.from + lineAt(p.text, m.index) - 1, `${p.name} charges or saves an amount that comes from the request.`); break; }
    }
    if (p.kind === "table") for (const m of every(p.text, /\breferences\s+([\w."]+)[^,;]*?\bon\s+delete\s+cascade|\.references\(\s*\(\)[^=]*=>\s*(\w+)\.[^)]*?onDelete:\s*["']cascade["']|\w+\s+(\w+)\??\s+@relation\([^)]*onDelete:\s*Cascade/gi)) {
      const child = plain(p.name), parent = plain(m[1] ?? m[2] ?? m[3]);
      if (KEPT.test(p.file.endsWith(".prisma") ? child.toLowerCase() : child)) add("spreading-deletes", p.file, p.from + lineAt(p.text, m.index) - 1, `Deleting from ${parent} also deletes the linked ${child}.`, true, child);
    }
  }
  for (const { f, text } of sql) for (const m of every(text, /\balter\s+table\s+(?:only\s+)?([\w."]+)\s+add\s+[^;]*?\breferences\s+([\w."]+)[^;]*?\bon\s+delete\s+cascade/gi)) if (KEPT.test(plain(m[1]))) add("spreading-deletes", f, lineAt(text, m.index), `Deleting from ${plain(m[2])} also deletes the linked ${plain(m[1])}.`, true, plain(m[1]));
  known.clear(); // nobody's code stays in memory
  return out;
}

// ---- everything the model may run

const LONG = 12_000, cut = (s) => (s.length > LONG ? `${s.slice(0, LONG)}\n… cut. Ask for less.` : s);
const need = (files, path) => { if (!Object.hasOwn(files, path ?? "")) throw new Error(`There's no file at ${path}. Use "files" to see the list.`); return files[path]; };
export const commands = {
  files: (files) => Object.entries(files).map(([f, t]) => `${f} (${t.split("\n").length} lines)`).join("\n"),
  outline: (files, { kind }) => pieces(files).filter((p) => !kind || p.kind === kind).map((p) => `${p.kind} ${p.name} ${p.file}:${p.from}-${p.to}`).join("\n") || "Nothing of that kind.",
  read: (files, { path, from = 1, to }) => need(files, path).split("\n").slice(from - 1, Math.min(to ?? from + 199, from + 399)).map((l, i) => `${from + i}: ${l}`).join("\n"),
  // Plain words, not patterns: a pattern could be written to run forever.
  search: (files, { text, path }) => {
    if (!text || text.length < 2) throw new Error("Say what to look for, at least two letters.");
    const out = [], want = text.toLowerCase();
    for (const [f, t] of Object.entries(files)) if (!path || f.startsWith(path)) t.split("\n").forEach((l, i) => { if (out.length < 80 && l.toLowerCase().includes(want)) out.push(`${f}:${i + 1}: ${l.trim().slice(0, 200)}`); });
    return out.join("\n") || "Not found.";
  },
  check: (files) => check(files).map((x) => `${x.skill} ${x.file}:${x.line} ${x.note}${x.sure ? " (already certain)" : ""}`).join("\n") || "The plain checks found nothing.",
  stack: (files) => stackOf(files).join(", ") || "Not recognized.",
};
export function run(files, name, args = {}) {
  if (!Object.hasOwn(commands, name)) return `There's no command called ${name}.`;
  try { return cut(commands[name](files, args)); } catch (e) { return e instanceof Error ? e.message : "That didn't work."; }
}

// In the sandbox: node commands.mjs <files.json> <name> <args as JSON>
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(run(JSON.parse(readFileSync(process.argv[2], "utf8")), process.argv[3], JSON.parse(process.argv[4] ?? "{}")));
