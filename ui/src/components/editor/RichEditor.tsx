import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type TextareaHTMLAttributes } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import { editorMarkdownToStored, markdownToEditorHtml, normalizeHref } from "./markdownBridge";
import { PasteRules } from "./paste";
import { useKeyboardDock } from "./useKeyboardDock";

/**
 * The description box, edited as it will look (Adam, 2026-12-16): bold shows
 * bold, a list shows as a list, a link as a link, with no Preview to flip to.
 * Loaded on demand by MarkdownTextarea, which every drafting form, the
 * project-update box and the Markdown settings fields use.
 *
 * It still reads and writes the hub's Markdown subset (markdownBridge.ts), and
 * behaves like the textarea it replaced, so no form changed:
 *  - its props are a textarea's (id, value or defaultValue, onChange,
 *    placeholder, rows, disabled, maxLength), and onChange's event has
 *    `target.value`, the Markdown;
 *  - the element carries the id and a `value` property, so the drafting
 *    assistant's Apply (useDraftFlow, by element id) and `el.value` reads work;
 *  - a field nobody types in is never written back: what it reports is the
 *    text it was given until the person changes something.
 */

type Props = TextareaHTMLAttributes<HTMLTextAreaElement>;

/** The element the editor renders into, with the value property forms read. */
type EditorElement = HTMLElement & { value: string };

/** Enter at the end of a bold label line (a section) starts plain text, not more bold. */
const SectionEnter = Extension.create({
  name: "sectionEnter",
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        const para = $from.parent;
        if (!empty || para.type.name !== "paragraph" || para.content.size === 0) return false;
        if ($from.parentOffset !== para.content.size) return false;
        let allBold = true;
        para.forEach((n) => {
          if (n.isText && !n.marks.some((m) => m.type.name === "bold")) allBold = false;
        });
        if (!allBold) return false;
        return editor.chain().splitBlock({ keepMarks: false }).unsetMark("bold").run();
      },
    };
  },
});

/**
 * While the form is busy (disabled), no edit gets in. The text stays
 * contenteditable: switching that off and on again left the browser's
 * selection and the editor's out of step, so a select-all-and-type after a
 * refused Submit added to the text instead of replacing it. Text written in
 * from outside (Apply, a controlled value) still gets through.
 */
const Lock = Extension.create({
  name: "lock",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        filterTransaction: (tr) => {
          if (!tr.docChanged || tr.getMeta("preventUpdate")) return true;
          try {
            return editor.view.dom.getAttribute("aria-disabled") !== "true";
          } catch {
            return true;
          }
        },
      }),
    ];
  },
});

/** A field's character limit: typing stops at it (text written in by Apply or the form is let through). */
function maxLength(max: number | undefined) {
  return Extension.create({
    name: "maxLength",
    addProseMirrorPlugins() {
      if (!max || max <= 0) return [];
      return [
        new Plugin({
          filterTransaction: (tr, state) =>
            !tr.docChanged ||
            Boolean(tr.getMeta("preventUpdate")) ||
            tr.doc.textContent.length <= max ||
            tr.doc.textContent.length <= state.doc.textContent.length,
        }),
      ];
    },
  });
}

const SECTION_PLACEHOLDER = "Section label";

/** "Section": the line the cursor is on becomes a bold label (or plain again); on an empty line, a label to type over. */
function toggleSection(editor: Editor) {
  const { $from, $to, empty } = editor.state.selection;
  if (empty && $from.parent.content.size === 0) {
    const at = $from.pos;
    editor
      .chain()
      .focus()
      .insertContentAt(at, { type: "text", text: SECTION_PLACEHOLDER, marks: [{ type: "bold" }] })
      .setTextSelection({ from: at, to: at + SECTION_PLACEHOLDER.length })
      .run();
    return;
  }
  editor.chain().focus().setTextSelection({ from: $from.start(), to: $to.end() }).toggleBold().run();
}

export default function RichEditor(props: Props) {
  const {
    id,
    className,
    value,
    defaultValue,
    placeholder,
    rows = 5,
    disabled,
    maxLength: max,
    onChange,
    onInput,
    onFocus,
    onBlur,
  } = props;

  const initial = String(value ?? defaultValue ?? "");
  // The Markdown the field holds: what it was given, until the person edits.
  const current = useRef(initial);
  const handlers = useRef({ onChange, onInput, onFocus, onBlur });
  useEffect(() => {
    handlers.current = { onChange, onInput, onFocus, onBlur };
  });

  const wrap = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [toolbarHeight, setToolbarHeight] = useState(0);
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState("https://");
  const { docked, bottom, shown } = useKeyboardDock(focused);

  // The label the form gives it (<label for>) names it by this id.
  const labelId = id ? `${id}-label` : null;

  // Made once: the editor reads its extensions when it is created.
  const [extensions] = useState(() => [
    StarterKit.configure({
      heading: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      underline: false,
      trailingNode: false,
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: true,
        defaultProtocol: "https",
        HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
      },
    }),
    Markdown,
    // The words come from the element's aria-placeholder, which follows the
    // prop (a proposal's kind changes its placeholder).
    Placeholder.configure({ placeholder: ({ editor: ed }) => ed.view.dom.getAttribute("aria-placeholder") ?? "" }),
    SectionEnter,
    PasteRules,
    Lock,
    maxLength(max),
  ]);

  // The element's attributes, made again only when a prop they show changes:
  // a new set makes the editor re-apply its own selection to the page, which
  // overwrote a selection made just as the field took focus.
  const ariaLabel = props["aria-label"];
  const describedBy = props["aria-describedby"];
  const invalid = props["aria-invalid"];
  const editorProps = useMemo(
    () => ({
      attributes: {
        ...(id ? { id } : {}),
        class: `${className ?? ""} md-surface`.trim(),
        role: "textbox",
        "aria-multiline": "true",
        ...(labelId ? { "aria-labelledby": labelId } : {}),
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        ...(invalid !== undefined ? { "aria-invalid": String(invalid) } : {}),
        ...(placeholder ? { "aria-placeholder": placeholder } : {}),
        ...(disabled ? { "aria-disabled": "true" } : {}),
        autocapitalize: "sentences",
        style: `min-height: ${Math.max(2, Number(rows) || 5) * 1.5 + 1.25}em`,
      },
    }),
    [id, className, rows, labelId, ariaLabel, describedBy, invalid, placeholder, disabled],
  );

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    extensions,
    content: markdownToEditorHtml(initial),
    editorProps,
    onUpdate: ({ editor: ed }) => {
      const md = editorMarkdownToStored(ed.getMarkdown());
      current.current = md;
      const el = ed.view.dom;
      const event = { target: el, currentTarget: el } as unknown as ChangeEvent<HTMLTextAreaElement>;
      handlers.current.onInput?.(event as unknown as Parameters<NonNullable<Props["onInput"]>>[0]);
      handlers.current.onChange?.(event);
    },
  });

  // Text written in from outside (a controlled value the form changed, or
  // Apply setting el.value) replaces the field without counting as typing.
  const setFromMarkdown = useCallback(
    (text: string) => {
      current.current = text;
      editor.commands.setContent(markdownToEditorHtml(text), { emitUpdate: false });
    },
    [editor],
  );

  // The view exists once EditorContent has mounted it; until then nothing
  // below can reach the element.
  const [el, setEl] = useState<EditorElement | null>(null);
  useEffect(() => {
    const find = () => {
      try {
        setEl(editor.view.dom as EditorElement);
      } catch {
        // not mounted yet: the mount event comes
      }
    };
    find();
    editor.on("mount", find);
    editor.on("create", find);
    return () => {
      editor.off("mount", find);
      editor.off("create", find);
    };
  }, [editor]);

  useEffect(() => {
    if (!el) return;
    Object.defineProperty(el, "value", {
      configurable: true,
      get: () => current.current,
      set: (v: unknown) => setFromMarkdown(String(v ?? "")),
    });
  }, [el, setFromMarkdown]);

  useEffect(() => {
    if (!el || value === undefined) return;
    const v = String(value);
    if (v !== current.current) setFromMarkdown(v);
  }, [el, value, setFromMarkdown]);


  // Accessible name and description: the form's <label for> can't name a
  // div, so the label names it by id, and a click on the label focuses it.
  // The form's <label for> can't name a div: the label names it by id
  // instead (aria-labelledby, below), and a click on the label focuses it.
  useEffect(() => {
    if (!el || !id) return;
    const label = document.querySelector<HTMLLabelElement>(`label[for="${id}"]`);
    if (!label) return;
    if (!label.id) label.id = `${id}-label`;
    const focusField = (e: MouseEvent) => {
      e.preventDefault();
      editor.commands.focus();
    };
    label.addEventListener("click", focusField);
    return () => label.removeEventListener("click", focusField);
  }, [editor, el, id]);

  // A new placeholder is drawn on the next change; make one that changes nothing.
  useEffect(() => {
    if (el && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
  }, [editor, el, placeholder]);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed.isActive("bold"),
      italic: ed.isActive("italic"),
      bullets: ed.isActive("bulletList"),
      numbers: ed.isActive("orderedList"),
      link: ed.isActive("link"),
    }),
  });

  const run = (fn: (ed: Editor) => void) => () => {
    if (disabled) return;
    fn(editor);
  };

  function openLink() {
    if (disabled) return;
    const existing = editor.getAttributes("link").href as string | undefined;
    setHref(existing ?? "https://");
    setLinking(true);
  }

  function applyLink() {
    const url = normalizeHref(href);
    setLinking(false);
    if (!url) {
      editor.commands.focus();
      return;
    }
    const chain = editor.chain().focus();
    if (editor.isActive("link")) chain.extendMarkRange("link").setLink({ href: url }).run();
    else if (editor.state.selection.empty) {
      chain.insertContent({ type: "text", text: url.replace(/^mailto:/, ""), marks: [{ type: "link", attrs: { href: url } }] }).run();
    } else chain.setLink({ href: url }).run();
  }

  function removeLink() {
    setLinking(false);
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
  }

  function cancelLink() {
    setLinking(false);
    editor.commands.focus();
  }

  // Focus anywhere in the editor (its text, a tool, the link address) keeps
  // the toolbar docked; it undocks once focus leaves all of them.
  function onFocusIn(e: FocusEvent<HTMLDivElement>) {
    if (!focused) setToolbarHeight(toolbarRef.current?.offsetHeight ?? 0);
    setFocused(true);
    // A tap back in the text leaves the link address without adding one
    // (Adam, 2026-12-16: he felt stuck in it until a link went in).
    if (linking && (e.target as Element) === el) setLinking(false);
    if ((e.target as Element) === el) handlers.current.onFocus?.(e as unknown as FocusEvent<HTMLTextAreaElement>);
  }
  function onFocusOut(e: FocusEvent<HTMLDivElement>) {
    const next = e.relatedTarget as Node | null;
    if (next && wrap.current?.contains(next)) return;
    setFocused(false);
    setLinking(false);
    if ((e.target as Element) === el) handlers.current.onBlur?.(e as unknown as FocusEvent<HTMLTextAreaElement>);
  }

  return (
    <div ref={wrap} className="md-editor" onFocus={onFocusIn} onBlur={onFocusOut}>
      {docked && <div className="md-toolbar-spacer" style={{ height: toolbarHeight }} aria-hidden="true" />}
      <div
        ref={toolbarRef}
        className={`md-toolbar${docked ? ` md-toolbar--docked${shown ? "" : " is-moving"}` : ""}`}
        style={docked ? { bottom } : undefined}
        role="toolbar"
        aria-label="Formatting"
        // A tap on a tool must not take focus from the text: the keyboard
        // would close and the toolbar would undock under the finger. The
        // link address box is the exception; it needs the keyboard.
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest("input")) e.preventDefault();
        }}
      >
        {linking ? (
          <div className="md-link-row">
            <input
              type="url"
              inputMode="url"
              className="md-link-input"
              aria-label="Link address"
              value={href}
              autoFocus
              onChange={(e) => setHref(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancelLink();
                }
              }}
            />
            <button type="button" className="md-tool md-tool--primary" onClick={applyLink}>
              {state.link ? "Update" : "Add link"}
            </button>
            {state.link && (
              <button type="button" className="md-tool" onClick={removeLink}>
                Remove
              </button>
            )}
            <button type="button" className="md-tool" onClick={cancelLink}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="md-tool md-tool--bold" title="Bold" aria-label="Bold" aria-pressed={state.bold} disabled={disabled} onClick={run((ed) => ed.chain().focus().toggleBold().run())}>B</button>
            <button type="button" className="md-tool md-tool--italic" title="Italic" aria-label="Italic" aria-pressed={state.italic} disabled={disabled} onClick={run((ed) => ed.chain().focus().toggleItalic().run())}>I</button>
            <button type="button" className="md-tool" title="Make this line a bold section label" disabled={disabled} onClick={run(toggleSection)}>Section</button>
            <button type="button" className="md-tool" title="Bulleted list" aria-pressed={state.bullets} disabled={disabled} onClick={run((ed) => ed.chain().focus().toggleBulletList().run())}>• List</button>
            <button type="button" className="md-tool" title="Numbered list" aria-pressed={state.numbers} disabled={disabled} onClick={run((ed) => ed.chain().focus().toggleOrderedList().run())}>1. List</button>
            <button type="button" className="md-tool" title="Link" aria-pressed={state.link} disabled={disabled} onClick={openLink}>Link</button>
          </>
        )}
      </div>

      <EditorContent editor={editor} className="md-content" />
    </div>
  );
}
