import { lazy, Suspense, type TextareaHTMLAttributes } from "react";
import "./MarkdownTextarea.css";

/**
 * The hub's description box: Bold, Italic, Section, Bullets, Numbered and
 * Link, edited as it will look (Adam, 2026-12-16; it was a textarea with
 * Markdown marks and a Preview button before). The editor is
 * editor/RichEditor.tsx; it still saves the same Markdown, so every page,
 * search, email and share card reads descriptions as before.
 *
 * Drop-in for a <textarea>: id, defaultValue or value, onChange (whose
 * event's `target.value` is the Markdown), placeholder, rows, disabled and
 * maxLength pass through, so the drafting forms, the project-update box and
 * the settings fields kept their own change handling. Plugins get it from
 * the SDK (`MarkdownTextarea`) and need no change.
 *
 * The editor loads with the first form that shows one, not with the feed.
 */

type Props = TextareaHTMLAttributes<HTMLTextAreaElement>;

const RichEditor = lazy(() => import("./editor/RichEditor"));

function Loading({ className, rows = 5, placeholder }: Props) {
  return (
    <div className="md-editor md-editor--loading" aria-busy="true">
      <div
        className={`${className ?? ""} md-surface md-surface--loading`.trim()}
        style={{ minHeight: `${Math.max(2, Number(rows) || 5) * 1.5 + 1.25}em` }}
      >
        {placeholder && <span className="md-loading-placeholder">{placeholder}</span>}
      </div>
    </div>
  );
}

export default function MarkdownTextarea(props: Props) {
  return (
    <Suspense fallback={<Loading {...props} />}>
      <RichEditor {...props} />
    </Suspense>
  );
}
