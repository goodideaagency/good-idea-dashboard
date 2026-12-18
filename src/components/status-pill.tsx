// A project's status, in its own status colour.
export function StatusPill({ status, color }: { status: string; color: string }) {
  return (
    <span
      className="inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide text-white"
      style={{ backgroundColor: color }}
    >
      {status}
    </span>
  )
}
