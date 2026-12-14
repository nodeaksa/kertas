'use client'

import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import MarkdownLink from '@/components/MarkdownLink'
import { preserveMarkdownBlankLines } from '@/lib/markdown'
import type { AppLabels } from '@/types/kertas'

type MarkdownNodeWithPosition = {
    position?: {
        start?: {
            line?: number
        }
    }
}

type MarkdownContentProps = {
    content: string
    variant: 'card' | 'modal' | 'editor'
    labels: Pick<AppLabels, 'imageAttachmentAlt' | 'toggleChecklist'>
    onToggleChecklist?: (lineNumber: number, checked: boolean) => void
    checklistDisabled?: boolean
}

export default function MarkdownContent({
    content,
    variant,
    labels,
    onToggleChecklist,
    checklistDisabled = false,
}: MarkdownContentProps) {
    const components: Components = {
        a: MarkdownLink,
        img: ({ node, src, alt, ...props }) => {
            void node
            if (variant === 'card') return null
            if (typeof src !== 'string' || src.trim() === '') return null

            return (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={src}
                    alt={alt || labels.imageAttachmentAlt}
                    className="my-2 max-h-96 max-w-full w-auto rounded-lg border border-zinc-200 object-contain dark:border-zinc-800"
                    {...props}
                />
            )
        },
        li: ({ node, ...props }) => (
            <li
                {...props}
                data-checklist-line={(node as MarkdownNodeWithPosition | undefined)?.position?.start?.line}
            />
        ),
        input: ({ checked, ...props }) => (
            <input
                {...props}
                checked={Boolean(checked)}
                disabled={checklistDisabled || !onToggleChecklist}
                aria-label={labels.toggleChecklist}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                    event.stopPropagation()
                    const lineNumber = Number(event.currentTarget.closest('li')?.dataset.checklistLine)
                    if (Number.isFinite(lineNumber)) {
                        onToggleChecklist?.(lineNumber, event.currentTarget.checked)
                    }
                }}
            />
        ),
    }
    const displayContent = preserveMarkdownBlankLines(content)

    return (
        <div className={`markdown-body markdown-body--${variant}`}>
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
                {displayContent}
            </ReactMarkdown>
        </div>
    )
}
