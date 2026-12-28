import type { ReactNode } from 'react'

interface ChartBlockProps {
  title: string
  /** What the chart shows, in a sentence or two. */
  children: ReactNode
  /** How much data is behind it. Every chart must say. */
  sample: string
  badge?: ReactNode
  legend?: ReactNode
  chart: ReactNode
  table: { head: readonly string[]; rows: readonly (readonly (string | number)[])[] }
}

export function ChartBlock({
  title,
  children,
  sample,
  badge,
  legend,
  chart,
  table,
}: ChartBlockProps) {
  return (
    <section className="mt-14 first:mt-0">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-3xl">{title}</h2>
        {badge}
      </div>
      <p className="mt-2 max-w-prose text-lg">{children}</p>
      <div className="mt-4">{legend}</div>
      <div className="mt-2">{chart}</div>
      <p className="mt-2 text-sm text-muted">{sample}</p>
      <details className="mt-1">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
          See the numbers
        </summary>
        <div className="overflow-x-auto" role="region" aria-label={`${title}, table`} tabIndex={0}>
          <table className="w-full text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                {table.head.map((h, i) => (
                  <th key={i} scope="col" className="py-2 pr-4 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row[0]} className="border-b border-line/60">
                  {row.map((cell, i) =>
                    i === 0 ? (
                      <th key={i} scope="row" className="py-1.5 pr-4 font-semibold">
                        {cell}
                      </th>
                    ) : (
                      <td key={i} className="py-1.5 pr-4 whitespace-nowrap tabular-nums">
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
