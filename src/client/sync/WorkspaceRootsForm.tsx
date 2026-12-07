import { useState } from 'react'
import type { TranslateNS } from '../client-types.ts'
import { Banner, Button } from '../common/ui.tsx'
import { redact } from '../../security/redaction.ts'
import css from '../config-manager.module.css'

type Pair = { shared: string; local: string }
interface WorkspaceRootsFormProps {
  roots?: Pair[]
  busy: boolean
  onSave: (roots: Pair[]) => Promise<void>
  t: TranslateNS<'config-manager-sync'>
}

export function WorkspaceRootsForm({ roots, busy, onSave, t }: WorkspaceRootsFormProps) {
  const [rows, setRows] = useState<Pair[]>(roots ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const update = (index: number, field: keyof Pair, value: string) =>
    setRows(rows.map((row, i) => i === index ? { ...row, [field]: value } : row))
  const save = async () => {
    setSaving(true)
    setError('')
    try { await onSave(rows) }
    catch (e) { setError(redact(e instanceof Error ? e.message : String(e))) }
    finally { setSaving(false) }
  }
  return <div className={css.field}>
    <p className={css.fieldHint}>{t('mode.workspaceRootsHint')}</p>
    {rows.map((row, index) => <div key={index} className={css.field}>
      {(['shared', 'local'] as const).map(field => {
        const label = t(field === 'shared' ? 'mode.sharedRoot' : 'mode.localRoot')
        return <label key={field} className={css.field}>{label}
          <input className={css.input} value={row[field]} disabled={saving || busy}
            onChange={e => update(index, field, e.target.value)} />
        </label>
      })}
      <Button size="sm" disabled={saving || busy} onClick={() => setRows(rows.filter((_, i) => i !== index))}>{t('mode.removeRoot')}</Button>
    </div>)}
    <div className={css.actionRowTop}>
      <Button size="sm" disabled={saving || busy || rows.length >= 64} onClick={() => setRows([...rows, { shared: '', local: '' }])}>{t('mode.addRoot')}</Button>
      {JSON.stringify(rows) !== JSON.stringify(roots ?? []) && <Button size="sm" loading={saving}
        disabled={busy || rows.some(row => !row.shared.trim() || !row.local.trim())} onClick={() => void save()}>{t('mode.saveRoots')}</Button>}
    </div>
    {error && <Banner kind="error">{error}</Banner>}
  </div>
}
