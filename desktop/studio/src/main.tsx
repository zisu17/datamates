import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Search, X } from 'lucide-react'
import { menu, pages, title, type Catalog, type Go, type Metric, type Route } from './data'
import { Explorer } from './Explorer'
import './style.css'

const urlFor = ({ page, id }: Route) => '#/' + page + (id ? '/' + encodeURIComponent(id) : '')

function Palette({
  catalog,
  metrics,
  go,
  close,
}: {
  catalog: Catalog
  metrics?: Metric[]
  go: Go
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const choices: (Route & { name: string; detail: string })[] = [
    ...menu.map((page) => ({ page, id: undefined, name: pages[page].name, detail: '메뉴' })),
    ...catalog.items.map((m) => ({ page: 'tables' as const, id: m.id, name: m.name, detail: m.phys })),
    ...catalog.pipelines.map((p) => ({
      page: 'pipeline' as const,
      id: p.id,
      name: p.name,
      detail: '파이프라인',
    })),
    ...(metrics || []).map((m) => ({ page: 'metadata' as const, id: m.ref, name: title(m), detail: m.ref })),
  ]
    .filter((o) => [o.name, o.detail, o.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 80)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  useEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const pick = (i: number) => {
    if (choices[i]) {
      close()
      go(choices[i].page, choices[i].id)
    }
  }
  return (
    <dialog
      className="dm-palette"
      ref={ref}
      aria-label="통합 검색"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="query">
        <Search size={19} />
        <input
          autoFocus
          type="text"
          placeholder="메뉴, 테이블, 지표, 파이프라인 검색"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') pick(index)
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex(Math.max(0, Math.min(choices.length - 1, index + (e.key === 'ArrowUp' ? -1 : 1))))
            }
          }}
        />
        <button className="icon" title="닫기" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="results scroll" role="listbox">
        {choices.map((o, i) => {
          const Icon = pages[o.page].icon
          return (
            <button
              key={urlFor(o)}
              id={'item' + i}
              role="option"
              aria-selected={i === index}
              onClick={() => pick(i)}
            >
              <Icon size={16} />
              <span>{o.name}</span>
              <small>{o.detail}</small>
            </button>
          )
        })}
        {!choices.length && <div className="empty">검색 결과 없음</div>}
      </div>
    </dialog>
  )
}

let list: Root
let palette: Root
let visible = false

export function init(host: HTMLElement) {
  list = createRoot(host)
  palette = createRoot(document.body.appendChild(document.createElement('div')))
}

export function showList(props: ComponentProps<typeof Explorer>) {
  visible = true
  list.render(<Explorer {...props} />)
}

export function closeList() {
  if (visible) list.render(null)
  visible = false
}

export function search(catalog: Catalog, metrics: Metric[], go: Go) {
  palette.render(<Palette catalog={catalog} metrics={metrics} go={go} close={() => palette.render(null)} />)
}
