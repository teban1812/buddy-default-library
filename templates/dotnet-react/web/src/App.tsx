import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, Inbox, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AppShell } from '@/components/app-shell'

// Why the check failed, so the page can say what to do: the request never arrived (or the dev proxy found no
// API behind it), or the API answered and said it had failed.
class HealthError extends Error {
  readonly kind: 'unreachable' | 'error'
  readonly status?: number
  constructor(kind: 'unreachable' | 'error', status?: number) {
    super(kind === 'error' ? `HTTP ${status}` : 'unreachable')
    this.kind = kind
    this.status = status
  }
}

const NO_ANSWER = [502, 503, 504] // what a proxy or gateway answers when nothing answers behind it

async function fetchHealth() {
  let response: Response
  try {
    response = await fetch('/api/health')
  } catch {
    throw new HealthError('unreachable')
  }
  if (NO_ANSWER.includes(response.status)) throw new HealthError('unreachable', response.status)
  if (!response.ok) throw new HealthError('error', response.status)
  return (await response.json()) as { status: string }
}

// A check that answers in a few milliseconds would show no progress at all: it stays visible at least this long.
const MINIMUM_PROGRESS_MS = 400

function FailureMessage({ error }: { error: unknown }) {
  const failure = error instanceof HealthError ? error : new HealthError('unreachable')
  return (
    <div role="alert" className="message message-error">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {failure.kind === 'error' ? (
        <p>
          <strong>API answered with an error (HTTP {failure.status}).</strong> The API is running but could not
          answer. Press "Check again"; if it keeps failing, look at the API's log.
        </p>
      ) : (
        <p>
          <strong>API unreachable.</strong> The page could not reach the API. Check that the API is running (
          <code>dotnet run --project src/BuddyApp.Api</code>), then press "Check again".
        </p>
      )}
    </div>
  )
}

function App() {
  // The pattern for server data: a query per resource. A health check reports at once, so it does not retry.
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false })
  // The progress outlasts a very fast answer, so a press is seen to do something and a second press has no effect.
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const checking = health.isFetching || holding

  function checkAgain() {
    if (checking) return
    setHolding(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setHolding(false), MINIMUM_PROGRESS_MS)
    void health.refetch()
  }

  const failed = health.isError && !checking
  const status = checking ? 'checking...' : health.data?.status

  return (
    <AppShell title="Home">
      {failed && <FailureMessage error={health.error} />}
      <section className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
        <span className="empty-mark">
          <Inbox className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-bold">Welcome</h1>
        <p className="text-sm text-muted-foreground">The project's first screens will appear here.</p>
        {/* A polite status region: the result is read out when it changes (a failure has its own alert above). */}
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {failed ? '' : `API status: ${status}`}
        </p>
        {/* aria-disabled, not disabled: the button keeps keyboard focus while it checks. */}
        <Button
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          onClick={checkAgain}
          aria-busy={checking}
          aria-disabled={checking}
        >
          {checking && <Loader2 className="animate-spin" aria-hidden="true" />}
          {checking ? 'Checking...' : 'Check again'}
        </Button>
      </section>
    </AppShell>
  )
}

export default App
