import { useRef, useState } from 'react'
import { Icon } from '../components/icons'
import MonthCalendar from '../components/MonthCalendar'
import JobDetail from '../components/JobDetail'
import JobModal from '../components/JobModal'
import DayPanel from '../components/DayPanel'
import ClientDrawer from '../components/ClientDrawer'
import { money, fmtDate } from '../lib/format'
import { isoLocal } from '../lib/store'
import { bookedThisMonth, monthlyActual, quoteRows, revenueTimeline, weightedPipeline } from '../lib/metrics'
import { needsMaterials, needsScheduling, quoteStats } from '../lib/quotes'
import { billingBlocker, daysSince, readyToInvoice } from '../lib/billing'
import { openTasks, dueStatus, dueLabel } from '../lib/tasks'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// One-screen overview: money on top, then this week, to-dos, and what needs action.
// On a desktop-sized window it fills the screen and each panel scrolls on its own.
export default function Dashboard(store) {
  const { clients, jobs, timeOff, invoices = [], go, addJob, updateJob, deleteJob, upsertService, generateSeries } = store
  const [detailId, setDetailId] = useState(null)
  const [dayPanel, setDayPanel] = useState(null)
  const [adding, setAdding] = useState(null) // { date } | { clientId, line }
  const [sidebar, setSidebar] = useState(null) // { clientId, taskId? } – client details, opened over the board
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]))
  const detail = jobs.find((j) => j.id === detailId)

  return (
    <div className="board">
      <RevenueStrip clients={clients} jobs={jobs} go={go} />

      <div className="board-week">
        <MonthCalendar jobs={jobs} byId={byId} timeOff={timeOff} initialMode="week" lockMode compact
          onDayClick={setDayPanel} onJobClick={(j) => setDetailId(j.id)} onTimeOffClick={() => go('schedule')} />
      </div>
      <Todos clients={clients} onOpenTask={(t) => setSidebar({ clientId: t.clientId, taskId: t.id })} toggleTask={store.toggleTask} updateTask={store.updateTask} />

      <PrepPanel clients={clients} jobs={jobs} byId={byId} updateJob={updateJob} upsertService={upsertService}
        onOpenJob={setDetailId} onSchedule={(clientId, line) => setAdding({ clientId, line })} />
      <ReadyPanel jobs={jobs} invoices={invoices} byId={byId} onOpenJob={setDetailId} go={go} />
      <OpenInvoicesPanel jobs={jobs} invoices={invoices} byId={byId} onOpenJob={setDetailId} go={go} />

      {dayPanel && (
        <DayPanel date={dayPanel} jobs={jobs} byId={byId} timeOff={timeOff} deleteJob={deleteJob} updateJob={updateJob}
          onClose={() => setDayPanel(null)} onJobClick={(j) => setDetailId(j.id)}
          onNewJob={(date) => { setDayPanel(null); setAdding({ date }) }} />
      )}
      {detail && (
        <JobDetail key={detail.id} job={detail} client={byId[detail.clientId]} updateJob={updateJob} onOpenClient={(clientId) => setSidebar({ clientId })}
          onClose={() => setDetailId(null)} onDelete={(id) => { deleteJob(id); setDetailId(null) }} />
      )}
      {sidebar && byId[sidebar.clientId] && (
        <ClientDrawer {...store} client={byId[sidebar.clientId]} focusTaskId={sidebar.taskId} onClose={() => setSidebar(null)} />
      )}
      {adding && (
        <JobModal clients={clients} timeOff={timeOff}
          lockClientId={adding.clientId} initialServiceId={adding.line?.id} initialJobType={adding.line ? 'oneoff' : undefined}
          initialDate={adding.date || adding.line?.startDate || undefined}
          onClose={() => setAdding(null)} addJob={addJob} upsertService={upsertService} generateSeries={generateSeries} />
      )}
    </div>
  )
}

function RevenueStrip({ clients, jobs, go }) {
  const now = new Date()
  const today = isoLocal(now)
  const booked = bookedThisMonth(jobs)
  const ahead = jobs.filter((j) => j.date > today && j.date.slice(0, 7) === today.slice(0, 7)).reduce((s, j) => s + (j.amount || 0), 0)
  const { ytd } = revenueTimeline(jobs, clients)
  const q = quoteStats(clients, now)
  const open = quoteRows(clients, 'quoted')

  return (
    <div className="rev-strip">
      <Stat label="Booked this month" value={money(booked)} onClick={() => go('metrics')}
        note={ahead > 0 ? `${money(ahead)} still ahead on the calendar` : 'Nothing more booked this month'} />
      <Stat label={`Booked in ${now.getFullYear()}`} value={money(ytd)} onClick={() => go('metrics')}
        note={<MonthBars jobs={jobs} now={now} />} />
      <Stat label="Quotes sent this month" value={q.sentMonth} onClick={() => go('quotes')}
        note={`${money(q.sentMonthAmount)} quoted, ${q.drafts ? `${plural(q.drafts, 'draft')} not sent` : `${q.sentLastMonth} sent last month`}`} />
      <Stat label="Conversion rate" value={q.rate == null ? '–' : `${q.rate}%`} onClick={() => go('quotes')}
        note={q.rate == null ? 'No quotes sent yet this year' : `${q.wonYear} won of ${q.sentYear} sent in ${now.getFullYear()}`} />
      <Stat label="Open quotes" value={money(open.reduce((s, r) => s + r.amount, 0))} onClick={() => go('quotes')}
        note={`${plural(open.length, 'quote')}, about ${money(weightedPipeline(clients))} likely`} />
    </div>
  )
}

function Stat({ label, value, note, onClick }) {
  return (
    <button className="rev-stat" onClick={onClick}>
      <span className="rev-label">{label}</span>
      <span className="rev-value">{value}</span>
      <span className="rev-note">{note}</span>
    </button>
  )
}

// January to December, with months still to come left as empty ticks.
function MonthBars({ jobs, now }) {
  const actual = monthlyActual(jobs)
  const months = Array.from({ length: 12 }, (_, m) => ({
    name: new Date(now.getFullYear(), m, 1).toLocaleDateString('en-US', { month: 'long' }),
    value: m <= now.getMonth() ? actual[`${now.getFullYear()}-${String(m + 1).padStart(2, '0')}`] || 0 : 0,
  }))
  const max = Math.max(...months.map((m) => m.value), 1)
  return (
    <span className="month-bars">
      {months.map((m, i) => (
        <i key={m.name} className={i === now.getMonth() ? 'now' : ''} style={{ height: `${Math.max(8, (m.value / max) * 100)}%` }} title={`${m.name}: ${money(m.value)}`} />
      ))}
    </span>
  )
}

function Panel({ title, summary, onAll, allLabel, children, empty, className = '' }) {
  return (
    <section className={`card panel ${className}`}>
      <header className="panel-head">
        <h2 className="card-title">{title}</h2>
        {summary && <span className="panel-sum">{summary}</span>}
        {onAll && <button className="linklike" onClick={onAll}>{allLabel}</button>}
      </header>
      <div className="panel-body">{empty ? <p className="panel-empty">{empty}</p> : children}</div>
    </section>
  )
}

function Todos({ clients, onOpenTask, toggleTask, updateTask }) {
  const [editing, setEditing] = useState(null) // task id whose due date is being changed
  const open = openTasks(clients)
  const setDue = (t, due) => { updateTask(t.clientId, t.id, { due }); setEditing(null) }
  return (
    <Panel title="To do" summary={open.length ? `${open.length} open` : ''}
      empty={open.length ? null : "You're all caught up. Add a reminder from any client's page."}>
      {open.map((t) => (
        <div className="todo" key={t.id}>
          <div className="todo-row">
            <button className="task-check" onClick={() => toggleTask(t.clientId, t.id)} title="Mark done" aria-label={`Mark done: ${t.text}`}><span className="task-box" /></button>
            <button className="row-main" onClick={() => onOpenTask(t)} title="Edit reminder">
              <b>{t.text}</b>
              <span>{t.clientName}</span>
            </button>
            <button className={`task-due due-btn ${dueStatus(t.due)}`} aria-expanded={editing === t.id} title="Change due date"
              onClick={() => setEditing(editing === t.id ? null : t.id)}>{t.due ? dueLabel(t.due) : 'Set date'}</button>
          </div>
          {editing === t.id && <DuePicker due={t.due} onPick={(due) => setDue(t, due)} />}
        </div>
      ))}
    </Panel>
  )
}

function DuePicker({ due, onPick }) {
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d) }
  // picking from the calendar saves right away; a typed date saves on Enter or on leaving the field
  const typing = useRef(false)
  const save = (e) => { if (/^20\d\d-/.test(e.target.value)) onPick(e.target.value) }
  const toMonday = ((8 - new Date().getDay()) % 7) || 7
  return (
    <div className="due-picker">
      <button className="chip" onClick={() => onPick(plus(0))}>Today</button>
      <button className="chip" onClick={() => onPick(plus(1))}>Tomorrow</button>
      {toMonday > 1 && <button className="chip" onClick={() => onPick(plus(toMonday))}>Monday</button>}
      <button className="chip" onClick={() => onPick(plus(7))}>In a week</button>
      <input type="date" defaultValue={due || ''} aria-label="Pick a date"
        onChange={(e) => { if (!typing.current) save(e) }}
        onKeyDown={(e) => { if (e.key === 'Enter') save(e); else if (e.key !== 'Tab') typing.current = true }}
        onBlur={(e) => { if (typing.current && e.target.value !== due) save(e) }} />
      {due && <button className="linklike" onClick={() => onPick('')}>No date</button>}
    </div>
  )
}

// Jobs on the calendar waiting on materials, then won work with no date yet.
function PrepPanel({ clients, jobs, byId, updateJob, upsertService, onOpenJob, onSchedule }) {
  const order = needsMaterials(jobs)
  const unscheduled = needsScheduling(clients, jobs)
  const count = order.length + unscheduled.length
  return (
    <Panel title="Needs scheduling or materials" summary={count ? plural(count, 'job') : ''}
      empty={count ? null : 'Nothing waiting. Won quotes without a date, and jobs set to “Need to order”, show up here.'}>
      {order.map((j) => (
        <div className="prow" key={j.id}>
          <button className="row-main" onClick={() => onOpenJob(j.id)} title="Open job">
            <b>{byId[j.clientId]?.name || j.title}</b>
            <span>{fmtDate(j.date, { weekday: 'short', month: 'short', day: 'numeric' })}: {j.materialsNote || j.title}</span>
          </button>
          <button className="btn btn-sm btn-order" onClick={() => updateJob(j.id, { materials: 'ordered' })}>Mark ordered</button>
        </div>
      ))}
      {unscheduled.map(({ client, line }) => (
        <div className="prow" key={line.id}>
          <button className="row-main" onClick={() => onSchedule(client.id, line)} title="Pick a date">
            <b>{client.name}</b>
            <span>{line.desc || line.service}, {money(line.amount)}</span>
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => onSchedule(client.id, line)}>Schedule</button>
          <button className="icon-btn row-x" title="Doesn't need scheduling" aria-label={`Take ${client.name} off this list`}
            onClick={() => upsertService(client.id, { ...line, skipScheduling: true })}><Icon.x /></button>
        </div>
      ))}
    </Panel>
  )
}

function ReadyPanel({ jobs, invoices, byId, onOpenJob, go }) {
  const ready = readyToInvoice(jobs, invoices)
  const total = ready.reduce((s, j) => s + (Number(j.amount) || 0), 0)
  return (
    <Panel title="Ready to invoice" summary={ready.length ? `${plural(ready.length, 'job')}, ${money(total)}` : ''}
      onAll={() => go('invoices')} allLabel="See all"
      empty={ready.length ? null : 'Nothing waiting. Jobs you mark complete show up here until they’re billed.'}>
      {ready.map((j) => {
        const blocker = billingBlocker(j, byId[j.clientId])
        return (
          <button className="prow prow-btn" key={j.id} onClick={() => onOpenJob(j.id)} title="Open job to invoice or record payment">
            <span className="row-main">
              <b>{byId[j.clientId]?.name || 'Deleted client'}</b>
              <span className={blocker ? 'wrap' : ''}>{blocker || `${fmtDate(j.date)}: ${j.title}`}</span>
            </span>
            <span className="money">{money(j.amount)}</span>
          </button>
        )
      })}
    </Panel>
  )
}

function OpenInvoicesPanel({ jobs, invoices, byId, onOpenJob, go }) {
  const open = invoices.filter((i) => i.status === 'open').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
  const total = open.reduce((s, i) => s + i.amount, 0)
  return (
    <Panel title="Open invoices" summary={open.length ? `${plural(open.length, 'invoice')}, ${money(total)}` : ''}
      onAll={() => go('invoices')} allLabel="See all"
      empty={open.length ? null : 'No unpaid invoices.'}>
      {open.map((i) => {
        const job = jobs.find((j) => j.id === i.jobId)
        const days = daysSince(i.createdAt)
        return (
          <button className="prow prow-btn" key={i.id} onClick={() => (job ? onOpenJob(job.id) : go('invoices'))} title={job ? 'Open job' : 'Open invoices'}>
            <span className="row-main">
              <b>{byId[i.clientId]?.name || 'Deleted client'}</b>
              <span className={days >= 14 ? 'late' : ''}>{i.number}{i.livemode === false ? ' (test)' : ''}, {days === 0 ? 'sent today' : `sent ${plural(days, 'day')} ago`}</span>
            </span>
            <span className="money">{money(i.amount)}</span>
          </button>
        )
      })}
    </Panel>
  )
}
