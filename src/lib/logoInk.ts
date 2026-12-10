// Where a crest's visible artwork ("ink") sits inside its image. Our crests carry a lot of
// transparent padding (the 2x PNGs are 128px squares with the art centered in them, anywhere from
// half to nine tenths of the width), so the image's box edge can be well clear of what you see.

export type LogoInk = {
    // the artwork's extent, as fractions of the image's width (left, right) and height (top, bottom)
    left: number
    right: number
    top: number
    bottom: number
    // the image's own width / height
    aspect: number
}

// a pixel counts as ink above this alpha (of 255), so faint antialiasing fringes don't
const INK_ALPHA_THRESHOLD = 16

// enough resolution to place an edge to within a pixel at nav-bar sizes
const MAX_SAMPLE_PX = 256

const inkByUrl = new Map<string, Promise<LogoInk | null>>()

function scanInk(image: HTMLImageElement): LogoInk | null {
    const {naturalWidth, naturalHeight} = image
    if (naturalWidth === 0 || naturalHeight === 0) {
        return null
    }
    const scale = Math.min(1, MAX_SAMPLE_PX / Math.max(naturalWidth, naturalHeight))
    const width = Math.max(1, Math.round(naturalWidth * scale))
    const height = Math.max(1, Math.round(naturalHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', {willReadFrequently: true})
    if (context === null) {
        return null
    }
    context.drawImage(image, 0, 0, width, height)
    // throws if the image came without CORS headers (a tainted canvas); the caller treats that as unknown
    const {data} = context.getImageData(0, 0, width, height)

    let left = width, right = -1, top = height, bottom = -1
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > INK_ALPHA_THRESHOLD) {
                if (x < left) left = x
                if (x > right) right = x
                if (y < top) top = y
                if (y > bottom) bottom = y
            }
        }
    }
    if (right === -1) {
        return null
    }
    return {
        left: left / width,
        right: (right + 1) / width,
        top: top / height,
        bottom: (bottom + 1) / height,
        aspect: naturalWidth / naturalHeight,
    }
}

/**
 * Measures the visible artwork in the image at `url`, or null when it can't: the image failed, has
 * no size, or was served without CORS headers (our own logo endpoint sends them; the NHL's CDN,
 * which the crest fallbacks point at, doesn't). Loads its own CORS copy, so the <img> on screen
 * needn't be one. Cached per URL.
 */
export function measureLogoInk(url: string): Promise<LogoInk | null> {
    let ink = inkByUrl.get(url)
    if (ink === undefined) {
        ink = new Promise((resolve) => {
            const image = new Image()
            image.crossOrigin = 'anonymous'
            image.onload = () => {
                try {
                    resolve(scanInk(image))
                } catch {
                    resolve(null)
                }
            }
            image.onerror = () => resolve(null)
            image.src = url
        })
        inkByUrl.set(url, ink)
    }
    return ink
}

/**
 * How far in from the right edge of a `boxWidth` x `boxHeight` box the artwork's right edge falls,
 * in px, for an image drawn into it with object-fit: contain (centered, scaled to fit).
 */
export function inkRightInsetPx(ink: LogoInk, boxWidth: number, boxHeight: number): number {
    const drawnWidth = Math.min(boxWidth, boxHeight * ink.aspect)
    const drawnLeft = (boxWidth - drawnWidth) / 2
    return boxWidth - (drawnLeft + ink.right * drawnWidth)
}
