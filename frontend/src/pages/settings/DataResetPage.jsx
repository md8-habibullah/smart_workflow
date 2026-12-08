import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Check, DatabaseBackup, RotateCcw } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { settingsApi } from '../../lib/endpoints'
import { Button, Card, CardHeader, Field, FormError, Input, Modal, PageHeader } from '../../components/ui'

const REPLACED = [
  'Accounts, including any that people registered. Demo accounts get the shared demo password back.',
  'Departments, skills and projects',
  'Tasks, work logs, comments, ratings and history',
  'Uploaded files and profile photos',
  'Notifications and the e-mail outbox',
]

const KEPT = ['The super admin password', 'Your e-mail settings']

function ItemList({ title, items, icon: Icon, iconClass }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <Icon className={`mt-0.5 size-4 shrink-0 ${iconClass}`} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConfirmReset({ open, onClose }) {
  const { logout, refreshUser } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')

  const reset = useMutation({
    mutationFn: () => settingsApi.resetData(password),
    onSuccess: async ({ data }) => {
      if (!data.staysSignedIn) {
        logout()
        toast.success('Data reset. Sign in again with a built-in account.', { duration: 6000 })
        return
      }
      await queryClient.resetQueries()
      await refreshUser()
      toast.success('Data reset. All dates now start from today.')
      navigate('/app')
    },
  })

  const close = () => {
    if (reset.isPending) return
    setPassword('')
    reset.reset()
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Reset all data?"
      description="This cannot be undone. Everyone else is signed out."
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={reset.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="reset-data" variant="danger" icon={RotateCcw} loading={reset.isPending} disabled={!password}>
            Reset data
          </Button>
        </>
      }
    >
      <form
        id="reset-data"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (password && !reset.isPending) reset.mutate()
        }}
      >
        <FormError error={reset.error} />
        <Field label="Your password" hint="Confirms that it is really you.">
          {(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  )
}

export default function DataResetPage() {
  const [confirming, setConfirming] = useState(false)

  return (
    <div>
      <PageHeader title="Demo data" description="Put the system back to a clean demo after others have changed it. Only super admins can see this page." />
      <Card className="max-w-3xl">
        <CardHeader
          icon={DatabaseBackup}
          title="Reset all data"
          description="Everything is replaced with fresh demo data, with deadlines and history counted from today."
        />
        <div className="grid gap-6 sm:grid-cols-[2fr_1fr]">
          <ItemList title="Replaced" items={REPLACED} icon={RotateCcw} iconClass="text-red-500" />
          <ItemList title="Kept" items={KEPT} icon={Check} iconClass="text-emerald-600" />
        </div>
        <div className="mt-6 border-t border-slate-100 pt-4">
          <Button variant="danger" icon={RotateCcw} onClick={() => setConfirming(true)}>
            Reset data…
          </Button>
        </div>
      </Card>
      <ConfirmReset open={confirming} onClose={() => setConfirming(false)} />
    </div>
  )
}
