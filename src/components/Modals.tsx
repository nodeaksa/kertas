'use client'

import { useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type RefObject, type SetStateAction } from 'react'
import { AlertTriangle, Paperclip, Pencil, X } from 'lucide-react'
import EditorToolbar from '@/components/EditorToolbar'
import MarkdownContent from '@/components/MarkdownContent'
import RichMarkdownEditor, { type RichMarkdownEditorHandle } from '@/components/RichMarkdownEditor'
import { hasMeaningfulMarkdownContent, replaceChecklistItem } from '@/lib/markdown'
import { isImageResource } from '@/lib/fileTypes'
import useBackLayer from '@/lib/useBackLayer'
import useVisualViewportVars from '@/lib/useVisualViewportVars'
import type { AppLabels, DeleteTarget, Memo, Resource, UploadPurpose } from '@/types/kertas'

function decodeResourcePath(encodedPath: string): string {
    try {
        return decodeURIComponent(encodedPath)
    } catch {
        return encodedPath
    }
}

function getLinkedResources(content: string, resources: Resource[]): Resource[] {
    const referencedPaths = new Set<string>()
    for (const match of content.matchAll(/resource:\/\/([^\s)]+)/g)) {
        referencedPaths.add(decodeResourcePath(match[1]))
    }
    return resources.filter((resource) => referencedPaths.has(resource.storage_path))
}

function removeResourceReferenceFromText(content: string, storagePath: string): string {
    return content.replace(/!?\[((?:\\.|[^\]])*)\]\(resource:\/\/([^\s)]+)\)/g, (reference, _label: string, encodedPath: string) =>
        decodeResourcePath(encodedPath) === storagePath ? '' : reference,
    )
}

function useDelayedPresence<T>(value: T | null, duration = 220) {
    const [item, setItem] = useState(value)
    const [visible, setVisible] = useState(value !== null)
    const hasItem = useRef(value !== null)

    useEffect(() => {
        let timeoutId: number | undefined
        let frameId: number | undefined
        let showFrameId: number | undefined

        if (value !== null) {
            frameId = window.requestAnimationFrame(() => {
                const wasPresent = hasItem.current
                hasItem.current = true
                setItem(value)
                if (wasPresent) return
                setVisible(false)
                showFrameId = window.requestAnimationFrame(() => setVisible(true))
            })
        } else {
            if (hasItem.current) {
                frameId = window.requestAnimationFrame(() => setVisible(false))
                const exitDelay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration
                timeoutId = window.setTimeout(() => {
                    hasItem.current = false
                    setItem(null)
                }, exitDelay)
            }
        }

        return () => {
            if (timeoutId !== undefined) window.clearTimeout(timeoutId)
            if (frameId !== undefined) window.cancelAnimationFrame(frameId)
            if (showFrameId !== undefined) window.cancelAnimationFrame(showFrameId)
        }
    }, [duration, value])

    return { item, visible }
}

type ModalsProps = {
    selectedMemo: Memo | null
    setSelectedMemo: Dispatch<SetStateAction<Memo | null>>
    editingMemo: boolean
    setEditingMemo: Dispatch<SetStateAction<boolean>>
    editContent: string
    setEditContent: Dispatch<SetStateAction<string>>
    editRichRef: RefObject<RichMarkdownEditorHandle | null>
    onPasteFiles: (files: File[]) => void
    onEditorFocus: () => void
    openUploadPicker: (purpose: UploadPurpose, imagesOnly?: boolean) => void
    insertSnippet: (snippet: string) => void
    handleSaveMemoEdit: (event: FormEvent, draftContent: string) => void
    handleToggleChecklist: (memoId: string, content: string, lineNumber: number, checked: boolean, updatedAt?: string | null) => void
    resources: Resource[]
    checklistSavingIds: Set<string>
    labels: AppLabels
    error: string | null
    getMemoDisplayContent: (content: string) => string
    deleteTarget: DeleteTarget | null
    setDeleteTarget: Dispatch<SetStateAction<DeleteTarget | null>>
    confirmLoading: boolean
    handleConfirmDelete: () => Promise<void>
    deleteResourceName: string | null
}

export default function Modals({
    selectedMemo,
    setSelectedMemo,
    editingMemo,
    setEditingMemo,
    editContent,
    setEditContent,
    editRichRef,
    onPasteFiles,
    onEditorFocus,
    openUploadPicker,
    insertSnippet,
    handleSaveMemoEdit,
    handleToggleChecklist,
    resources,
    checklistSavingIds,
    labels,
    error,
    getMemoDisplayContent,
    deleteTarget,
    setDeleteTarget,
    confirmLoading,
    handleConfirmDelete,
    deleteResourceName,
}: ModalsProps) {
    const { item: displayedMemo, visible: memoVisible } = useDelayedPresence(selectedMemo)
    const { item: displayedDeleteTarget, visible: confirmVisible } = useDelayedPresence(deleteTarget)
    const modalMemo = displayedMemo
    const modalDeleteTarget = displayedDeleteTarget
    const memoBackdropTargetRef = useRef<EventTarget | null>(null)
    const confirmBackdropTargetRef = useRef<EventTarget | null>(null)
    const [editTab, setEditTab] = useState<'write' | 'preview'>('write')
    const [prevEditingMemo, setPrevEditingMemo] = useState(editingMemo)
    const [previewingResource, setPreviewingResource] = useState<Resource | null>(null)
    const editLinkedResources = useMemo(() => getLinkedResources(editContent, resources), [editContent, resources])
    useVisualViewportVars(Boolean(selectedMemo))
    useBackLayer(Boolean(selectedMemo), () => setSelectedMemo(null))
    useBackLayer(Boolean(selectedMemo) && editingMemo, () => {
        if (!selectedMemo) return
        editRichRef.current?.flushChange()
        setEditContent(selectedMemo.content)
        setEditingMemo(false)
    })
    useBackLayer(deleteTarget !== null && !confirmLoading, () => setDeleteTarget(null))

    if (prevEditingMemo !== editingMemo) {
        setPrevEditingMemo(editingMemo)
        if (!editingMemo && editTab !== 'write') {
            setEditTab('write')
        }
    }
    useEffect(() => {
        if (!selectedMemo) return

        const handleEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return
            if (previewingResource) {
                setPreviewingResource(null)
                return
            }
            setSelectedMemo(null)
        }

        window.addEventListener('keydown', handleEscape)
        return () => window.removeEventListener('keydown', handleEscape)
    }, [previewingResource, selectedMemo, setSelectedMemo])

    const isMoveToTrash = modalDeleteTarget?.type === 'moveToTrash'
    const confirmTitle = !modalDeleteTarget
        ? ''
        : isMoveToTrash
            ? labels.confirmMoveToTrashTitle
            : modalDeleteTarget.type === 'memo'
                ? labels.confirmDeleteNoteTitle
                : modalDeleteTarget.type === 'resource'
                    ? labels.confirmDeleteAttachmentTitle
                    : labels.confirmEmptyTrashTitle
    const confirmDescription = !modalDeleteTarget
        ? ''
        : isMoveToTrash
            ? labels.confirmMoveToTrashDescription
            : modalDeleteTarget.type === 'memo'
                ? labels.confirmDeleteNoteDescription
                : modalDeleteTarget.type === 'resource'
                    ? labels.confirmDeleteAttachmentDescription.replace('{name}', deleteResourceName ?? '')
                    : labels.confirmEmptyTrashDescription
    const confirmActionLabel = !modalDeleteTarget
        ? ''
        : confirmLoading
            ? (isMoveToTrash
                ? labels.moving
                : labels.deleting)
            : isMoveToTrash
                ? labels.move
                : modalDeleteTarget.type === 'emptyTrash'
                    ? labels.emptyTrash
                    : labels.delete

    return (
        <>
            {modalMemo && (
                <div
                    role="presentation"
                    onMouseDown={(event) => {
                        memoBackdropTargetRef.current = event.target
                    }}
                    onClick={(event) => {
                        if (
                            memoBackdropTargetRef.current === event.currentTarget &&
                            event.target === event.currentTarget
                        ) {
                            setSelectedMemo(null)
                        }
                    }}
                    style={{ top: 'var(--vvt, 0px)', height: 'var(--vvh, 100dvh)' }}
                    className={`fixed inset-x-0 z-50 flex items-end justify-center bg-black/60 p-2 transition-opacity duration-200 sm:items-center sm:p-4 ${memoVisible ? 'opacity-100' : 'opacity-0'}`}
                >
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="memo-detail-title"
                        onClick={(event) => event.stopPropagation()}
                        className={`my-auto w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-4 shadow-xl transition duration-200 sm:p-6 dark:bg-[#18181b] dark:border-zinc-800 ${editingMemo ? 'flex max-h-full min-h-0 flex-col overflow-hidden sm:max-h-[90vh]' : 'flex max-h-[80dvh] min-h-0 flex-col overflow-hidden sm:max-h-[85dvh]'} ${memoVisible ? 'translate-y-0 scale-100' : 'translate-y-2 scale-[.98]'}`}
                    >
                        <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <h2 id="memo-detail-title" className="text-lg font-semibold text-gray-800 dark:text-zinc-100">
                                    {editingMemo ? labels.edit : labels.memos}
                                </h2>
                                {editingMemo && (
                                    <div className="flex rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-800">
                                        <button
                                            type="button"
                                            onClick={() => setEditTab('write')}
                                            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                                                editTab === 'write'
                                                    ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-900 dark:text-zinc-100'
                                                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                                            }`}
                                        >
                                            {labels.write}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                editRichRef.current?.flushChange()
                                                setEditTab('preview')
                                            }}
                                            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                                                editTab === 'preview'
                                                    ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-900 dark:text-zinc-100'
                                                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                                            }`}
                                        >
                                            {labels.preview}
                                        </button>
                                    </div>
                                )}
                            </div>
                            <button
                                type="button"
                                aria-label={labels.close}
                                onClick={() => setSelectedMemo(null)}
                                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 dark:text-zinc-400"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        {error && (
                            <p role="alert" className="mb-4 shrink-0 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                                {error}
                            </p>
                        )}

                        {editingMemo ? (
                            <form
                                onSubmit={(event) => handleSaveMemoEdit(event, editRichRef.current?.flushChange() ?? editContent)}
                                className="flex min-h-0 flex-1 flex-col"
                            >
                                <div className={`flex min-h-0 flex-1 flex-col ${editTab === 'write' ? '' : 'hidden'}`}>
                                    <div className="h-[calc(var(--vvh,100dvh)*0.5)] max-h-[calc(var(--vvh,100dvh)*0.5)] min-h-0 w-full flex-1 overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-900 focus-within:ring-2 focus-within:ring-zinc-400 sm:h-[60vh] sm:max-h-[60vh] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus-within:ring-zinc-600">
                                        <RichMarkdownEditor
                                            ref={editRichRef}
                                            value={editContent}
                                            onChange={setEditContent}
                                            resources={resources}
                                            placeholder={labels.memoPlaceholder}
                                            ariaLabel={labels.memos}
                                            variant="modal"
                                            onFocus={onEditorFocus}
                                            onPasteFiles={onPasteFiles}
                                            className="min-h-full text-sm leading-6"
                                        />
                                    </div>
                                </div>
                                {editTab === 'write' && editLinkedResources.length > 0 && (
                                    <section aria-label={labels.resources} className="mt-2 shrink-0 rounded-2xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
                                        <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                                            <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                                                {labels.resources} <span className="font-normal text-zinc-400">({editLinkedResources.length})</span>
                                            </p>
                                        </div>
                                        <div className="grid max-h-36 grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 overflow-y-auto pr-1 sm:max-h-40">
                                            {editLinkedResources.map((resource) => {
                                                const imageResource = isImageResource(resource.mime_type, resource.filename)
                                                return (
                                                    <div key={resource.id} className="group relative min-w-0 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:border-zinc-400 hover:shadow-sm dark:border-zinc-700 dark:bg-zinc-950 dark:hover:border-zinc-500">
                                                        {imageResource && resource.signedUrl ? (
                                                            <button type="button" onClick={() => setPreviewingResource(resource)} title={resource.filename} aria-label={`${labels.imageAttachmentAlt}: ${resource.filename}`} className="block w-full overflow-hidden bg-zinc-100 dark:bg-zinc-900">
                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                <img src={resource.signedUrl} alt={resource.filename} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]" />
                                                            </button>
                                                        ) : (
                                                            <a href={resource.signedUrl} target="_blank" rel="noreferrer" title={resource.filename} className="flex aspect-[4/3] items-center justify-center bg-zinc-100 text-zinc-500 transition hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800">
                                                                <Paperclip className="h-6 w-6" />
                                                            </a>
                                                        )}
                                                        <div className="flex min-w-0 items-center gap-1 px-1.5 py-1.5">
                                                            <a href={resource.signedUrl} target="_blank" rel="noreferrer" title={resource.filename} className="min-w-0 flex-1 truncate text-[10px] font-medium text-zinc-700 hover:underline dark:text-zinc-200">
                                                                {resource.filename}
                                                            </a>
                                                            <button type="button" onClick={() => {
                                                                editRichRef.current?.flushChange()
                                                                setEditContent((current) => removeResourceReferenceFromText(current, resource.storage_path))
                                                            }} title={labels.removeResourceFromMemo} aria-label={`${labels.removeResourceFromMemo}: ${resource.filename}`} className="shrink-0 rounded-md p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-400">
                                                                <X className="h-3.5 w-3.5" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </section>
                                )}
                                <div
                                    className={`h-[calc(var(--vvh,100dvh)*0.5)] max-h-[calc(var(--vvh,100dvh)*0.5)] min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-3 sm:h-[60vh] sm:max-h-[60vh] dark:border-zinc-700 dark:bg-zinc-900/50 ${
                                        editTab === 'preview' ? 'block' : 'hidden'
                                    }`}
                                >
                                    {hasMeaningfulMarkdownContent(editContent) ? (
                                        <MarkdownContent
                                            content={getMemoDisplayContent(editContent)}
                                            variant="modal"
                                            labels={labels}
                                            onToggleChecklist={(lineNumber, checked) => {
                                                setEditContent((prev) => replaceChecklistItem(prev, lineNumber, checked) ?? prev)
                                            }}
                                        />
                                    ) : (
                                        <p className="text-sm italic text-zinc-400 dark:text-zinc-500">
                                            {labels.noPreviewContent}
                                        </p>
                                    )}
                                </div>
                                <div className="mt-2 flex shrink-0 flex-nowrap items-center gap-1.5 border-t border-zinc-100 pt-2 sm:mt-3 sm:gap-3 sm:pt-3 dark:border-zinc-800">
                                    <div className="min-w-0 flex-1 overflow-x-auto">
                                        {editTab === 'write' ? (
                                            <EditorToolbar
                                                uploadPurpose="edit"
                                                openUploadPicker={openUploadPicker}
                                                insertSnippet={insertSnippet}
                                                onEditorFocus={onEditorFocus}
                                                labels={labels}
                                            />
                                        ) : (
                                            <div />
                                        )}
                                    </div>
                                    <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                editRichRef.current?.flushChange()
                                                setEditContent(modalMemo.content)
                                                setEditingMemo(false)
                                            }}
                                            className="shrink-0 whitespace-nowrap rounded-xl border border-zinc-200 px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 sm:px-4 sm:py-2 sm:text-sm dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                                        >
                                            {labels.cancel}
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={!editContent.trim()}
                                            className="shrink-0 whitespace-nowrap rounded-xl bg-zinc-900 px-2 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 sm:px-4 sm:py-2 sm:text-sm dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                                        >
                                            <span className="sm:hidden">{labels.saveShort}</span>
                                            <span className="hidden sm:inline">{labels.save}</span>
                                        </button>
                                    </div>
                                </div>
                            </form>
                        ) : (
                            <div className="flex min-h-0 flex-1 flex-col">
                                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                                    <div className="space-y-5">
                                        {modalMemo.tags.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                                {modalMemo.tags.map((tag) => (
                                                    <span key={tag} className="rounded-full bg-zinc-100 border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300">
                                                        #{tag}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            {modalMemo.archived && (
                                                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400">{labels.archived}</span>
                                            )}
                                        </div>
                                        <MarkdownContent
                                            content={getMemoDisplayContent(modalMemo.content)}
                                            variant="modal"
                                            labels={labels}
                                            checklistDisabled={Boolean(modalMemo.deleted_at) || checklistSavingIds.has(modalMemo.id)}
                                            onToggleChecklist={(lineNumber, checked) => {
                                                handleToggleChecklist(modalMemo.id, modalMemo.content, lineNumber, checked, modalMemo.updated_at)
                                            }}
                                        />
                                        <div className="space-y-1 border-t border-zinc-100 dark:border-zinc-800 pt-3 text-xs text-zinc-500 dark:text-zinc-400">
                                            <p>
                                                {labels.createdAt}:{' '}
                                                {new Date(modalMemo.created_at).toLocaleString(labels.dateLocale)}
                                            </p>
                                            <p>
                                                {labels.updatedAt}:{' '}
                                                {modalMemo.updated_at
                                                    ? new Date(modalMemo.updated_at).toLocaleString(labels.dateLocale)
                                                    : labels.notUpdated}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-4 flex shrink-0 justify-end border-t border-zinc-100 pt-3 dark:border-zinc-800">
                                    <button
                                        type="button"
                                        onClick={() => setEditingMemo(true)}
                                        className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                                    >
                                        <Pencil className="h-4 w-4" />{labels.edit}
                                    </button>
                                </div>
                            </div>
                        )}
                    </section>
                </div>
            )}

            {previewingResource?.signedUrl && (
                <div
                    role="presentation"
                    onClick={() => setPreviewingResource(null)}
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-8"
                >
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-label={`${labels.imageAttachmentAlt}: ${previewingResource.filename}`}
                        onClick={(event) => event.stopPropagation()}
                        className="relative flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl"
                    >
                        <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
                            <p className="min-w-0 truncate text-sm font-medium">{previewingResource.filename}</p>
                            <button
                                type="button"
                                aria-label={labels.close}
                                onClick={() => setPreviewingResource(null)}
                                className="shrink-0 rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2 pb-2 sm:px-4 sm:pb-4">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={previewingResource.signedUrl} alt={previewingResource.filename} className="max-h-[calc(100dvh-7rem)] max-w-full rounded-lg object-contain" />
                        </div>
                    </section>
                </div>
            )}

            {modalDeleteTarget && (
                <div
                    role="presentation"
                    onMouseDown={(event) => {
                        confirmBackdropTargetRef.current = event.target
                    }}
                    onClick={(event) => {
                        if (
                            !confirmLoading &&
                            confirmBackdropTargetRef.current === event.currentTarget &&
                            event.target === event.currentTarget
                        ) {
                            setDeleteTarget(null)
                        }
                    }}
                    className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 transition-opacity duration-200 ${confirmVisible ? 'opacity-100' : 'opacity-0'}`}
                >
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="delete-confirm-title"
                        onClick={(event) => event.stopPropagation()}
                        className={`w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl transition duration-200 dark:border-zinc-800 dark:bg-[#18181b] ${confirmVisible ? 'translate-y-0 scale-100' : 'translate-y-2 scale-[.98]'}`}
                    >
                        <div className="flex items-start gap-3">
                            <span className="rounded-full bg-red-50 p-2 text-red-600 dark:bg-red-950/30 dark:text-red-400">
                                <AlertTriangle className="h-5 w-5" />
                            </span>
                            <div>
                                <h2 id="delete-confirm-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                                    {confirmTitle}
                                </h2>
                                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                                    {confirmDescription}
                                </p>
                            </div>
                            {error && (
                                <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                                    {error}
                                </p>
                            )}
                        </div>
                        <div className="mt-6 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={confirmLoading}
                                onClick={() => setDeleteTarget(null)}
                                className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            >
                                {labels.cancel}
                            </button>
                            <button
                                type="button"
                                disabled={confirmLoading}
                                onClick={handleConfirmDelete}
                                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {confirmActionLabel}
                            </button>
                        </div>
                    </section>
                </div>
            )}
        </>
    )
}
