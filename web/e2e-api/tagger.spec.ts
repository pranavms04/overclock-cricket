import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const API = 'http://localhost:8001'

test('sign in, time a real match, save it, edit it and publish it', async ({ page, request }) => {
  await page.goto('/tagger')
  await page.getByLabel('Password').fill('not the password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong password')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Pick a match from the loaded scorecards; its details and bowlers are filled in.
  await page.getByRole('searchbox').fill('blues 2026')
  await page.getByRole('button', { name: /Tag innings 1 of Reds v Blues/ }).click()
  await expect(page.getByTestId('replay-time')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.getByLabel('Bowler of over 1')).toHaveValue('X One')
  await page.getByLabel('Bowling type of over 1').selectOption('spin')
  await page.getByLabel('Set the clock to this replay time').fill('0:04:00')
  await page.keyboard.press('Enter')
  await page.keyboard.press('e')
  await expect(page.getByText(/0 wickets logged, but the scorecard has 1/)).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('status')).toHaveText('Draft saved to the database')
  expect(await (await request.get(`${API}/matches`)).json()).toEqual([])

  // Close it, open it again from the database, change it and publish it.
  await page.getByRole('button', { name: 'Close innings' }).click()
  await page.getByRole('button', { name: 'Open Reds v Blues, innings 1' }).click()
  await expect(page.getByLabel('Bowling type of over 1')).toHaveValue('spin')
  await page.getByText(/Correct the log/).click()
  await page.getByLabel('Time of Over 1 ends').fill('0:03:20')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('cell', { name: '3:20' })).toBeVisible()
  await page.getByRole('button', { name: 'Save as finished' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved and marked as finished')

  const [match] = (await (await request.get(`${API}/matches`)).json()) as { id: number }[]
  const timings = (await (await request.get(`${API}/matches/${match?.id}`)).json()) as {
    is_sample: boolean
    innings: { overs: unknown[] }[]
  }
  expect(timings.is_sample).toBe(false)
  expect(timings.innings[0]?.overs[0]).toMatchObject({
    bowler: 'X One',
    bowler_type: 'spin',
    start_seconds: 0,
    end_seconds: 200,
  })

  // Signing out hides the tool; work in the browser is still there afterwards.
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Password')).toBeVisible()
  expect((await request.get(`${API}/tagger/innings`)).status()).toBe(401)
})

test('losing the API mid-innings loses no work', async ({ page }) => {
  await page.goto('/tagger')
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Tag innings 2 of Reds v Blues/ }).click()
  await expect(page.getByTestId('replay-time')).toBeVisible()
  await page.keyboard.press('Space')
  await page.getByLabel('Set the clock to this replay time').fill('0:03:00')
  await page.keyboard.press('Enter')
  await page.keyboard.press('e')
  await page.route(`${API}/**`, (route) => route.abort())
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('status')).toHaveText(/still in this browser/)
  await page.unroute(`${API}/**`)
  await page.reload()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('status')).toHaveText('Draft saved to the database')
})
