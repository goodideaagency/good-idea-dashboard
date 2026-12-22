// A project's status, in its own status colour.
export function StatusPill({ status, color }: { status: string; color: string }) {
  return (
    <span
      className="inline-block whitespace-nowrap rounded-full px-3 py-1 align-middle font-mono text-[12px] uppercase leading-4 tracking-[.025em] text-white"
      style={{ backgroundColor: color }}
    >
      {status}
    </span>
  )
}
