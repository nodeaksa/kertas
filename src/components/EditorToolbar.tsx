'use client'

import type { MouseEvent } from 'react'
import { Code2, Image as ImageIcon, Paperclip } from 'lucide-react'
import type { AppLabels, UploadPurpose } from '@/types/kertas'

type EditorToolbarProps = {
    uploadPurpose: Exclude<UploadPurpose, 'library'>
    openUploadPicker: (purpose: UploadPurpose, imagesOnly?: boolean) => void
    insertSnippet: (snippet: string) => void
    onEditorFocus: () => void
    labels: Pick<AppLabels, 'uploadImage' | 'uploadAttachment' | 'javascriptBlock' | 'checklistMarkdown'>
}

export default function EditorToolbar({
    uploadPurpose,
    openUploadPicker,
    insertSnippet,
    onEditorFocus,
    labels,
}: EditorToolbarProps) {
    const insert = (snippet: string) => (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault()
        onEditorFocus()
        insertSnippet(snippet)
    }
    const upload = (imagesOnly = false) => {
        onEditorFocus()
        openUploadPicker(uploadPurpose, imagesOnly)
    }
    const buttonClass = 'rounded-lg p-1 transition hover:bg-zinc-100 sm:p-1.5 dark:hover:bg-zinc-800'

    return (
        <div className="flex min-w-0 flex-nowrap items-center gap-0.5 whitespace-nowrap text-gray-500 sm:gap-1 dark:text-zinc-400">
            <button type="button" title={labels.uploadImage} aria-label={labels.uploadImage} onMouseDown={(event) => event.preventDefault()} onClick={() => upload(true)} className={buttonClass}>
                <ImageIcon className="h-4 w-4" />
            </button>
            <button type="button" title={labels.uploadAttachment} aria-label={labels.uploadAttachment} onMouseDown={(event) => event.preventDefault()} onClick={() => upload()} className={buttonClass}>
                <Paperclip className="h-4 w-4" />
            </button>
            <button type="button" title={labels.javascriptBlock} aria-label={labels.javascriptBlock} onMouseDown={(event) => event.preventDefault()} onClick={insert('```js\n\n```')} className={buttonClass}>
                <Code2 className="h-4 w-4" />
            </button>
            <button type="button" title={labels.checklistMarkdown} aria-label={labels.checklistMarkdown} onMouseDown={(event) => event.preventDefault()} onClick={insert('- [ ] ')} className="rounded-lg px-1 py-1 text-xs font-semibold transition hover:bg-zinc-100 sm:px-1.5 dark:hover:bg-zinc-800">Mk</button>
        </div>
    )
}
