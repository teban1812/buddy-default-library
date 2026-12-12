import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createServer } from 'vite'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.documentElement.classList.remove('dark')
})

function renderApp() {
  const client = new QueryClient()
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

test('shows the status returned by /api/health', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ status: 'ok' }), { status: 200 }),
  )
  vi.stubGlobal('fetch', fetchMock)

  renderApp()

  expect(await screen.findByText('API status: ok')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith('/api/health')
})

test('frames the screen with a navigation that marks where you are and a header that names the screen', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))

  renderApp()
  await screen.findByText('API status: ok')

  const navigation = screen.getByRole('navigation', { name: 'Main' })
  const current = within(navigation).getByRole('link', { name: 'Home' })
  expect(current).toHaveAttribute('aria-current', 'page')
  expect(current.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  const header = screen.getByRole('banner')
  expect(within(header).getByText('Home')).toBeInTheDocument()
  expect(within(header).getByRole('group', { name: 'Colour theme' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
  expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
})

test('says the API is unreachable, and what to do, when the request does not arrive', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

  renderApp()

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('API unreachable')
  expect(alert).toHaveTextContent('Check that the API is running')
  expect(screen.queryByText(/API status: unreachable/)).not.toBeInTheDocument()
})

// The real dev server and its proxy, with nothing behind: what the page gets depends on Vite, so no stub stands in.
test('says the API is unreachable when the dev proxy finds no API', async () => {
  const server = await createServer({
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
    // Port 1 has no listener, even while the API runs on its own port.
    server: { proxy: { '/api': 'http://localhost:1' }, watch: null, ws: false },
  })
  try {
    await server.listen()
    const origin = server.resolvedUrls!.local[0]
    const realFetch = fetch
    vi.stubGlobal('fetch', (path: string) => realFetch(new URL(path, origin)))

    renderApp()

    expect(await screen.findByRole('alert')).toHaveTextContent('API unreachable')
  } finally {
    await server.close()
  }
})

test('says the API answered with an error, with its code and what to do, when it answers 500', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })))

  renderApp()

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('API answered with an error (HTTP 500)')
  expect(alert).toHaveTextContent("API's log")
  expect(alert).not.toHaveTextContent('unreachable')
})

test('checks again on demand and the alert goes away once the API answers', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 500 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  renderApp()
  await screen.findByRole('alert')

  await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByText('API status: ok')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('while it checks, the button shows progress, is busy and a second press sends nothing', async () => {
  let answer: (response: Response) => void = () => {}
  const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)))
  vi.stubGlobal('fetch', fetchMock)

  renderApp()

  const button = await screen.findByRole('button', { name: 'Checking...' })
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(button).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(button)
  fireEvent.click(button)
  expect(fetchMock).toHaveBeenCalledTimes(1)

  answer(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
  const again = await screen.findByRole('button', { name: 'Check again' })
  expect(again).not.toHaveAttribute('aria-disabled', 'true')
  expect(again).not.toHaveAttribute('aria-busy', 'true')
})

test('a fast answer still shows the progress for a perceptible moment, and two quick presses send one request', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  renderApp()
  await screen.findByRole('button', { name: 'Check again' })
  fetchMock.mockClear()

  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  fireEvent.click(screen.getByRole('button', { name: /Check/ }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Checking...' })).toHaveAttribute('aria-busy', 'true')
  expect(await screen.findByRole('button', { name: 'Check again' })).toBeInTheDocument()
})

test('the status is announced politely and a failure as an alert', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))
  renderApp()

  await screen.findByText('API status: ok')
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent('API status: ok')
  expect(status).toHaveAttribute('aria-live', 'polite')
})

test('the theme choice is system, light or dark: dark adds the class and is remembered', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))

  renderApp()
  await screen.findByText('API status: ok')
  expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Dark' }))

  expect(document.documentElement).toHaveClass('dark')
  expect(localStorage.getItem('theme-mode')).toBe('dark')
  expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false')
})

test('a stored choice is the one shown and light removes the dark class', async () => {
  localStorage.setItem('theme-mode', 'dark')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))

  renderApp()
  await screen.findByText('API status: ok')
  expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
  expect(document.documentElement).toHaveClass('dark')

  await userEvent.click(screen.getByRole('button', { name: 'Light' }))
  expect(document.documentElement).not.toHaveClass('dark')
  expect(localStorage.getItem('theme-mode')).toBe('light')
})

test('the choice can go back to following the system', async () => {
  localStorage.setItem('theme-mode', 'dark')
  const query = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue(query))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))

  renderApp()
  await screen.findByText('API status: ok')
  await userEvent.click(screen.getByRole('button', { name: 'System' }))

  expect(localStorage.getItem('theme-mode')).toBeNull()
  expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  expect(document.documentElement).not.toHaveClass('dark') // the system is light here
})

test('while following the system, a change of the system setting is followed', async () => {
  let listener: () => void = () => {}
  const query = {
    matches: false,
    addEventListener: vi.fn((_: string, fn: () => void) => (listener = fn)),
    removeEventListener: vi.fn(),
  }
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue(query))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))))

  renderApp()
  await screen.findByText('API status: ok')
  expect(document.documentElement).not.toHaveClass('dark')

  query.matches = true
  act(() => listener())
  expect(document.documentElement).toHaveClass('dark')
})
