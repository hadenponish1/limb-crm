import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { TASK_PRESETS, dueStatus, dueLabel, sortTasks } from '../lib/tasks'

const inputStyle = { width: '100%', padding: '9px 12px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }

// Per-client tasks/reminders — add with an optional due date, edit, check off, delete.
// Pass `focusTaskId` to scroll to one reminder and open it for editing.
export default function TasksSection({ client, addTask, updateTask, toggleTask, deleteTask, focusTaskId }) {
  const [editing, setEditing] = useState(focusTaskId || null)
  const focusRef = useRef(null)
  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }) }, [])
  const [text, setText] = useState('')
  const [due, setDue] = useState('')

  const tasks = sortTasks(client.tasks || [])
  const openCount = (client.tasks || []).filter((t) => !t.done).length

  function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    addTask(client.id, { text, due })
    setText(''); setDue('')
  }

  return (
    <>
      <div className="card-title" style={{ fontSize: 16, marginBottom: 10 }}>Reminders{openCount ? <span className="tcount">{openCount} open</span> : null}</div>
      <form onSubmit={submit} style={{ marginBottom: 14 }}>
        <div className="chip-row" style={{ marginBottom: 8 }}>
          {TASK_PRESETS.map((p) => (
            <button type="button" key={p.label} className="chip" onClick={() => setText(p.text)}>{p.label}</button>
          ))}
        </div>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Send patio estimate" style={{ ...inputStyle, marginBottom: 8 }} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ ...inputStyle, flex: 1 }} title="Due date (optional)" />
          <button className="btn btn-ghost btn-sm" type="submit" disabled={!text.trim()}><Icon.plus /> Add</button>
        </div>
      </form>
      <div className="task-list">
        {tasks.length === 0 && <div className="page-sub" style={{ fontSize: 12.5 }}>No reminders yet.</div>}
        {tasks.map((t) => {
          const st = t.done ? '' : dueStatus(t.due)
          if (editing === t.id) {
            return (
              <div key={t.id} ref={t.id === focusTaskId ? focusRef : undefined}>
                <TaskEditor task={t} onCancel={() => setEditing(null)}
                  onSave={(patch) => { updateTask(client.id, t.id, patch); setEditing(null) }}
                  onDone={() => { toggleTask(client.id, t.id); setEditing(null) }} />
              </div>
            )
          }
          return (
            <div className={`task${t.done ? ' done' : ''}`} key={t.id}>
              <button className="task-check" onClick={() => toggleTask(client.id, t.id)} title={t.done ? 'Mark open' : 'Mark done'}>
                {t.done ? <Icon.check /> : <span className="task-box" />}
              </button>
              <button type="button" className="task-body task-open" onClick={() => setEditing(t.id)} title="Edit reminder">
                <span className="task-text">{t.text}</span>
                {t.due && <span className={`task-due ${st}`}>{dueLabel(t.due)}</span>}
              </button>
              <button className="task-del" onClick={() => deleteTask(client.id, t.id)} title="Delete reminder"><Icon.trash style={{ width: 13, height: 13 }} /></button>
            </div>
          )
        })}
      </div>
    </>
  )
}

function TaskEditor({ task, onSave, onCancel, onDone }) {
  const [text, setText] = useState(task.text)
  const [due, setDue] = useState(task.due || '')
  const changed = text.trim() !== task.text || due !== (task.due || '')
  return (
    <form className="task-edit" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSave({ text: text.trim(), due }) }}>
      <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Reminder" style={inputStyle} />
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" style={inputStyle} />
      <div className="task-edit-foot">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!text.trim() || !changed}>Save reminder</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={onDone}><Icon.check /> {task.done ? 'Reopen' : 'Mark done'}</button>
      </div>
    </form>
  )
}
