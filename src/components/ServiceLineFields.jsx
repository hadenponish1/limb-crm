import { Icon } from './icons'
import { SERVICES } from '../lib/store'
import FrequencyPicker from './FrequencyPicker'
import HoursField from './HoursField'

// Editor for a single service line. `line` is the object; `onChange(next)` patches it.
export default function ServiceLineFields({ line, onChange }) {
  const set = (k, v) => onChange({ ...line, [k]: v })
  return (
    <>
      <div className="field">
        <label>Service</label>
        <select value={line.service} onChange={(e) => set('service', e.target.value)}>
          {SERVICES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div className="field">
        <label>Type</label>
        <div className="seg">
          <button type="button" className={line.type === 'recurring' ? 'on' : ''}
            onClick={() => onChange({ ...line, type: 'recurring', frequency: line.frequency || { every: 1, unit: 'week' } })}>
            <Icon.repeat style={{ width: 14, height: 14, verticalAlign: '-2px', marginRight: 6 }} />Recurring
          </button>
          <button type="button" className={line.type === 'project' ? 'on' : ''}
            onClick={() => onChange({ ...line, type: 'project', stage: line.stage || 'draft' })}>
            <Icon.briefcase style={{ width: 14, height: 14, verticalAlign: '-2px', marginRight: 6 }} />Project
          </button>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label>{line.type === 'recurring' ? 'Price / visit' : 'Quoted amount'}</label>
          <input type="number" min="0" step="0.01" value={line.amount} onChange={(e) => set('amount', e.target.value)} placeholder="0" />
        </div>
        {line.type === 'recurring' ? (
          <div className="field">
            <label>Frequency</label>
            <FrequencyPicker value={line.frequency} onChange={(f) => set('frequency', f)} />
          </div>
        ) : (
          <div className="field">
            <label>Stage</label>
            <select value={line.stage || 'quoted'} onChange={(e) => set('stage', e.target.value)}>
              <option value="draft">Draft</option>
              <option value="quoted">Open (sent)</option>
              <option value="won">Won</option>
              <option value="lost">Lost</option>
            </select>
          </div>
        )}
      </div>
      {line.type === 'recurring' && (
        <div className="field-row">
          <div className="field"><label>Preferred time</label><input type="time" value={line.time || '08:00'} onChange={(e) => set('time', e.target.value)} /></div>
          <div className="field"><label>Visit length (hours)</label><HoursField minutes={line.duration || 60} onMinutes={(m) => set('duration', m || 60)} /></div>
        </div>
      )}
    </>
  )
}
