import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'
import { manifestSchema } from '../src/data/schemas'

const PAGES: Record<string, [title: string, description: string]> = {
  decide: [
    'Captain’s decision | OverClock',
    'Choose who bowls each over, and see what it costs in time, runs and win chance.',
  ],
  match: ['Match replay | OverClock', 'Step through T20 innings over by over, on a 3D field.'],
  insights: ['Insights | OverClock', 'What IPL matches show about pace, spin, dew and scoring.'],
  method: [
    'Method | OverClock',
    'Where the numbers come from, how they were tested, and the limits.',
  ],
  'case-study': [
    'Case study | OverClock',
    'A cricket decision, 3D and tested models: what was built, what the data showed and what is still missing.',
  ],
  lab: ['Animation lab | OverClock', 'Play each 3D animation on its own.'],
  tagger: ['Tagger | OverClock', 'Record how long each over takes.'],
}

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/**
 * Writes one HTML file per address, so any static host can serve a deep link without special
 * settings, and a shared link shows its own title. SITE_URL adds the absolute links that
 * previews need.
 */
export function staticPages(): Plugin {
  let out = 'dist'
  return {
    name: 'static-pages',
    apply: 'build',
    configResolved(config) {
      out = config.build.outDir
    },
    closeBundle() {
      const site = process.env.SITE_URL?.replace(/\/$/, '')
      const html = readFileSync(join(out, 'index.html'), 'utf8')
      const manifest = manifestSchema.parse(
        JSON.parse(readFileSync('public/data/manifest.json', 'utf8')),
      )
      const save = (path: string, title?: string, description?: string) => {
        let page = html
        if (title) page = page.replace(/<title>.*?<\/title>/, `<title>${escape(title)}</title>`)
        if (description)
          page = page.replace(/(name="description"\s+content=")[^"]*/, `$1${escape(description)}`)
        const shown = /<title>(.*?)<\/title>/.exec(page)?.[1] ?? ''
        const about = /name="description"\s+content="([^"]*)/.exec(page)?.[1] ?? ''
        const tags = [
          `<meta property="og:type" content="website" />`,
          `<meta property="og:title" content="${shown}" />`,
          `<meta property="og:description" content="${about}" />`,
          ...(site
            ? [
                `<link rel="canonical" href="${site}/${path && `${path}/`}" />`,
                `<meta property="og:url" content="${site}/${path && `${path}/`}" />`,
                `<meta property="og:image" content="${site}/photos/preview.jpg" />`,
                `<meta property="og:image:alt" content="A 3D bowler and batters on a floodlit cricket ground." />`,
                `<meta name="twitter:card" content="summary_large_image" />`,
              ]
            : []),
        ]
        const file = join(out, path, 'index.html')
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, page.replace('</head>', `  ${tags.join('\n    ')}\n  </head>`))
      }
      // Copied before the tags go in: an unknown address has no page of its own to describe.
      copyFileSync(join(out, 'index.html'), join(out, '404.html'))
      for (const [path, [title, description]] of Object.entries(PAGES))
        save(path, title, description)
      for (const m of manifest.matches)
        save(`match/${m.id}`, `${m.title} | OverClock`, 'Replay this T20 match over by over.')
      save('')
    },
  }
}
