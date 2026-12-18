'use client'

import { Extension, type Editor } from '@tiptap/core'
import { forwardRef, startTransition, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { Markdown } from 'tiptap-markdown'
import {
    PRESERVED_EMPTY_PARAGRAPH_MARKER,
    preserveMarkdownBlankLines,
    replaceResourceReferences,
} from '@/lib/markdown'
import type { Resource } from '@/types/kertas'

const lowlight = createLowlight(common)

export type RichMarkdownEditorHandle = {
    focus: () => void
    flushChange: () => string
    insertSnippet: (snippet: string) => void
}

const CHANGE_DEBOUNCE_MS = 400

type RichMarkdownEditorProps = {
    value: string
    onChange: (markdown: string) => void
    resources: Resource[]
    placeholder?: string
    ariaLabel?: string
    variant: 'editor' | 'modal'
    onFocus?: () => void
    onPasteFiles?: (files: File[]) => void
    className?: string
}

function encodeResourcePath(path: string): string {
    const encoded = encodeURIComponent(path).replace(/[!'()*]/g, (ch) =>
        `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    return `resource://${encoded}`
}

function focusParagraphAfterNode(editor: Editor, nodePosition: number): boolean {
    const { state, view } = editor
    const node = state.doc.nodeAt(nodePosition)
    const paragraphType = state.schema.nodes.paragraph
    if (!node || !paragraphType) return false

    const paragraphPosition = nodePosition + node.nodeSize
    const nextNode = state.doc.nodeAt(paragraphPosition)
    const transaction = state.tr
    if (nextNode?.type === paragraphType && nextNode.content.size === 0) {
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(paragraphPosition + 1), 1))
    } else {
        transaction.insert(paragraphPosition, paragraphType.create())
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(paragraphPosition + 1), 1))
    }

    view.dispatch(transaction.scrollIntoView())
    view.focus()
    return true
}

function ensureTrailingParagraph(editor: Editor): void {
    const { state, view } = editor
    if (state.doc.lastChild?.type.name === 'paragraph') return

    const position = state.doc.content.size
    const paragraph = state.schema.nodes.paragraph
    if (!paragraph) return

    const transaction = state.tr.insert(position, paragraph.create())
    transaction.setSelection(TextSelection.near(transaction.doc.resolve(position + 1), 1))
    view.dispatch(transaction)
}

function ensureParagraphAfterCurrentCodeBlock(editor: Editor): void {
    const { state, view } = editor
    const { $from } = state.selection
    if (!$from.parent.type.spec.code) return

    const position = $from.after()
    const nextNode = state.doc.nodeAt(position)
    if (nextNode?.type.name === 'paragraph' && nextNode.content.size === 0) return

    const paragraph = state.schema.nodes.paragraph
    if (!paragraph) return
    view.dispatch(state.tr.insert(position, paragraph.create()))
}

function insertImageAndFocusParagraph(editor: Editor, src: string, alt: string): void {
    const insertionPosition = editor.state.selection.from
    const inserted = editor.chain().focus().setImage({ src, alt }).run()
    if (!inserted) return

    let imagePosition: number | null = null
    let closestDistance = Number.POSITIVE_INFINITY
    editor.state.doc.descendants((node, position) => {
        if (node.type.name !== 'image' || node.attrs.src !== src) return
        const distance = Math.abs(position - insertionPosition)
        if (distance < closestDistance) {
            closestDistance = distance
            imagePosition = position
        }
    })

    if (imagePosition !== null) focusParagraphAfterNode(editor, imagePosition)
}

const MobileCodeBlock = CodeBlockLowlight.extend({
    addKeyboardShortcuts() {
        const parentShortcuts = this.parent?.() ?? {}
        return {
            ...parentShortcuts,
            Enter: (props) => {
                const { editor } = props
                const { state } = editor
                const { selection } = state
                const { $from, empty } = selection
                if (!empty || $from.parent.type !== this.type) {
                    return parentShortcuts.Enter?.(props) ?? false
                }

                const code = $from.parent.textContent
                const isAtEnd = $from.parentOffset === code.length
                const isEmptyLastLine = isAtEnd && (code.length === 0 || code.endsWith('\n'))
                if (!isEmptyLastLine) return parentShortcuts.Enter?.(props) ?? false

                const positionAfterCode = $from.after()
                const nextNode = state.doc.nodeAt(positionAfterCode)
                const exit = nextNode?.type.name === 'paragraph' && nextNode.content.size === 0
                    ? editor.chain()
                        .command(({ tr }) => {
                            const trailingParagraph = tr.doc.nodeAt(positionAfterCode)
                            if (trailingParagraph?.type.name === 'paragraph' && trailingParagraph.content.size === 0) {
                                tr.delete(positionAfterCode, positionAfterCode + trailingParagraph.nodeSize)
                            }
                            return true
                        })
                        .exitCode()
                        .run()
                    : editor.commands.exitCode()

                if (exit) editor.view.focus()
                return exit
            },
        }
    },
})

const MobileImage = Image.extend({
    addKeyboardShortcuts() {
        const parentShortcuts = this.parent?.() ?? {}
        return {
            ...parentShortcuts,
            Enter: (props) => {
                const { editor } = props
                const { selection } = editor.state
                if (!(selection instanceof NodeSelection) || selection.node.type.name !== this.name) {
                    return parentShortcuts.Enter?.(props) ?? false
                }
                return focusParagraphAfterNode(editor, selection.from)
            },
        }
    },
})

const TrailingParagraph = Extension.create({
    name: 'trailingParagraph',
    addProseMirrorPlugins() {
        return [
            new Plugin({
                appendTransaction: (transactions, _oldState, newState) => {
                    if (!transactions.some((transaction) => transaction.docChanged)) return null

                    const transaction = newState.tr
                    const markerPositions: number[] = []
                    newState.doc.descendants((node, position) => {
                        if (
                            node.type.name === 'paragraph' &&
                            node.textContent === PRESERVED_EMPTY_PARAGRAPH_MARKER
                        ) {
                            markerPositions.push(position + 1)
                        }
                    })
                    for (const position of markerPositions.reverse()) {
                        transaction.delete(position, position + PRESERVED_EMPTY_PARAGRAPH_MARKER.length)
                    }

                    const paragraph = newState.schema.nodes.paragraph
                    if (transaction.doc.lastChild?.type.name !== 'paragraph' && paragraph) {
                        transaction.insert(transaction.doc.content.size, paragraph.create())
                    }

                    return transaction.docChanged ? transaction : null
                },
            }),
        ]
    },
})

const RichMarkdownEditor = forwardRef<RichMarkdownEditorHandle, RichMarkdownEditorProps>(
    function RichMarkdownEditor(
        {
            value,
            onChange,
            resources,
            placeholder = '',
            ariaLabel = 'Memo content',
            variant,
            onFocus,
            onPasteFiles,
            className = '',
        },
        ref,
    ) {
        const lastEmittedRef = useRef<string>(value)
        const changeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
        const onChangeRef = useRef(onChange)
        const onFocusRef = useRef(onFocus)
        const onPasteFilesRef = useRef(onPasteFiles)
        onChangeRef.current = onChange
        onFocusRef.current = onFocus
        onPasteFilesRef.current = onPasteFiles

        const { urlMap, reverseMap } = useMemo(() => {
            const forward = new Map<string, string>()
            const reverse = new Map<string, string>()
            for (const res of resources) {
                if (res.storage_path && res.signedUrl) {
                    forward.set(res.storage_path, res.signedUrl)
                    reverse.set(res.signedUrl, encodeResourcePath(res.storage_path))
                }
            }
            return { urlMap: forward, reverseMap: reverse }
        }, [resources])

        const reverseMapRef = useRef(reverseMap)
        reverseMapRef.current = reverseMap

        const urlMapRef = useRef(urlMap)
        urlMapRef.current = urlMap

        const resolveMarkdown = (md: string): string =>
            replaceResourceReferences(
                preserveMarkdownBlankLines(md),
                (path) => urlMapRef.current.get(path),
            )

        const lastResolvedValueRef = useRef<string | null>(null)
        if (lastResolvedValueRef.current === null) {
            lastResolvedValueRef.current = resolveMarkdown(value)
        }

        const serializeMarkdown = (md: string): string => {
            let output = md
            for (const [signedUrl, resourceUri] of reverseMapRef.current.entries()) {
                if (signedUrl && output.includes(signedUrl)) {
                    output = output.split(signedUrl).join(resourceUri)
                }
            }
            return output
        }

        const readEditorMarkdown = (currentEditor: Editor): string => {
            const storage = currentEditor.storage as unknown as {
                markdown?: { getMarkdown?: () => string }
            }
            return serializeMarkdown(storage.markdown?.getMarkdown?.() ?? '')
        }

        const flushPendingChange = (currentEditor: Editor, deferred = false): string => {
            if (changeTimerRef.current !== null) {
                clearTimeout(changeTimerRef.current)
                changeTimerRef.current = null
            }

            const serialized = readEditorMarkdown(currentEditor)
            const changed = serialized !== lastEmittedRef.current
            if (changed || !deferred) {
                lastEmittedRef.current = serialized
                lastResolvedValueRef.current = resolveMarkdown(serialized)
                if (deferred) {
                    startTransition(() => onChangeRef.current(serialized))
                } else {
                    onChangeRef.current(serialized)
                }
            }
            return serialized
        }

        const flushPendingChangeRef = useRef(flushPendingChange)
        flushPendingChangeRef.current = flushPendingChange

        const scheduleChange = (currentEditor: Editor): void => {
            if (changeTimerRef.current === null) {
                flushPendingChange(currentEditor)
            } else {
                clearTimeout(changeTimerRef.current)
            }
            changeTimerRef.current = setTimeout(() => {
                changeTimerRef.current = null
                flushPendingChange(currentEditor, true)
            }, CHANGE_DEBOUNCE_MS)
        }

        useEffect(() => () => {
            if (changeTimerRef.current !== null) clearTimeout(changeTimerRef.current)
        }, [])

        const editor = useEditor({
            immediatelyRender: false,
            extensions: [
                StarterKit.configure({
                    codeBlock: false,
                }),
                MobileCodeBlock.configure({
                    lowlight,
                    defaultLanguage: 'javascript',
                }),
                MobileImage.configure({
                    inline: false,
                    allowBase64: true,
                    HTMLAttributes: {
                        class: 'my-2 max-h-80 max-w-full w-auto rounded-lg border border-zinc-200 object-contain dark:border-zinc-800',
                    },
                }),
                TrailingParagraph,
                TaskList,
                TaskItem.configure({
                    nested: true,
                }),
                Placeholder.configure({
                    placeholder,
                }),
                Markdown.configure({
                    html: false,
                    tightLists: true,
                    breaks: true,
                    transformPastedText: true,
                    transformCopiedText: true,
                }),
            ],
            content: lastResolvedValueRef.current ?? resolveMarkdown(value),
            editorProps: {
                attributes: {
                    class: `markdown-body markdown-body--${variant} tiptap-editor-content focus:outline-none ${className}`,
                    'aria-label': ariaLabel,
                },
                handlePaste: (_view, event) => {
                    const files = Array.from(event.clipboardData?.files ?? [])
                    if (files.length > 0 && onPasteFilesRef.current) {
                        event.preventDefault()
                        onPasteFilesRef.current(files)
                        return true
                    }
                    return false
                },
            },
            onCreate: ({ editor: createdEditor }) => {
                ensureTrailingParagraph(createdEditor)
            },
            onFocus: () => {
                onFocusRef.current?.()
            },
            onBlur: ({ editor: blurredEditor }) => {
                if (changeTimerRef.current !== null) flushPendingChange(blurredEditor)
            },
            onUpdate: ({ editor: updatedEditor }) => {
                scheduleChange(updatedEditor)
            },
        })

        // Sync external value changes and resolve local resource URLs when they become available.
        useEffect(() => {
            if (!editor) return
            const resolvedValue = resolveMarkdown(value)
            if (value === lastEmittedRef.current && resolvedValue === lastResolvedValueRef.current) return
            if (changeTimerRef.current !== null) {
                clearTimeout(changeTimerRef.current)
                changeTimerRef.current = null
            }
            lastEmittedRef.current = value
            lastResolvedValueRef.current = resolvedValue
            const { from, to } = editor.state.selection
            editor.commands.setContent(resolvedValue, false)
            const lastPosition = editor.state.doc.content.size
            editor.commands.setTextSelection({
                from: Math.min(from, lastPosition),
                to: Math.min(to, lastPosition),
            })
        }, [editor, value, resources])

        useImperativeHandle(
            ref,
            () => ({
                focus: () => {
                    editor?.commands.focus()
                },
                flushChange: () => editor ? flushPendingChangeRef.current(editor) : lastEmittedRef.current,
                insertSnippet: (snippet: string) => {
                    if (!editor) return
                    const trimmed = snippet.trim()
                    if (trimmed === '```js\n\n```' || trimmed.startsWith('```js')) {
                        editor.chain().focus().toggleCodeBlock({ language: 'javascript' }).run()
                        ensureParagraphAfterCurrentCodeBlock(editor)
                        return
                    }
                    if (trimmed === '- [ ]' || snippet === '- [ ] ') {
                        editor.chain().focus().toggleTaskList().run()
                        return
                    }
                    const imageMatch = trimmed.match(/^!\[([^\]]*)\]\((resource:\/\/[^\s)]+)\)$/)
                    if (imageMatch) {
                        const alt = imageMatch[1] || 'image'
                        const rawUri = imageMatch[2]
                        insertImageAndFocusParagraph(editor, resolveMarkdown(rawUri), alt)
                        return
                    }
                    editor.chain().focus().insertContent(resolveMarkdown(snippet)).run()
                },
            }),
            [editor],
        )

        return <EditorContent editor={editor} />
    },
)

export default RichMarkdownEditor
