const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
    avif: 'image/avif',
    bmp: 'image/bmp',
    gif: 'image/gif',
    heic: 'image/heic',
    heif: 'image/heif',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    png: 'image/png',
    svg: 'image/svg+xml',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    webp: 'image/webp',
}

export function isImageResource(mimeType: string | null | undefined, filename: string): boolean {
    if (mimeType?.toLowerCase().startsWith('image/')) return true
    const extension = filename.split('.').pop()?.toLowerCase()
    return Boolean(extension && IMAGE_MIME_BY_EXTENSION[extension])
}

export async function detectImageMimeType(file: File): Promise<string | null> {
    const declaredMimeType = file.type.trim().toLowerCase()
    if (declaredMimeType.startsWith('image/')) return declaredMimeType

    const extension = file.name.split('.').pop()?.toLowerCase()
    const extensionMimeType = extension ? IMAGE_MIME_BY_EXTENSION[extension] : undefined
    if (extensionMimeType) return extensionMimeType

    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
    const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))

    if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
    if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return 'image/gif'
    if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
    if (bytes.length >= 2 && ascii(0, 2) === 'BM') return 'image/bmp'
    if (bytes.length >= 4 && (ascii(0, 4) === 'II*\u0000' || ascii(0, 4) === 'MM\u0000*')) return 'image/tiff'
    if (bytes.length >= 12 && ascii(4, 8) === 'ftyp') {
        const brand = ascii(8, 12).toLowerCase()
        if (brand === 'avif' || brand === 'avis') return 'image/avif'
        if (/^hei[cfmx]$/.test(brand) || brand === 'mif1' || brand === 'msf1') return 'image/heif'
    }

    return null
}
