import { useState, useEffect, useRef } from 'react'
import { Icon } from './icons'
import { Avatar, StatusBadge, SourceBadge, TypeBadge, StageBadge } from './ui'
import { blankService, freqLabel, isoLocal, SOURCES, useStore } from '../lib/store'
import ServiceLineFields from './ServiceLineFields'
import TasksSection from './TasksSection'
import JobModal from './JobModal'
import JobDetail from './JobDetail'
import QuoteModal from './QuoteModal'
import RescheduleModal from './RescheduleModal'
import PropertyMap from './PropertyMap'
import { DocList, DropZone, Lightbox, LinkForm, PhotoGrid, PhotosTab, PickButton, UploadStatus, docsOf, photosOf, useUploads } from './ClientFiles'
import { geocode } from '../lib/geocode'
import { directionsUrl } from '../lib/maps'
import { money, dayParts, fmtDate, fmtTime } from '../lib/format'
import { clientMRR, clientStats, projectLines } from '../lib/metrics'
import { isQuoteLine, quoteDate } from '../lib/quotes'
import { googleCalendarUrl } from '../lib/calendar'

const FIELDS = ['name', 'contact', 'phone', 'email', 'address', 'status', 'source', 'services']
const STAGE_ORDER = { quoted: 0, draft: 1, won: 2, lost: 3 }
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// Everything about one client. Overview shows the property, money, photos, estimates, visits
// and notes at a glance; the other tabs are the full lists and the edit form.
export default function ClientDrawer({ client, onClose, focusTaskId }) {
  const store = useStore()
  const { clients, jobs, timeOff = [], files = [], addJob, deleteJob, updateJob, updateClient, upsertService } = store
  const [tab, setTabId] = useState('overview')
  const panel = useRef(null)
  const tabBar = useRef(null)
  // On a phone the header scrolls away, so start each tab at its top, just under the tab bar.
  const setTab = (id) => {
    setTabId(id)
    const top = Math.ceil(tabBar.current?.offsetTop ?? 0)
    if (panel.current?.scrollTop > top) panel.current.scrollTop = top
  }
  const [f, setF] = useState(client)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [openLine, setOpenLine] = useState(null)
  const [sched, setSched] = useState(null)     // { jobType, serviceId } | null
  const [resched, setResched] = useState(null) // serviceId | null
  const [quote, setQuote] = useState(null)     // { line } to edit, {} for a new estimate
  const [jobId, setJobId] = useState(null)
  const [photoId, setPhotoId] = useState(null)
  const uploads = useUploads(client.id)

  useEffect(() => { setF(client); setDirty(false); setOpenLine(null); setTabId('overview') }, [client.id])
  // Keep the form synced with the store whenever there are no pending local edits
  // (e.g. after scheduling a job adds a new service line to this client).
  useEffect(() => { if (!dirty) setF(client) }, [client])

  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setDirty(true) }
  const touch = (next) => { setF(next); setDirty(true) }
  const updateLine = (id, next) => touch({ ...f, services: f.services.map((s) => (s.id === id ? next : s)) })
  const addLine = () => { const line = blankService(); touch({ ...f, services: [...(f.services || []), line] }); setOpenLine(line.id) }
  const removeLine = (id) => touch({ ...f, services: f.services.filter((s) => s.id !== id) })

  // Only what the form edits. Notes, reminders, the hourly rate and the map pin save on their own.
  // Amounts are typed as text (to allow decimals), so turn them back into numbers. A new address
  // drops the old pin; it's looked up again here or by AutoGeocoder.
  function formPatch() {
    const patch = Object.fromEntries(FIELDS.map((k) => [k, f[k]]))
    patch.services = (f.services || []).map((s) => ({ ...s, amount: Number(s.amount) || 0 }))
    if ((f.address || '') !== (client.address || '')) { patch.lat = null; patch.lng = null }
    return patch
  }
  // Save unsaved edits before opening a dialog that also writes to this client.
  function commit() {
    if (dirty) updateClient(client.id, formPatch())
    setDirty(false)
  }
  async function save() {
    setSaving(true)
    const patch = formPatch()
    if ('lat' in patch && f.address) {
      const coords = await geocode(f.address)
      if (coords) { patch.lat = coords.lat; patch.lng = coords.lng }
    }
    updateClient(client.id, patch)
    setDirty(false)
    setSaving(false)
  }

  function close() {
    if (uploads.busy && !window.confirm('Photos are still uploading. They’ll keep going if you close this, but you won’t see if one fails. Close anyway?')) return
    onClose()
  }
  function remove() {
    const n = files.filter((x) => x.clientId === client.id).length
    if (!window.confirm(`Delete this client and their jobs${n ? `, plus the ${n === 1 ? 'photo or file' : `${n} photos and files`} saved here` : ''}? This can’t be undone.`)) return
    store.deleteClient(client.id)
    onClose()
  }

  const openScheduler = (opts) => { commit(); setSched(opts || {}) }
  const openQuote = (q) => { commit(); setQuote(q) }

  const today = isoLocal(new Date())
  const clientJobs = jobs.filter((j) => j.clientId === client.id).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
  const upcoming = clientJobs.filter((j) => j.date >= today)
  const past = clientJobs.filter((j) => j.date < today).reverse()
  const photos = photosOf(files, client.id)
  const docs = docsOf(files, client.id)
  const quotes = projectLines(client).filter((l) => isQuoteLine(l) || l.sheetUrl)
    .sort((a, b) => STAGE_ORDER[a.stage || 'quoted'] - STAGE_ORDER[b.stage || 'quoted'] || (quoteDate(b, client) || '').localeCompare(quoteDate(a, client) || ''))
  const job = jobs.find((j) => j.id === jobId)

  const TABS = [
    ['overview', 'Overview'],
    ['photos', 'Photos', photos.length],
    ['files', 'Estimates & files', quotes.length + docs.length],
    ['jobs', 'Services & jobs', (client.services || []).length],
    ['details', 'Details'],
  ]

  return (
    <>
      <div className="drawer-overlay" onClick={close}>
        <aside ref={panel} className="drawer wide" onClick={(e) => e.stopPropagation()} aria-label={`${client.name} details`}>
          <div className="drawer-head cl-head">
            <Avatar name={f.name || client.name} service={client.services?.[0]?.service} />
            <div className="cl-id">
              <div className="cl-name"><h2>{client.name}</h2><StatusBadge status={client.status} /><SourceBadge source={client.source} /></div>
              <div className="cl-contact">
                {client.contact && client.contact !== client.name && <span>{client.contact}</span>}
                {client.phone && <a href={`tel:${client.phone.replace(/[^\d+]/g, '')}`}><Icon.phone />{client.phone}</a>}
                {client.phone && <a href={`sms:${client.phone.replace(/[^\d+]/g, '')}`}><Icon.message />Text</a>}
                {client.email && <a href={`mailto:${client.email}`}><Icon.mail />{client.email}</a>}
                {!client.phone && !client.email && <button type="button" className="linklike" onClick={() => setTab('details')}>Add phone or email</button>}
              </div>
            </div>
            <button type="button" className="icon-btn" onClick={close} aria-label="Close"><Icon.x /></button>
          </div>

          <Stats key={client.id} client={client} store={store} />

          <div ref={tabBar} className="cl-tab-anchor" />
          <div className="cl-tabs" role="tablist">
            {TABS.map(([id, label, n]) => (
              <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}{n ? <i>{n}</i> : null}</button>
            ))}
          </div>

          <div className="drawer-body cl-body" key={tab}>
            {tab === 'overview' && (
              <div className="cl-grid">
                <div className="cl-col">
                  <PropertyPanel client={client} updateClient={updateClient} onEdit={() => setTab('details')} />
                  <section className="card cl-pad cl-tasks">
                    <TasksSection key={client.id} client={client} addTask={store.addTask} updateTask={store.updateTask} toggleTask={store.toggleTask} deleteTask={store.deleteTask} focusTaskId={focusTaskId} />
                  </section>
                  <Notes key={`n-${client.id}`} client={client} addNote={store.addNote} deleteNote={store.deleteNote} />
                </div>
                <div className="cl-col">
                  <section className="card panel cl-photos">
                    <div className="panel-head">
                      <div className="card-title">Photos</div>
                      {photos.length > 0 && <button type="button" className="linklike" onClick={() => setTab('photos')}>See all {photos.length}</button>}
                    </div>
                    <DropZone uploads={uploads} photos>
                      <div className="cl-pad">
                        <UploadStatus uploads={uploads} />
                        {photos.length > 0
                          ? <PhotoGrid photos={photos.slice(0, 6)} more={photos.length - 6} onOpen={setPhotoId} />
                          : <p className="cl-none">No photos of this property yet.</p>}
                        <PickButton uploads={uploads} photos className="btn btn-ghost btn-sm"><Icon.plus /> Add photos</PickButton>
                      </div>
                    </DropZone>
                  </section>
                  <section className="card panel cl-quotes">
                    <div className="panel-head">
                      <div className="card-title">Estimates &amp; files</div>
                      <button type="button" className="linklike" onClick={() => setTab('files')}>{quotes.length + docs.length > 5 ? `See all ${quotes.length + docs.length}` : 'Add or manage'}</button>
                    </div>
                    {quotes.slice(0, 5).map((l) => <QuoteRow key={l.id} line={l} client={client} onEdit={() => openQuote({ line: l })} />)}
                    <DocList docs={docs.slice(0, Math.max(0, 5 - quotes.length))} />
                    {quotes.length + docs.length === 0 && <p className="panel-empty">No estimates, proposals or links yet.</p>}
                  </section>
                  <section className="card panel cl-jobs">
                    <div className="panel-head">
                      <div className="card-title">Coming up</div>
                      <button type="button" className="linklike" onClick={() => setTab('jobs')}>All jobs</button>
                    </div>
                    {upcoming.slice(0, 4).map((j) => <JobRow key={j.id} job={j} onOpen={() => setJobId(j.id)} />)}
                    {upcoming.length === 0 && <p className="panel-empty">Nothing scheduled.{past[0] ? ` Last job was ${fmtDate(past[0].date, { month: 'short', day: 'numeric', year: 'numeric' })}.` : ''}</p>}
                    <div className="cl-pad"><button type="button" className="btn btn-ghost btn-sm" onClick={() => openScheduler({})}><Icon.plus /> Schedule job</button></div>
                  </section>
                </div>
              </div>
            )}

            {tab === 'photos' && <PhotosTab photos={photos} uploads={uploads} onOpen={setPhotoId} />}

            {tab === 'files' && (
              <FilesTab client={client} quotes={quotes} docs={docs} uploads={uploads} addLink={store.addLink} deleteFile={store.deleteFile}
                onNewQuote={() => openQuote({})} onEditQuote={(line) => openQuote({ line })} />
            )}

            {tab === 'jobs' && (
              <div className="cl-grid">
                <div className="cl-col">
                  <div className="cl-sect"><span className="card-title">Services</span><button type="button" className="btn btn-ghost btn-sm" onClick={addLine}><Icon.plus /> Add service</button></div>
                  <div className="stack" style={{ gap: 10 }}>
                    {(f.services || []).map((s) => (
                      <ServiceCard key={s.id} line={s} open={openLine === s.id} jobCount={clientJobs.filter((j) => j.serviceId === s.id).length}
                        onToggle={() => setOpenLine(openLine === s.id ? null : s.id)} onChange={(next) => updateLine(s.id, next)} onRemove={() => removeLine(s.id)}
                        onSchedule={() => openScheduler({ serviceId: s.id, jobType: s.type === 'recurring' ? 'recurring' : 'oneoff' })}
                        onReschedule={() => { commit(); setResched(s.id) }} />
                    ))}
                    {(f.services || []).length === 0 && <p className="cl-none">No services yet. Add one above.</p>}
                  </div>
                </div>
                <div className="cl-col">
                  <div className="cl-sect"><span className="card-title">Jobs</span><button type="button" className="btn btn-ghost btn-sm" onClick={() => openScheduler({})}><Icon.plus /> Schedule job</button></div>
                  <JobList title="Coming up" list={upcoming} empty="Nothing scheduled." onOpen={setJobId} client={client} deleteJob={deleteJob} />
                  {past.length > 0 && <JobList title="Past jobs" list={past} onOpen={setJobId} client={client} deleteJob={deleteJob} />}
                </div>
              </div>
            )}

            {tab === 'details' && (
              <div className="cl-form">
                <div className="field"><label htmlFor="cl-name">Account name</label><input id="cl-name" value={f.name} onChange={set('name')} /></div>
                <div className="field-row">
                  <div className="field"><label htmlFor="cl-contact">Contact</label><input id="cl-contact" value={f.contact || ''} onChange={set('contact')} /></div>
                  <div className="field"><label htmlFor="cl-phone">Phone</label><input id="cl-phone" type="tel" value={f.phone || ''} onChange={set('phone')} /></div>
                </div>
                <div className="field"><label htmlFor="cl-email">Email</label><input id="cl-email" type="email" value={f.email || ''} onChange={set('email')} /></div>
                <div className="field"><label htmlFor="cl-address">Property address</label><input id="cl-address" value={f.address || ''} onChange={set('address')} /></div>
                <div className="field-row">
                  <div className="field"><label htmlFor="cl-status">Account stage</label>
                    <select id="cl-status" value={f.status} onChange={set('status')}><option value="lead">Lead</option><option value="active">Active client</option></select>
                  </div>
                  <div className="field"><label htmlFor="cl-source">Source</label>
                    <select id="cl-source" value={f.source || 'Other'} onChange={set('source')}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {(dirty || saving || tab === 'details') && (
            <div className="drawer-foot">
              {tab === 'details'
                ? <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={remove}><Icon.trash /> Delete client</button>
                : <span className="page-sub" style={{ display: 'block' }}>You have unsaved changes.</span>}
              <div style={{ display: 'flex', gap: 8 }}>
                {dirty && <button type="button" className="btn btn-ghost" onClick={() => { setF(client); setDirty(false) }}>Discard</button>}
                <button type="button" className="btn btn-primary" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</button>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Dialogs sit outside the overlay so closing one doesn't close the client card too */}
      {sched && (
        <JobModal clients={[client]} lockClientId={client.id} timeOff={timeOff} initialServiceId={sched.serviceId} initialJobType={sched.jobType}
          onClose={() => setSched(null)} addJob={addJob} upsertService={upsertService} generateSeries={store.generateSeries} />
      )}
      {resched && <RescheduleModal client={client} serviceId={resched} jobs={jobs} reschedule={store.rescheduleSeries} upsertService={upsertService} onClose={() => setResched(null)} />}
      {quote && (
        <QuoteModal clients={clients} lockClientId={client.id} editing={quote.line ? { clientId: client.id, service: quote.line } : null}
          onClose={() => setQuote(null)} addClient={store.addClient} upsertService={upsertService} />
      )}
      {job && <JobDetail key={job.id} job={job} client={client} updateJob={updateJob} onClose={() => setJobId(null)} onDelete={(id) => { deleteJob(id); setJobId(null) }} />}
      {photoId && <Lightbox photos={photos} id={photoId} onChange={setPhotoId} onClose={() => setPhotoId(null)} />}
    </>
  )
}

// Lifetime value, average job, your hourly rate, and what they owe.
function Stats({ client, store }) {
  const s = clientStats(client, store)
  const mrr = clientMRR(client)
  const [rate, setRate] = useState(client.hourlyRate ?? '')
  useEffect(() => { setRate(client.hourlyRate ?? '') }, [client.hourlyRate])
  const saveRate = () => { const v = Number(rate) > 0 ? Number(rate) : null; if (v !== (client.hourlyRate ?? null)) store.setHourlyRate(client.id, v); setRate(v ?? '') }
  const since = s.since ? fmtDate(s.since, { month: 'short', year: 'numeric' }) : ''
  return (
    <dl className="cl-stats">
      <div>
        <dt>Lifetime value</dt><dd>{money(s.ltv)}</dd>
        <small>{s.jobCount ? `${plural(s.jobCount, 'job')} since ${since}` : 'No finished jobs yet'}{mrr > 0 ? `, ${money(mrr)}/mo recurring` : ''}</small>
      </div>
      <div>
        <dt>Average job</dt><dd>{s.avgJob == null ? '–' : money(s.avgJob)}</dd>
        <small>{s.avgCost != null ? `${money(s.avgCost)} average cost` : s.avgJob != null ? 'No costs logged' : 'Shows after the first job'}</small>
      </div>
      <div>
        <dt><label htmlFor="cl-rate">Hourly rate</label></dt>
        <dd className="cl-rate"><span>$</span><input id="cl-rate" type="number" min="0" step="any" inputMode="decimal" value={rate} placeholder="Set" onChange={(e) => setRate(e.target.value)} onBlur={saveRate} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }} /><span>/hr</span></dd>
        <small title="Past job totals divided by their scheduled hours">{s.perHour != null ? `Past jobs average ${money(s.perHour)}/hr` : 'What you charge this client'}</small>
      </div>
      <div>
        <dt>Unpaid</dt><dd className={s.unpaid > 0 ? 'owed' : ''}>{money(s.unpaid)}</dd>
        <small>{[s.unpaidCount ? plural(s.unpaidCount, 'open invoice') : 'No open invoices', s.readyCount ? `${money(s.ready)} to invoice` : ''].filter(Boolean).join(', ')}</small>
      </div>
    </dl>
  )
}

function PropertyPanel({ client, updateClient, onEdit }) {
  const [moving, setMoving] = useState(false)
  const located = client.lat != null && client.lng != null
  return (
    <section className="card cl-map">
      {located
        ? <PropertyMap lat={client.lat} lng={client.lng} moving={moving} onMove={(at) => updateClient(client.id, at)} />
        : <div className="pmap pmap-none"><Icon.pin /><span>{client.address ? 'This address couldn’t be found on the map. Check its spelling in Details.' : 'Add an address to see the property here.'}</span></div>}
      <div className="cl-addr">
        <span>{moving ? 'Drag the pin onto the property.' : client.address || 'No address yet'}</span>
        {moving ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setMoving(false)}>Done</button> : (
          <>
            {located && <button type="button" className="linklike" onClick={() => setMoving(true)}>Move pin</button>}
            {client.address
              ? <a className="btn btn-ghost btn-sm" href={directionsUrl(client.address)} target="_blank" rel="noreferrer"><Icon.navigation /> Directions</a>
              : <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>Add address</button>}
          </>
        )}
      </div>
    </section>
  )
}

function QuoteRow({ line, client, onEdit }) {
  const stage = line.stage || 'quoted'
  const sent = stage !== 'draft' && quoteDate(line, client)
  return (
    <div className="prow">
      <button type="button" className="row-main" onClick={onEdit} title="Open estimate">
        <b>{line.desc || line.service}</b>
        <span>{[money(line.amount), sent ? `sent ${fmtDate(sent, { month: 'short', day: 'numeric', year: 'numeric' })}` : stage === 'draft' ? 'not sent yet' : ''].filter(Boolean).join(', ')}</span>
      </button>
      <StageBadge stage={stage} />
      {line.sheetUrl && <a className="btn btn-ghost btn-sm" href={line.sheetUrl} target="_blank" rel="noreferrer"><Icon.external /> Sheet</a>}
    </div>
  )
}

function FilesTab({ client, quotes, docs, uploads, addLink, deleteFile, onNewQuote, onEditQuote }) {
  const [linking, setLinking] = useState(false)
  return (
    <DropZone uploads={uploads}>
      <div className="cl-grid">
        <div className="cl-col">
          <section className="card panel">
            <div className="panel-head"><div className="card-title">Estimates</div></div>
            {quotes.map((l) => <QuoteRow key={l.id} line={l} client={client} onEdit={() => onEditQuote(l)} />)}
            {quotes.length === 0 && <p className="panel-empty">No estimates for this client yet.</p>}
            <div className="cl-pad"><button type="button" className="btn btn-ghost btn-sm" onClick={onNewQuote}><Icon.plus /> New estimate</button></div>
          </section>
        </div>
        <div className="cl-col">
          <section className="card panel">
            <div className="panel-head"><div className="card-title">Proposals, files &amp; links</div></div>
            <DocList docs={docs} onDelete={deleteFile} />
            {docs.length === 0 && <p className="panel-empty">Upload a proposal or contract, or paste a link to a Google Doc or Drive folder.</p>}
            <div className="cl-pad">
              <UploadStatus uploads={uploads} />
              {linking
                ? <LinkForm onAdd={(l) => addLink(client.id, l)} onCancel={() => setLinking(false)} />
                : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <PickButton uploads={uploads} className="btn btn-ghost btn-sm"><Icon.plus /> Upload file</PickButton>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLinking(true)}><Icon.link /> Add link</button>
                  </div>
                )}
            </div>
          </section>
        </div>
      </div>
    </DropZone>
  )
}

function ServiceCard({ line: s, open, jobCount, onToggle, onChange, onRemove, onSchedule, onReschedule }) {
  return (
    <div className="svc-card">
      <button className="svc-head" type="button" onClick={onToggle} aria-expanded={open}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <TypeBadge type={s.type} />
          <b style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.service}</b>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {s.type === 'project' && <StageBadge stage={s.stage} />}
          <span className="money" style={{ fontSize: 13 }}>{money(s.amount)}{s.type === 'recurring' ? <span style={{ color: 'var(--muted)', fontWeight: 400 }}>/{freqLabel(s.frequency)?.toLowerCase()}</span> : ''}</span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
        </div>
      </button>
      {open && (
        <div className="svc-body">
          <ServiceLineFields line={s} onChange={onChange} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={onSchedule}><Icon.calendar /> Schedule{jobCount ? ` (${jobCount})` : ''}</button>
            {s.type === 'recurring' && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onReschedule} title="Change how often this visit repeats and reflow upcoming visits"><Icon.repeat /> Change cadence</button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', marginLeft: 'auto' }} onClick={onRemove}><Icon.trash /> Remove</button>
          </div>
        </div>
      )}
    </div>
  )
}

function JobRow({ job: j, onOpen, children }) {
  const dp = dayParts(j.date)
  const thisYear = j.date.slice(0, 4) === String(new Date().getFullYear())
  return (
    <div className="prow">
      <div className="mini-date"><div className="d">{dp.day}</div><div className="m">{dp.month}</div></div>
      <button type="button" className="row-main" onClick={onOpen} title="Open job">
        <b>{j.title}</b>
        <span>{[`${dp.weekday}${thisYear ? '' : ` ${j.date.slice(0, 4)}`}`, fmtTime(j.time), j.type === 'estimate' ? 'estimate visit' : money(j.amount)].filter(Boolean).join(', ')}</span>
      </button>
      {children}
    </div>
  )
}

function JobList({ title, list, empty, onOpen, client, deleteJob }) {
  const [all, setAll] = useState(false)
  const shown = all ? list : list.slice(0, 8)
  return (
    <section className="card panel">
      <div className="panel-head"><div className="card-title">{title}</div><span className="panel-sum">{list.length || ''}</span></div>
      {shown.map((j) => (
        <JobRow key={j.id} job={j} onOpen={() => onOpen(j.id)}>
          {title === 'Coming up' && (
            <a className="icon-btn" target="_blank" rel="noreferrer" title="Add to Google Calendar" aria-label="Add to Google Calendar"
              href={googleCalendarUrl({ title: `${client.name} — ${j.title}`, dateISO: j.date, time: j.time, durationMin: j.duration, details: j.title, location: client.address || '' })}><Icon.calendar style={{ width: 15, height: 15 }} /></a>
          )}
          <button type="button" className="icon-btn" onClick={() => { if (window.confirm(`Delete “${j.title}” on ${fmtDate(j.date)}?`)) deleteJob(j.id) }} title="Delete job" aria-label="Delete job"><Icon.trash style={{ width: 15, height: 15 }} /></button>
        </JobRow>
      ))}
      {list.length === 0 && <p className="panel-empty">{empty}</p>}
      {list.length > shown.length && <div className="cl-pad"><button type="button" className="linklike" onClick={() => setAll(true)}>Show all {list.length}</button></div>}
    </section>
  )
}

function Notes({ client, addNote, deleteNote }) {
  const [note, setNote] = useState('')
  const notes = client.notes || []
  function submit(e) {
    e.preventDefault()
    if (!note.trim()) return
    addNote(client.id, note.trim())
    setNote('')
  }
  return (
    <section className="card cl-pad cl-notes">
      <div className="card-title" style={{ fontSize: 16, marginBottom: 10 }}>Notes</div>
      <form onSubmit={submit} style={{ marginBottom: 12 }}>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label="New note" placeholder="Gate codes, site details, follow-ups…" />
        {note.trim() && <button className="btn btn-primary btn-sm" type="submit" style={{ marginTop: 8 }}>Save note</button>}
      </form>
      <div className="note-list">
        {notes.map((n) => (
          <div className="note" key={n.id}>
            <div className="note-body">{n.text}</div>
            <div className="note-meta">
              <span>{new Date(n.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              <button type="button" className="note-del" onClick={() => deleteNote(client.id, n.id)} title="Delete note" aria-label="Delete note"><Icon.trash style={{ width: 13, height: 13 }} /></button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
