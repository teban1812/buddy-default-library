import { Box } from 'lucide-react'

// The application's mark, beside its name: the project replaces it with its own.
export function BrandMark() {
  return (
    <span className="brand-mark">
      <Box className="size-4" aria-hidden="true" />
    </span>
  )
}
