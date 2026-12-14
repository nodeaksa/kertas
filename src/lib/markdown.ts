export function replaceChecklistItem(
    content: string,
    lineNumber: number,
    checked: boolean,
): string | null {
    const lines = content.split('\n')
    const lineIndex = lineNumber - 1
    const line = lines[lineIndex]
    if (line === undefined) return null

    const taskMatch = line.match(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)[ xX](\])/)
    if (!taskMatch) return null

    lines[lineIndex] = line.replace(taskMatch[0], `${taskMatch[1]}${checked ? 'x' : ' '}${taskMatch[2]}`)
    return lines.join('\n')
}

export function replaceResourceReferences(
    content: string,
    getUrl: (path: string) => string | undefined,
): string {
    return content.replace(/resource:\/\/([^\s)]+)/g, (reference, encodedPath: string) => {
        try {
            const url = getUrl(decodeURIComponent(encodedPath))
            return url ?? reference
        } catch {
            return reference
        }
    })
}

export const PRESERVED_EMPTY_PARAGRAPH_MARKER = '\u200B'

// Markdown parsers collapse repeated blank lines, so add invisible paragraph
// markers only to parser/renderer input; keep the returned display string unsaved.
export function preserveMarkdownBlankLines(content: string): string {
    const lines = content.split('\n')
    const output: string[] = []
    let fenceCharacter: '`' | '~' | null = null
    let fenceLength = 0

    for (let index = 0; index < lines.length;) {
        const line = lines[index]

        if (fenceCharacter) {
            output.push(line)
            const closingFence = line.match(/^ {0,3}(`+|~+)[ \t]*$/)
            if (
                closingFence &&
                closingFence[1][0] === fenceCharacter &&
                closingFence[1].length >= fenceLength
            ) {
                fenceCharacter = null
                fenceLength = 0
            }
            index += 1
            continue
        }

        const openingFence = line.match(/^ {0,3}(`{3,}|~{3,})/)
        if (openingFence) {
            output.push(line)
            fenceCharacter = openingFence[1][0] as '`' | '~'
            fenceLength = openingFence[1].length
            index += 1
            continue
        }

        if (line !== '') {
            output.push(line)
            index += 1
            continue
        }

        let end = index
        while (end < lines.length && lines[end] === '') end += 1
        const blankLineCount = end - index
        const hasContentBefore = output.some((previousLine) => previousLine !== '')
        const hasContentAfter = end < lines.length

        if (!hasContentBefore && hasContentAfter) {
            for (let count = 0; count < blankLineCount; count += 1) {
                output.push(PRESERVED_EMPTY_PARAGRAPH_MARKER, '')
            }
        } else if (hasContentBefore && !hasContentAfter) {
            const preservedCount = Math.floor(blankLineCount / 2)
            const remainingLineBreaks = blankLineCount % 2
            if (preservedCount === 0) {
                output.push(...lines.slice(index, end))
            } else {
                for (let count = 0; count < preservedCount; count += 1) {
                    output.push('', PRESERVED_EMPTY_PARAGRAPH_MARKER)
                }
                for (let count = 0; count < remainingLineBreaks; count += 1) output.push('')
            }
        } else if (hasContentBefore && hasContentAfter && blankLineCount > 1) {
            output.push('')
            for (let count = 1; count < blankLineCount; count += 1) {
                output.push(PRESERVED_EMPTY_PARAGRAPH_MARKER, '')
            }
        } else {
            output.push(...lines.slice(index, end))
        }

        index = end
    }

    return output.join('\n')
}

export function hasMeaningfulMarkdownContent(content: string): boolean {
    return content.replaceAll(PRESERVED_EMPTY_PARAGRAPH_MARKER, '').trim().length > 0
}
