import { lineKind } from '../lib/format'

export const LineChip = ({ line, small }: { line: string; small?: boolean }) => (
  <span className={`chip ${lineKind(line)} ${small ? 'sm' : ''}`}>{line}</span>
)
