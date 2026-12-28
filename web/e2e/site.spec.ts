import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const PAGES = [
  { path: '/', heading: /clock is a fielder too/i, sample: 3 },
  { path: '/decide', heading: /who bowls next/i, sample: true },
  { path: '/match', heading: /match replay/i, sample: true },
  { path: '/match/sample-001', heading: /mesa kites v harbour lanterns/i, sample: true },
  {
    path: '/match/gujarat-titans-v-royal-challengers-bengaluru-2026-05-31',
    heading: /gujarat titans v royal/i,
    sample: false,
  },
  { path: '/insights', heading: /insights/i, sample: 4 },
  { path: '/method', heading: /method/i, sample: false },
  { path: '/case-study', heading: /case study/i, sample: false },
  { path: '/lab', heading: /animation lab/i, sample: false },
  { path: '/tagger', heading: /tagger/i, sample: false },
  { path: '/no-such-page', heading: /page not found/i, sample: false },
]

for (const { path, heading, sample } of PAGES) {
  test(`${path} loads, is accessible and fits the screen`, async ({ page }) => {
    const problems: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text())
    })
    page.on('pageerror', (e) => problems.push(e.message))

    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await expect(page.getByText(/not affiliated with the BCCI/i)).toBeVisible()
    await expect(page.getByText(/^Sample data/)).toHaveCount(Number(sample))

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
    expect(problems).toEqual([])
  })
}

test('the story plays with the scroll, forwards and backwards', async ({ page }) => {
  await page.goto('/')
  const step = page.locator('nav[aria-label="Story"] [aria-current="step"]')
  await expect(step).toHaveText(/Scene 1/)
  const goTo = (n: number) =>
    page.evaluate((id) => document.getElementById(id)?.scrollIntoView(), `scene-${n}`)
  for (const n of [2, 3, 4, 5, 6, 7, 4, 1]) {
    await goTo(n)
    await expect(step).toHaveText(new RegExp(`Scene ${n}`))
    await expect(page.locator('[data-split]')).toHaveCount(n === 4 ? 1 : 0)
  }
})

test('the page scrolls exactly as far as asked, and can be left at any point', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => window.scrollTo(0, 1500))
  await page.waitForTimeout(900)
  expect(await page.evaluate(() => window.scrollY)).toBe(1500)
  await page.getByRole('link', { name: 'Skip to the decision' }).click()
  await expect(page.getByRole('heading', { name: /who bowls next/i })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('the progress bar jumps to a scene by keyboard', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Scene 3: The penalty' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: /you lose a fielder/i })).toBeInViewport()
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Scene 3/)
})

test('navigation moves focus to the new page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Method' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Method' })).toBeVisible()
  await expect(page.locator('#main')).toBeFocused()
})

test('an unknown match says so', async ({ page }) => {
  await page.goto('/match/nope')
  await expect(page.getByRole('heading', { name: /match not found/i })).toBeVisible()
})

test('a failed download offers a retry that works', async ({ page }) => {
  await page.route('**/data/manifest.json', (route) => route.abort())
  await page.goto('/match')
  const retry = page.getByRole('button', { name: /try again/i })
  await expect(retry).toBeVisible()
  await page.unroute('**/data/manifest.json')
  await retry.click()
  await expect(page.getByRole('link', { name: /return match/i })).toBeVisible()
})

test('the 3D ground draws, and swaps to the 2D plan on request', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: '2D plan' }).click()
  await expect(page.locator('canvas')).toHaveCount(0)
  await expect(page.getByRole('img', { name: /boundary rope is a glowing ring/i })).toBeVisible()
})

test('without WebGL every scene falls back to the 2D plan', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  for (const path of ['/', '/decide', '/lab']) {
    await page.goto(path)
    await expect(page.locator('main svg[role="img"]')).toBeVisible()
    await expect(page.locator('canvas')).toHaveCount(0)
  }
})

test('reduced motion holds the scene still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const scene = page.locator('[data-scene]')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(2500)
  const before = await scene.screenshot()
  await page.waitForTimeout(800)
  expect((await scene.screenshot()).equals(before)).toBe(true)
})

test('a full innings can be played, and its link replays it', async ({ page }) => {
  await page.goto('/decide?m=sample-chase&s=7')
  // On the plan, because CI draws 3D without a GPU; the next test plays an over in 3D.
  await page.getByRole('button', { name: '2D plan' }).click()
  let last = 'K. Adeni'
  for (let over = 13; over <= 20; over++) {
    const heading = page.getByRole('heading', { name: `Choose who bowls over ${over}` })
    const end = page.getByRole('heading', { name: /your captaincy vs the model/i })
    await expect(heading.or(end)).toBeVisible()
    if (await end.isVisible()) break
    // Whoever bowled the last over is never offered again straight away.
    if (last) await expect(page.getByRole('button', { name: `Bowl ${last}` })).toHaveCount(0)
    last = (
      await page
        .getByRole('button', { name: /^Bowl / })
        .first()
        .innerText()
    )
      .replace('Bowl ', '')
      .trim()
    await page
      .getByRole('button', { name: /^Bowl / })
      .first()
      .click()
    await page.getByRole('button', { name: 'Skip to result' }).click()
  }
  await expect(page.getByRole('heading', { name: /your captaincy vs the model/i })).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([])

  const table = await page.getByRole('table').innerText()
  await page.goto(await page.getByLabel('Link to this innings').inputValue())
  expect(await page.getByRole('table').innerText()).toBe(table)

  await page.getByRole('button', { name: 'Same luck again' }).click()
  await expect(page.getByRole('heading', { name: 'Choose who bowls over 13' })).toBeFocused()
})

test('an over plays through by itself, by keyboard, and can be undone', async ({ page }) => {
  test.slow() // drawn without a graphics card
  await page.goto('/decide?m=sample-chase&s=7')
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeDisabled()
  await page.getByRole('button', { name: 'Bowl L. Voss' }).focus()
  await expect(page.getByText('Penalty risk, L. Voss')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Over 13: L. Voss bowling' })).toBeFocused()
  await page.getByRole('button', { name: '2x' }).click()
  await expect(page.getByRole('heading', { name: 'Choose who bowls over 14' })).toBeVisible({
    timeout: 45_000,
  })
  await undo.click()
  await expect(page.getByRole('heading', { name: 'Choose who bowls over 13' })).toBeVisible()
})

test('more dew lowers the spinner’s chances and extra time lowers the risk', async ({ page }) => {
  await page.goto('/decide?m=sample-chase&s=7')
  const voss = page.locator('li', { hasText: 'L. Voss' })
  const win = async () => parseInt(/(\d+)% win/.exec(await voss.innerText())?.[1] ?? '', 10)
  const before = await win()
  await page.getByRole('slider', { name: 'Dew now' }).focus()
  await page.keyboard.press('End')
  await expect.poll(win).toBeLessThan(before)
  await page.getByRole('slider', { name: 'Extra time' }).focus()
  await page.keyboard.press('End')
  await expect(voss).toContainText(/Penalty risk\s*0%/)
})

test('the real situation says which parts are invented, and has no dew control', async ({
  page,
}) => {
  await page.goto('/decide')
  await expect(page.getByLabel('Situation')).toHaveValue(/^(?!sample)/)
  await expect(page.getByText('Sample data: times and penalty cost')).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Extra time' })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Dew now' })).toHaveCount(0)
  await page.getByLabel('Situation').selectOption('sample-chase')
  await expect(page.getByRole('slider', { name: 'Dew now' })).toBeVisible()
  await expect(page.getByText('Sample data', { exact: true })).toBeVisible()
})

test('every real situation opens from the menu with a choice of bowlers', async ({ page }) => {
  test.slow()
  await page.goto('/decide')
  const menu = page.getByLabel('Situation')
  await expect(menu).toBeVisible()
  const ids = await menu
    .locator('option')
    .evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value))
  const real = ids.filter((id) => !id.startsWith('sample'))
  expect(real.length).toBeGreaterThan(5)
  // Names end with the date; newest first.
  const dates = real.map((id) => id.slice(-10))
  expect(dates).toEqual([...dates].sort().reverse())
  for (const id of real) {
    await menu.selectOption(id)
    await expect(page).toHaveURL(new RegExp(id))
    await expect(page.getByText('Sample data: times and penalty cost')).toBeVisible()
    expect(await page.getByRole('button', { name: /^Bowl / }).count()).toBeGreaterThan(2)
  }
})

test('the end of a real chase says what really happened', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/decide?m=mumbai-indians-2019-05-12&s=7')
  const end = page.getByRole('heading', { name: /your captaincy vs the model/i })
  for (let over = 13; over <= 20; over++) {
    await expect(
      page.getByRole('heading', { name: `Choose who bowls over ${over}` }).or(end),
    ).toBeVisible()
    if (await end.isVisible()) break
    // Not before the end, or it would spoil the match.
    await expect(page.getByText('What really happened')).toHaveCount(0)
    await page
      .getByRole('button', { name: /^Bowl / })
      .first()
      .click()
  }
  await expect(page.getByRole('heading', { name: 'What really happened' })).toBeVisible()
  await expect(page.getByText(/Mumbai Indians won by 1 run\./)).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})

test('the case study shows its numbers and leads to a playable match', async ({ page }) => {
  const results = JSON.parse(readFileSync('public/data/results.json', 'utf8')) as {
    matches: number
  }
  await page.goto('/case-study')
  await expect(page.getByText(`${results.matches.toLocaleString('en')} IPL matches`)).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/undefined|NaN/)
  await expect(page.getByRole('link', { name: 'pranavms04 on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/pranavms04',
  )
  await page.getByRole('link', { name: 'Captain the 2019 final' }).click()
  await expect(page.getByLabel('Situation')).toHaveValue('mumbai-indians-2019-05-12')
})

test('a broken innings link starts a new one', async ({ page }) => {
  await page.goto('/decide?m=sample-chase&s=7&o=adeni.40')
  await expect(page.getByText(/not a legal innings/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Choose who bowls over 13' })).toBeVisible()
})

test('with reduced motion the result comes straight away', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/decide?m=sample-chase&s=7')
  await page.getByRole('button', { name: 'Bowl L. Voss' }).click()
  await expect(page.getByRole('heading', { name: 'Choose who bowls over 14' })).toBeVisible()
})

test('an innings can be timed, reloaded and downloaded with no API', async ({ page }) => {
  await page.goto('/tagger')
  await page.getByRole('button', { name: 'Work without the database' }).click()
  await page.getByRole('button', { name: 'Start with an empty innings' }).click()
  await page.keyboard.press('Space')
  await expect(page.getByRole('status')).toHaveText(/Over 1 starts/)
  await page.keyboard.press('w')
  await expect(page.getByRole('button', { name: /Wicket: play restarts/ })).toBeVisible()
  await page.getByLabel('Set the clock to this replay time').fill('0:03:30')
  await page.keyboard.press('Enter')
  await page.keyboard.press('e')
  await expect(page.getByRole('status')).toHaveText(/Over 1 ends at 0:03:3/)
  await expect(page.getByRole('cell', { name: '3:30' })).toBeVisible()
  await page.keyboard.press('Space')
  await page.keyboard.press('e')
  await expect(page.getByText(/No over is shorter than 60/)).toBeVisible()
  await page.keyboard.press('z')
  await expect(page.getByText(/No over is shorter than 60/)).toBeHidden()

  // Letters typed into a box are text, not tags.
  await page.getByLabel('Bowler of over 1').fill('Twe')
  await page.getByLabel('Bowler of over 1').press('r')
  await expect(page.getByLabel('Bowler of over 1')).toHaveValue('Twer')

  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations).toEqual([])
  const wide = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(wide).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)

  await page.reload()
  await page.getByRole('button', { name: 'Work without the database' }).click()
  await expect(page.getByLabel('Bowler of over 1')).toHaveValue('Twer')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ])
  const csv = readFileSync(await download.path(), 'utf8').split('\r\n')
  expect(csv[1]).toMatch(/,1,Twer,,0,21\d,21\d,1,/)
  expect(csv).toHaveLength(3) // header, one finished over, end of file
})

test('one choice of over moves the field, the panel and every chart', async ({ page }) => {
  await page.goto('/match/sample-001?innings=2')
  const charts = page.getByRole('img', { name: /The table below lists every over/ })
  await expect(charts).toHaveCount(3)
  const isAt = async (over: number) => {
    await expect(page.getByRole('heading', { level: 2, name: `Over ${over}:` })).toBeVisible()
    for (const chart of await charts.all())
      await expect(chart).toHaveAccessibleName(new RegExp(`After over ${over}:`))
    // The 2D plan carries the description until the 3D has loaded.
    const words = `The ground after over ${over}.`
    await expect(
      page
        .getByText(words)
        .or(page.getByRole('img', { name: words }))
        .first(),
    ).toBeAttached({ timeout: 15_000 })
    await expect(page).toHaveURL(new RegExp(`over=${over}(&|$)`))
  }
  await page.getByRole('slider').fill('12')
  await isAt(12)
  await page.getByRole('button', { name: 'Next' }).click()
  await isAt(13)
  // Over 20 sits at the right-hand end of the plot.
  const box = await charts.last().boundingBox()
  if (!box) throw new Error('the chart has no size')
  await charts.last().click({ position: { x: box.width - 16, y: box.height / 2 } })
  await isAt(20)
  await expect(page.getByText('Penalty', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'First innings: Mesa Kites bat' }).click()
  await isAt(1)
})

test('a replayed over plays to its end and stops', async ({ page }) => {
  test.slow() // drawn without a graphics card
  await page.goto('/match/sample-001?innings=1&over=3')
  await page.getByRole('button', { name: '2x' }).click()
  await page.getByRole('button', { name: 'Play this over' }).click()
  await expect(page.getByText('Not bowled yet').first()).toBeAttached()
  await expect(page.getByRole('button', { name: 'Play this over' })).toBeVisible({
    timeout: 45_000,
  })
  await expect(page.getByText('Not bowled yet')).toHaveCount(0)
})

test('a real match says it has no clock instead of inventing one', async ({ page }) => {
  await page.goto('/match')
  await page.getByRole('link', { name: /Gujarat Titans v Royal Challengers/ }).click()
  await expect(page.getByText(/nobody has timed it/i)).toBeVisible()
  await expect(page.getByText(/^Sample data/)).toHaveCount(0)
  await expect(page.getByText('Penalty risk', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('img', { name: /^Win chance/ })).toBeVisible()
})

test('every chart on Insights states its sample size, and invented ones are marked', async ({
  page,
}) => {
  await page.goto('/insights')
  const numbers = page.getByText('See the numbers')
  await expect(numbers).toHaveCount(8)
  await expect(page.getByText(/^(Invented: )?[\d,]+ (full )?overs/)).toHaveCount(8)
  await expect(page.getByText(/^Invented: /)).toHaveCount(4)
  await numbers.first().click()
  await expect(page.getByRole('table')).toBeVisible()
})

test('each address has its own file and title, for hosts without redirect rules', async ({
  request,
}) => {
  const html = async (path: string) => (await request.get(path)).text()
  expect(await html('/decide/index.html')).toContain('<title>Captain’s decision | OverClock')
  expect(await html('/match/sample-001/index.html')).toContain('<title>Mesa Kites v Harbour')
  expect(await html('/case-study/index.html')).toContain('<title>Case study | OverClock')
  expect(await html('/404.html')).toContain('id="root"')
})

test('the 3D gives up detail when it cannot keep up, and keeps running', async ({ page }) => {
  test.slow() // test browsers draw without a graphics card, which is slow enough to trigger this
  await page.goto('/lab')
  const scene = page.locator('[data-scene="3d"]')
  await expect(scene).toBeAttached({ timeout: 30_000 })
  await expect(scene).not.toHaveAttribute('data-drop', '0', { timeout: 45_000 })
  await expect(scene.locator('canvas')).toBeVisible()
})
