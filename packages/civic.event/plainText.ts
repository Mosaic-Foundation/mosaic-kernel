// An event's description as plain words, for places that show no formatting:
// a calendar file and a calendar app's details box (Events 0.4.9: the
// description is written in the editor, so it is the hub's Markdown subset).
// Marks are dropped and a link keeps its address, "text (https://…)", since
// there is nothing to click. Pure, and free of the SDK, because the page's
// "Add to my calendar" menu uses it in the browser too. The engine's own
// markdownToPlainText (src/shared/markdown.ts) does the same for the hub.

export function descriptionAsPlainText(text: string): string {
  if (!text) return "";
  return text
    .replace(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
      const bare = href.replace(/^mailto:/, "");
      return label.trim() === bare || label.trim() === href ? href : `${label} (${bare})`;
    })
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(\*|_)(?=\S)([^*_\n]*?\S)\1/g, "$2")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
    .replace(/^[ \t]{0,3}>[ \t]?/gm, "")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "• ")
    .replace(/[ \t]{2,}\n/g, "\n");
}
