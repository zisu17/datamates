import { useEffect, useState } from 'react'
import {
  House,
  Table2,
  Download,
  Boxes,
  Workflow,
  ShieldCheck,
  Network,
  ChartNoAxesColumn,
} from 'lucide-react'

export const pages = {
  home: { name: '홈', icon: House },
  tables: { name: '테이블 목록', icon: Table2 },
  ingest: { name: '데이터 수집', icon: Download },
  modeling: { name: '데이터 모델', icon: Boxes },
  pipeline: { name: '데이터 파이프라인', icon: Workflow },
  quality: { name: '데이터 품질', icon: ShieldCheck },
  metadata: { name: '데이터 시맨틱', icon: Network },
  analytics: { name: '데이터 분석', icon: ChartNoAxesColumn },
}
export type Page = keyof typeof pages
export const menu = Object.keys(pages) as Page[]
export type Route = { page: Page; id?: string }
export type Go = (page: Page, id?: string) => void
export type Model = {
  id: string
  name: string
  phys: string
  kind: string
  isMart: boolean
  desc: string
  sql: string | null
  cols: [string, string, string, string][]
  colDesc: Record<string, string>
}
export type Catalog = {
  catalog: string
  items: Model[]
  pipelines: { id: string; name: string; status: string }[]
}
export type Metric = { name: string; ref: string; status: string; description: string }
export type Cell = string | number | boolean | null
export type Sample = { columns: string[]; types: string[]; rows: Cell[][]; totalRows: number | null }
export const group = (m: Pick<Model, 'kind' | 'isMart'>) =>
  m.kind === 'source' ? 'SOURCE' : m.isMart ? 'DATA MART' : 'DATA MODEL'
export const title = (m: Metric) => {
  const label = m.description?.split('. ')[0]
  return label && label.length <= 32 && !label.endsWith('다') ? label : m.name
}
export function useResource<T>(path: string, catalog: string, revision: number) {
  const key = JSON.stringify([catalog, path])
  const [snapshot, set] = useState<{ key: string; data?: T; error?: string; busy: boolean }>({
    key,
    busy: true,
  })
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 45000)
    set((prev) => ({ key, data: key === prev.key ? prev.data : undefined, busy: true }))
    fetch('/api/v1/' + path, {
      headers: catalog ? { 'X-Catalog': catalog } : {},
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const body = await res.json()
        if (!res.ok) throw new Error(body.message || body.detail || '데이터를 읽을 수 없습니다.')
        if (active) set({ key, data: body, busy: false })
      })
      .catch((err) => {
        if (active)
          set({
            key,
            busy: false,
            error: controller.signal.aborted ? '조회 시간이 초과되었습니다.' : err.message,
          })
      })
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [path, catalog, key, revision])
  return snapshot.key === key ? snapshot : { busy: true, data: undefined, error: undefined }
}

export function sortRows(rows: Cell[][], column: number, ascending: boolean, filter: string) {
  const query = filter.trim().toLowerCase()
  const matches = query
    ? rows.filter((row) => row.some((v) => String(v).toLowerCase().includes(query)))
    : rows
  if (column < 0) return matches
  const collator = new Intl.Collator('ko', { numeric: true })
  return [...matches].sort((a, b) => {
    const x = a[column],
      y = b[column]
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    return (
      (ascending ? 1 : -1) *
      (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)))
    )
  })
}

export function tabSeparated(rows: Cell[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null ? '' : String(cell)
          return /[\t\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
        })
        .join('\t'),
    )
    .join('\n')
}
