import { QueryClient, useQuery } from '@tanstack/react-query'
import type { z } from 'zod'
import {
  insightsSchema,
  manifestSchema,
  matchSchema,
  resultsSchema,
  sampleTimesSchema,
  scenarioSchema,
  storySchema,
} from './schemas'

/** Static files only change on deploy, so never refetch within a visit. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: 1, networkMode: 'always' } },
})

export class NotFoundError extends Error {}

async function loadJson<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${path}`)
  // Static hosts often answer unknown paths with index.html and status 200.
  const isJson = response.headers.get('content-type')?.includes('json') ?? false
  if (response.status === 404 || (response.ok && !isJson)) throw new NotFoundError(path)
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`)
  return schema.parse(await response.json())
}

const skipMissing = (failures: number, error: Error) =>
  !(error instanceof NotFoundError) && failures < 1

export const useManifest = () =>
  useQuery({ queryKey: ['manifest'], queryFn: () => loadJson('manifest.json', manifestSchema) })

export const useStory = () =>
  useQuery({ queryKey: ['story'], queryFn: () => loadJson('story.json', storySchema) })

export const useResults = () =>
  useQuery({ queryKey: ['results'], queryFn: () => loadJson('results.json', resultsSchema) })

export const useInsights = () =>
  useQuery({ queryKey: ['insights'], queryFn: () => loadJson('insights.json', insightsSchema) })

export const useSampleTimes = (enabled: boolean) =>
  useQuery({
    queryKey: ['sample-times'],
    queryFn: () => loadJson('sample-times.json', sampleTimesSchema),
    enabled,
  })

export const useMatch = (id: string) =>
  useQuery({
    queryKey: ['match', id],
    queryFn: () => loadJson(`matches/${encodeURIComponent(id)}.json`, matchSchema),
    retry: skipMissing,
  })

export const useScenario = (id: string) =>
  useQuery({
    queryKey: ['scenario', id],
    queryFn: () => loadJson(`scenarios/${encodeURIComponent(id)}.json`, scenarioSchema),
    retry: skipMissing,
  })
