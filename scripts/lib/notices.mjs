/** Turns a list of packages and their license texts into one readable file. */

export const LEGAL = /^(licen[cs]e|copying|notice|copyright|unlicense)/i;
const squeeze = (text) => text.replace(/\s+/g, " ").trim().toLowerCase();
const tidy = (text) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, "");

/** Names of packages that come without any text. Nothing may ship while this is not empty. */
export const missing = (sections) =>
  sections.flatMap((s) => s.packages).filter((p) => !p.texts.some((t) => squeeze(t))).map((p) => `${p.name} ${p.version}`.trim());

/** Each text appears once, however many packages share it; the list at the top points to it by number. */
export function compose({ heading, intro, sections }) {
  const texts = new Map();
  const lines = [heading, "=".repeat(heading.length), "", intro.trim(), ""];
  for (const { title, packages } of sections) {
    lines.push("", title, "-".repeat(title.length), "");
    for (const p of [...packages].sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      const numbers = new Set();
      for (const text of p.texts.filter((t) => squeeze(t))) {
        const key = squeeze(text);
        if (!texts.has(key)) texts.set(key, { number: texts.size + 1, text: tidy(text), users: new Set() });
        texts.get(key).users.add(p.name);
        numbers.add(texts.get(key).number);
      }
      lines.push(`${p.name} ${p.version}`.trim(), `    ${p.license || "License: see the text"}. Text ${[...numbers].join(", ")}.`, `    ${p.url}`);
    }
  }
  for (const { number, text, users } of texts.values()) {
    lines.push("", "", "=".repeat(78), `Text ${number}, for ${[...users].join(", ")}`, "=".repeat(78), "", text);
  }
  return `${lines.join("\n")}\n`;
}
