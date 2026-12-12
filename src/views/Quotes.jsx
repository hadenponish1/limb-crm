import { useState } from 'react'
import { Icon } from './../components/icons'
import { Kpi, StageBadge } from '../components/ui'
import QuoteModal from '../components/QuoteModal'
import JobModal from '../components/JobModal'
import { money } from '../lib/format'
import { quoteRows, weightedPipeline } from '../lib/metrics'
import { createEstimateSheet, estimatePayload, hasEstimateWebhook, newEstimateId } from '../lib/estimates'

const FILTERS = [
  { id: 'draft', label: 'Draft' },
  { id: 'quoted', label: 'Open' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
  { id: 'all', label: 'All' },
]

function fmtStart(iso) {
  if (!iso) return <span style={{ color: 'var(--muted)' }}>—</span>
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })
}

export default function Quotes({ clients, timeOff = [], addClient, upsertService, removeService, addJob, generateSeries, onOpenClient }) {
  const [filter, setFilter] = useState('quoted')
  const [sort, setSort] = useState({ key: 'startDate', dir: 'asc' })
  const [modal, setModal] = useState(null)       // { editing } for QuoteModal
  const [schedule, setSchedule] = useState(null)  // row to schedule a job for
  const [busyId, setBusyId] = useState(null)     // quote line id currently generating a sheet
  const [err, setErr] = useState('')

  const rows = quoteRows(clients, filter)
  const openPipeline = weightedPipeline(clients)
  const openRows = quoteRows(clients, 'quoted')
  const drafts = quoteRows(clients, 'draft')
  const openPotential = openRows.reduce((s, r) => s + r.amount, 0)

  const sorted = [...rows].sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1
    let av = a[sort.key], bv = b[sort.key]
    if (sort.key === 'name') return dir * String(av).localeCompare(String(bv))
    if (sort.key === 'startDate') { av = av || '9999-99'; bv = bv || '9999-99'; return dir * String(av).localeCompare(String(bv)) }
    return dir * ((av || 0) - (bv || 0))
  })

  const setStage = (row, stage) => upsertService(row.clientId, { ...row.line, stage })
  const markWon = (row) => { setStage(row, 'won'); setSchedule({ ...row, line: { ...row.line, stage: 'won' } }) }
  const del = (row) => { if (window.confirm(`Delete this estimate (${row.desc || row.service}) for ${row.name}?`)) removeService(row.clientId, row.id) }

  // Create a Google Sheets estimate from the template (via the n8n webhook),
  // then save the returned sheet link onto this quote line.
  const makeSheet = async (row) => {
    const client = clients.find((c) => c.id === row.clientId)
    const estimateId = row.line.estimateId || newEstimateId()
    setBusyId(row.id); setErr('')
    try {
      const { url } = await createEstimateSheet(estimatePayload({ estimateId, row, client }))
      upsertService(row.clientId, { ...row.line, estimateId, sheetUrl: url, sheetCreatedAt: new Date().toISOString() })
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      setErr(e.message || 'Could not create the estimate sheet.')
    } finally { setBusyId(null) }
  }

  const th = (key, label, align) => (
    <th onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))}
      style={{ cursor: 'pointer', userSelect: 'none', textAlign: align || 'left', whiteSpace: 'nowrap' }}>
      {label}{sort.key === key ? <span style={{ color: 'var(--muted)' }}> {sort.dir === 'asc' ? '▲' : '▼'}</span> : ''}
    </th>
  )

  return (
    <div className="stack">
      <div className="grid kpi-grid">
        <Kpi label="Drafts" value={drafts.length} icon="pencil" meta={<span style={{ color: 'var(--muted)' }}>{money(drafts.reduce((s, r) => s + r.amount, 0))} not sent yet</span>} />
        <Kpi label="Open estimates" value={openRows.length} icon="quote" meta={<span style={{ color: 'var(--muted)' }}>sent, awaiting a yes/no</span>} />
        <Kpi label="Weighted pipeline" value={money(openPipeline)} icon="trend" meta={<span style={{ color: 'var(--muted)' }}>by your confidence · in projections</span>} />
        <Kpi label="Potential value" value={money(openPotential)} icon="dollar" meta={<span style={{ color: 'var(--muted)' }}>if every open quote lands</span>} />
      </div>

      <div className="card">
        <div className="card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="seg seg-tabs">
            {FILTERS.map((f) => <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}{f.id === 'draft' && drafts.length ? ` (${drafts.length})` : f.id === 'quoted' && openRows.length ? ` (${openRows.length})` : ''}</button>)}
          </div>
          <button className="btn btn-primary" onClick={() => setModal({ editing: null })}><Icon.plus /> New estimate</button>
        </div>
        {err && (
          <div style={{ margin: '0 12px 10px', background: '#fdecea', color: '#9a3b2e', border: '1px solid #f2c8c1', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <span>{err}</span>
            <button className="linklike" style={{ color: '#9a3b2e' }} onClick={() => setErr('')}>dismiss</button>
          </div>
        )}
        <div style={{ padding: '0 12px 12px', overflowX: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                {th('name', 'Client')}
                <th>Estimate</th>
                {th('startDate', 'Est. start')}
                {th('confidence', 'Confidence')}
                {th('amount', 'Ballpark', 'right')}
                {filter === 'all' && <th>Stage</th>}
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b onClick={onOpenClient ? () => onOpenClient(r.clientId) : undefined} style={onOpenClient ? { cursor: 'pointer', color: 'var(--green)' } : undefined}>{r.name}</b>
                    {r.source ? <span className="badge src" style={{ marginLeft: 8, background: '#e7edf6', color: '#3a5f8a' }}>{r.source}</span> : null}
                  </td>
                  <td>
                    <div>{r.desc || r.service}</div>
                    {r.desc && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.service}</div>}
                  </td>
                  <td>{fmtStart(r.startDate)}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 44, height: 6, borderRadius: 3, background: '#e8e2d3', overflow: 'hidden' }}>
                        <div style={{ width: `${r.confidence}%`, height: '100%', background: 'var(--green)' }} />
                      </div>
                      <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{r.confidence}%</span>
                    </div>
                  </td>
                  <td className="money" style={{ textAlign: 'right' }}>
                    {money(r.amount)}
                    {r.stage === 'quoted' && <div style={{ fontSize: 12, color: 'var(--muted)' }}>≈ {money(r.weighted)} weighted</div>}
                  </td>
                  {filter === 'all' && <td><StageBadge stage={r.stage} /></td>}
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                      {r.stage === 'draft' && <button className="btn btn-sm btn-primary" title="Move to Open and record today as the sent date" onClick={() => setStage(r, 'quoted')}>Mark sent</button>}
                      {r.stage === 'quoted' && <button className="btn btn-sm btn-primary" onClick={() => markWon(r)}>Mark won</button>}
                      {r.stage === 'quoted' && <button className="btn btn-sm btn-ghost" onClick={() => setStage(r, 'lost')}>Lost</button>}
                      {r.stage === 'won' && <button className="btn btn-sm btn-primary" onClick={() => setSchedule(r)}>Schedule</button>}
                      {r.stage === 'lost' && <button className="btn btn-sm btn-ghost" onClick={() => setStage(r, 'quoted')}>Reopen</button>}
                      {r.line.sheetUrl ? (
                        <a className="icon-btn" title="Open estimate sheet" href={r.line.sheetUrl} target="_blank" rel="noreferrer"><Icon.external style={{ width: 16, height: 16 }} /></a>
                      ) : (
                        <button className="icon-btn" disabled={!hasEstimateWebhook() || busyId === r.id}
                          title={hasEstimateWebhook() ? 'Create a Google Sheets estimate for this client' : 'Set VITE_ESTIMATE_WEBHOOK_URL to enable estimate sheets'}
                          onClick={() => makeSheet(r)}>
                          {busyId === r.id ? <span style={{ fontSize: 11, fontWeight: 700 }}>…</span> : <Icon.quote style={{ width: 16, height: 16 }} />}
                        </button>
                      )}
                      <button className="icon-btn" title="Edit" onClick={() => setModal({ editing: { clientId: r.clientId, service: r.line } })}><Icon.pencil style={{ width: 16, height: 16 }} /></button>
                      <button className="icon-btn" title="Delete" onClick={() => del(r)}><Icon.trash style={{ width: 16, height: 16 }} /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr><td colSpan={filter === 'all' ? 7 : 6} className="empty" style={{ padding: 34 }}>
                  {filter === 'quoted' ? 'No open estimates. Drafts move here when you mark them sent.' : filter === 'draft' ? 'No drafts. Click “New estimate” to ballpark a project.' : `No ${filter === 'all' ? '' : filter + ' '}estimates yet.`}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modal && <QuoteModal clients={clients} editing={modal.editing} onSaved={(stage) => { if (filter !== 'all') setFilter(stage) }} onClose={() => setModal(null)} addClient={addClient} upsertService={upsertService} />}
      {schedule && (
        <JobModal
          clients={clients}
          timeOff={timeOff}
          lockClientId={schedule.clientId}
          initialServiceId={schedule.id}
          initialJobType="oneoff"
          initialDate={schedule.startDate || undefined}
          onClose={() => setSchedule(null)}
          addJob={addJob}
          upsertService={upsertService}
          generateSeries={generateSeries}
        />
      )}
    </div>
  )
}
