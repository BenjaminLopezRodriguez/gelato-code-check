// The library: one file per problem, in skills/. Each explains the problem, how to spot it and how to fix it, with a broken and a fixed example.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const part = (text, name) => new RegExp(`^## ${name}\\n+([\\s\\S]*?)(?=\\n## |$(?![\\s\\S]))`, "m").exec(text)?.[1].trim();
const example = (text) => text && Object.fromEntries([...text.matchAll(/^```\w+ (\S+)\n([\s\S]*?)\n```/gm)].map((m) => [m[1], m[2]]));

export function library(dir = join(import.meta.dirname, "skills")) {
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((f) => {
    const text = readFileSync(join(dir, f), "utf8"), head = Object.fromEntries([...text.split("---")[1].matchAll(/^(\w+): (.*)$/gm)].map((m) => [m[1], m[2]]));
    return { name: head.name, title: head.title, description: head.description, stacks: head.stacks.split(", "), text, why: part(text, "Why it matters"), fix: part(text, "Fix"), rule: part(text, "Rule to try in Test"), broken: example(part(text, "Broken example")), fixed: example(part(text, "Fixed example")) };
  });
}
/** The skills that fit an app. Checks of the owner's own computer are left out unless asked for. */
export const fitting = (all, stack) => all.filter((s) => s.stacks.includes("any") || s.stacks.some((x) => stack.includes(x)));
