// SPDX-License-Identifier: AGPL-3.0-only
// The bar under the drawing for a finger: what the next tap does, or what can be done with what is selected. A finger has no pointer that shows it, and on a
// phone the panels would cover the drawing.
import Icon from '../../components/Icon.jsx'
import {useTranslation} from '../../i18n/I18nProvider.jsx'

/** text, note: what it is about; actions: [{id, icon, label, on, onClick}]; onStop: the cross. */
export default function FingerBar({text, note, actions = [], onStop}) {
    const {t} = useTranslation()
    return (
        <div id="finger-bar" className="ui fingerbar" role="toolbar" aria-label={text}>
            <div className="fingerbar-text" role="status">
                <b>{text}</b>
                {note && <small>{note}</small>}
            </div>
            <button id="finger-stop" type="button" className="fingerbar-stop" aria-label={t('touch.done')} title={t('touch.done')} onClick={onStop}>
                <Icon name="close" size={20} />
            </button>
            {actions.length > 0 && (
                <div className="fingerbar-actions">
                    {actions.map(({id, icon, label, on, onClick}) => (
                        <button key={id} id={id} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={onClick}>
                            <Icon name={icon} size={20} />
                            <span>{label}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
