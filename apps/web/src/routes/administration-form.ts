import { useRef, useState, type FormEvent } from 'react'
import { getSessionGeneration } from '../auth/session'
import { errorText } from './registration-data'

export function values(event: FormEvent<HTMLFormElement>) {
  return Object.fromEntries(
    [...new FormData(event.currentTarget).entries()].map(([key, value]) => [
      key,
      String(value).trim(),
    ]),
  )
}
export function useMutation() {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('')
  async function run(task: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    const generation = getSessionGeneration()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await task()
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause))
    } finally {
      pending.current = false
      if (generation === getSessionGeneration()) setBusy(false)
    }
  }
  return { busy, error, message, setMessage, run }
}
