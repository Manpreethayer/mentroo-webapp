'use client';

import { BIO_LIMIT, bioLinksFit, PageUrl } from '@mentroo/shared';
import { characterCount, PAGE_LIMITS, truncateText } from '@mentroo/shared/constants';
import type { Command, Editor } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import Document from '@tiptap/extension-document';
import HardBreak from '@tiptap/extension-hard-break';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Underline from '@tiptap/extension-underline';
import { CharacterCount, Placeholder, UndoRedo } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import {
  Bold as BoldIcon,
  Italic as ItalicIcon,
  Link2,
  type LucideIcon,
  Redo2,
  RemoveFormatting,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { LimitedInput } from '@/components/ui/limited-input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { type Bio, bioDocument, readBio } from './bio';

// unsetAllMarks acts on a selection. At a caret clear the marks for the next keystroke.
const clearFormatting: Command = ({ tr, commands }) => {
  if (!tr.selection.empty) return commands.unsetAllMarks();
  tr.setStoredMarks([]);
  return true;
};

const extensions = [
  Document.extend({ content: 'paragraph' }),
  Paragraph,
  Text,
  Bold,
  Italic,
  Underline,
  UndoRedo,
  HardBreak.extend({
    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        Enter: () => this.editor.chain().setHardBreak().command(clearFormatting).run(),
      };
    },
  }),
  Link.extend({
    addProseMirrorPlugins() {
      return [
        ...(this.parent?.() ?? []),
        new Plugin({
          // Enforce the same rule when typing inside a link or joining two runs.
          filterTransaction(tr, state) {
            if (
              !tr.docChanged ||
              bioLinksFit(readBio(tr.doc.toJSON()), readBio(state.doc.toJSON()))
            )
              return true;
            toast.message(`Use up to ${PAGE_LIMITS.bioLink} characters per bio link.`, {
              id: 'bio-link-limit',
            });
            return false;
          },
        }),
      ];
    },
  }).configure({
    openOnClick: false,
    autolink: false,
    linkOnPaste: false,
    isAllowedUri: (href) => /^https?:\/\//i.test(href) && PageUrl.safeParse(href).success,
  }),
  CharacterCount.configure({ limit: BIO_LIMIT, textCounter: characterCount, autoTrim: false }),
  Placeholder.configure({ placeholder: 'What do you do? What are you working on?' }),
];

function Tool({
  icon: Icon,
  label,
  active,
  disabled,
  run,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  disabled?: boolean;
  run: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 shrink-0 aria-pressed:bg-secondary aria-pressed:text-secondary-foreground pointer-coarse:size-11"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={run}
        >
          <Icon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function BioEditor({ value, change }: { value: Bio; change: (bio: Bio) => void }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [initial] = useState(() => bioDocument(value));
  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    content: initial,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        id: 'bio',
        role: 'textbox',
        'aria-label': 'Bio',
        'aria-multiline': 'true',
        'aria-describedby': 'bio-count',
        class:
          'min-h-24 px-3 py-3 text-base leading-relaxed outline-none [&_strong]:font-bold md:text-sm [overflow-wrap:anywhere] [&_a]:text-brand [&_a]:underline [&_a]:underline-offset-2 [&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:text-muted-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
      },
      handleKeyDown(_, event) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
          setLinkOpen(true);
          return true;
        }
        return false;
      },
      // Preserve the pasted lines without importing arbitrary styles, images or tracking links.
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
        if (!text) return true;
        const { state } = view;
        const { from, to } = state.selection;
        const before = state.doc.textBetween(0, from, '', '\n');
        const after = state.doc.textBetween(to, state.doc.content.size, '', '\n');
        const room = BIO_LIMIT - characterCount(before) - characterCount(after);
        const safe = truncateText(text, room);
        if (text.length > safe.length)
          toast.message(
            `Only the text that fits was added. Your bio can contain up to ${BIO_LIMIT} characters.`,
          );
        if (!safe) return true;
        const tr = state.tr;
        for (const [i, line] of safe.split('\n').entries()) {
          if (i) tr.replaceSelectionWith(state.schema.node('hardBreak'));
          if (line) tr.insertText(line);
        }
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
    onUpdate: ({ editor }) => change(readBio(editor.getJSON())),
  });
  if (!editor) return <div className="min-h-48 rounded-xl border bg-muted" aria-busy="true" />;
  return (
    <>
      <BioField
        editor={editor}
        length={characterCount(value.bio)}
        openLink={() => setLinkOpen(true)}
      />
      {linkOpen && <BioLink editor={editor} close={() => setLinkOpen(false)} />}
    </>
  );
}

function BioField({
  editor,
  length,
  openLink,
}: {
  editor: Editor;
  length: number;
  openLink: () => void;
}) {
  const tools = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      link: e.isActive('link'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-sm">Bio</span>
        <div className="flex items-center gap-0.5">
          <Tool
            icon={Undo2}
            label="Undo bio change"
            disabled={!tools.undo}
            run={() => editor.chain().focus().undo().run()}
          />
          <Tool
            icon={Redo2}
            label="Redo bio change"
            disabled={!tools.redo}
            run={() => editor.chain().focus().redo().run()}
          />
        </div>
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border border-input bg-background transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <fieldset
          aria-label="Format bio"
          className="flex items-center gap-0.5 border-b bg-muted/50 p-1"
        >
          <Tool
            icon={BoldIcon}
            label="Bold"
            active={tools.bold}
            run={() => editor.chain().focus().toggleBold().run()}
          />
          <Tool
            icon={ItalicIcon}
            label="Italic"
            active={tools.italic}
            run={() => editor.chain().focus().toggleItalic().run()}
          />
          <Tool
            icon={UnderlineIcon}
            label="Underline"
            active={tools.underline}
            run={() => editor.chain().focus().toggleUnderline().run()}
          />
          <Tool
            icon={Link2}
            label={tools.link ? 'Edit bio link' : 'Add bio link'}
            active={tools.link}
            run={openLink}
          />
          <div className="ml-auto">
            <Tool
              icon={RemoveFormatting}
              label="Clear formatting"
              run={() => editor.chain().focus().command(clearFormatting).run()}
            />
          </div>
        </fieldset>
        <EditorContent editor={editor} />
        <div
          id="bio-count"
          className={cn(
            'px-3 pb-2 text-right text-muted-foreground text-xs tabular-nums',
            length >= BIO_LIMIT && 'font-semibold text-foreground',
          )}
        >
          {length === BIO_LIMIT && 'Limit reached · '}
          {length}/{BIO_LIMIT}
        </div>
      </div>
    </Field>
  );
}

function BioLink({ editor, close }: { editor: Editor; close: () => void }) {
  const [range] = useState(() => {
    const { from, to } = editor.state.selection;
    return { from, to };
  });
  const original = editor.state.doc.textBetween(range.from, range.to, '', '\n');
  const href: string = editor.getAttributes('link').href ?? '';
  const [url, setUrl] = useState(href);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const insert = !original && !href;
  const labelLimit = Math.min(
    PAGE_LIMITS.bioLink,
    BIO_LIMIT - editor.storage.characterCount.characters(),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{href ? 'Edit bio link' : 'Add a bio link'}</DialogTitle>
          <DialogDescription className="line-clamp-2 break-words">
            {original
              ? `Link “${original}” to a website.`
              : 'Use a short label so visitors know where the link goes.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const value = url.trim();
            const parsed = PageUrl.safeParse(
              /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`,
            );
            if (!parsed.success || !/^https?:\/\//i.test(parsed.data)) {
              setError(
                !parsed.success && parsed.error.issues[0]?.code === 'too_big'
                  ? parsed.error.issues[0].message
                  : 'Enter a valid http or https web address.',
              );
              return;
            }
            const text = label.trim() || parsed.data;
            if (insert && characterCount(text) > labelLimit) {
              setError(
                labelLimit
                  ? `Use a shorter link label (up to ${labelLimit} characters).`
                  : 'Free up space in your bio before inserting a link.',
              );
              return;
            }
            if (!insert && !href && characterCount(original) > PAGE_LIMITS.bioLink) {
              setError(`Select up to ${PAGE_LIMITS.bioLink} characters for a link.`);
              return;
            }
            const chain = editor.chain().setTextSelection(range);
            if (insert) {
              chain.insertContent({
                type: 'text',
                text,
                marks: [{ type: 'link', attrs: { href: parsed.data } }],
              });
            } else {
              if (href) chain.extendMarkRange('link');
              // Keep typing after the linked label instead of replacing the selection.
              chain.setLink({ href: parsed.data }).setTextSelection(range.to);
            }
            chain.run();
            close();
          }}
        >
          <FieldGroup>
            {insert && (
              <Field>
                <FieldLabel htmlFor="bio-label">Link text (optional)</FieldLabel>
                <LimitedInput
                  counterAbove
                  limit={labelLimit}
                  id="bio-label"
                  className="h-11"
                  placeholder="My work"
                  value={label}
                  onValueChange={(value) => {
                    setLabel(value);
                    setError('');
                  }}
                />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="bio-url">Web address</FieldLabel>
              <LimitedInput
                counterAbove
                limit={PAGE_LIMITS.url}
                id="bio-url"
                className="h-11"
                inputMode="url"
                autoCapitalize="none"
                autoComplete="off"
                required
                placeholder="https://example.com"
                value={url}
                onValueChange={(value) => {
                  setUrl(value);
                  setError('');
                }}
              />
            </Field>
          </FieldGroup>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            {href && (
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={() => {
                  editor
                    .chain()
                    .setTextSelection(range)
                    .extendMarkRange('link')
                    .unsetLink()
                    .setTextSelection(range.to)
                    .run();
                  close();
                }}
              >
                Remove link
              </Button>
            )}
            <Button type="button" variant="outline" className="h-11" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" className="h-11">
              {href ? 'Update link' : 'Add link'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
