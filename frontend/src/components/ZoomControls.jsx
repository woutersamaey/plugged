// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
import {useTranslation} from '../i18n/I18nProvider.jsx'

export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6]

/** − 100% + buttons; `idPrefix` makes their ids unique on the page (e.g. 'eds-zoom-1' -> eds-zoom-1-out, -reset, -in). */
export default function ZoomControls({zoom, setZoom, idPrefix, className = 'ui zoomctl', children}) {
    const {t} = useTranslation()
    // (a pinch leaves a zoom between two levels)
    const larger = ZOOM_LEVELS.find((level) => level > zoom + 0.01),
        smaller = ZOOM_LEVELS.findLast((level) => level < zoom - 0.01)
    return (
        <div className={className}>
            {children}
            <button
                id={idPrefix + '-out'}
                title={t('zoom.out')}
                disabled={!smaller}
                onClick={() => setZoom(smaller)}
            >
                −
            </button>
            <button id={idPrefix + '-reset'} title={t('zoom.reset')} onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
            </button>
            <button
                id={idPrefix + '-in'}
                title={t('zoom.in')}
                disabled={!larger}
                onClick={() => setZoom(larger)}
            >
                +
            </button>
        </div>
    )
}
