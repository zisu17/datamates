import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, RefreshCw, Search, Star, Table2, Network } from 'lucide-react'
import {
  group,
  sortRows,
  tabSeparated,
  useResource,
  type Catalog,
  type Go,
  type Model,
  type Sample,
} from './data'

interface Props {
  catalog: Catalog
  go: Go
  id?: string
  favorites: string[]
  toggle: (id: string) => void
}

export function Explorer({ catalog, go, id, favorites, toggle }: Props) {
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState('미리보기')
  const [limit, setLimit] = useState(50)
  const [tick, setTick] = useState(0)
  const active = catalog.items.find((m) => m.id === id) || catalog.items[0]
  const shown = catalog.items.filter((m) =>
    [m.name, m.phys, m.desc].some((s) => s?.toLowerCase().includes(filter.trim().toLowerCase())),
  )
  const selected = useRef<HTMLButtonElement>(null)
  const query = useResource<Sample>(
    active && tab !== 'SQL'
      ? `catalog/${encodeURIComponent(active.id)}/preview?limit=${limit}&include_total=${active.kind !== 'source'}`
      : '',
    catalog.catalog,
    tick,
  )
  useEffect(() => {
    if (!selected.current && id) setFilter('')
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [id])
  const fields = useMemo(() => {
    if (!active) return []
    const documented = new Map(active.cols.map((c) => [c[0], c]))
    const col = query.data?.columns ?? []
    return [...new Set([...col, ...documented.keys()])].map((name) => {
      const info = documented.get(name)
      return {
        name,
        type: query.data?.types?.[col.indexOf(name)] || info?.[2] || '—',
        label: active.colDesc[name] || (info?.[1] !== name ? info?.[1] : '') || '—',
        required: info?.[3] || '—',
      }
    })
  }, [active, query.data])
  if (!active)
    return (
      <div className="empty">
        등록된 테이블이 없습니다.
        <button className="secondary" onClick={() => go('modeling')}>
          데이터 맵 보기
        </button>
        <button className="link" onClick={() => go('ingest')}>
          데이터 수집 열기
        </button>
      </div>
    )
  return (
    <div className="explorer">
      <section className="catalog" aria-label="테이블 목록">
        <h2>테이블 목록</h2>
        <label className="filter">
          <Search size={15} />
          <input
            type="search"
            value={filter}
            placeholder="테이블 검색"
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && shown[0]) go('tables', shown[0].id)
            }}
          />
        </label>
        <div className="scroll">
          {['SOURCE', 'DATA MODEL', 'DATA MART'].map((g) => {
            const items = shown
              .filter((m) => group(m) === g)
              .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)))
            return (
              items.length > 0 && (
                <div key={g}>
                  <h4>
                    {g} <span>{items.length}</span>
                  </h4>
                  {items.map((m) => (
                    <button
                      key={m.id}
                      ref={m === active ? selected : null}
                      aria-current={m === active}
                      title={m.phys}
                      onClick={() => go('tables', m.id)}
                    >
                      <Table2 className="typeIcon" size={15} data-group={g} />
                      <span>{m.name}</span>
                      {favorites.includes(m.id) && <Star className="saved" size={13} />}
                    </button>
                  ))}
                </div>
              )
            )
          })}
          {!shown.length && <div className="empty">검색 결과 없음</div>}
        </div>
      </section>
      <section className="inspect">
        <div className="tableHead">
          <div>
            <h2 title={active.name}>{active.name}</h2>
            <code>{active.phys}</code>
          </div>
          <button
            className="icon star"
            aria-pressed={favorites.includes(active.id)}
            title="즐겨찾기"
            onClick={() => toggle(active.id)}
          >
            <Star size={16} />
          </button>
          <button className="secondary" onClick={() => go('modeling', active.id)}>
            <Network size={15} /> 데이터 맵 보기
          </button>
        </div>
        <div className="tabs">
          {['미리보기', '컬럼', 'SQL'].map((t) => (
            <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t}>
              {t}
            </button>
          ))}
          <span className="spacer" />
          {tab === '미리보기' && (
            <select aria-label="조회 행 수" value={limit} onChange={(e) => setLimit(+e.target.value)}>
              {[20, 50, 100, 200].map((n) => (
                <option value={n} key={n}>
                  {n}행
                </option>
              ))}
            </select>
          )}
          {tab !== 'SQL' && (
            <button
              className="icon"
              title="다시 조회"
              disabled={query.busy}
              onClick={() => setTick(tick + 1)}
            >
              <RefreshCw size={15} />
            </button>
          )}
        </div>
        {tab === 'SQL' ? (
          <SQL model={active} />
        ) : tab === '컬럼' && fields.length ? (
          <div className="scroll">
            {active.desc && <p className="description">{active.desc}</p>}
            <table className="schema">
              <thead>
                <tr>
                  {['컬럼', '유형', '필수 여부', '설명'].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => (
                  <tr key={f.name}>
                    <td>{f.name}</td>
                    <td>{f.type}</td>
                    <td>{f.required}</td>
                    <td>{f.label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : query.error ? (
          <div className="empty" role="alert">
            {query.error}
            <button className="link" onClick={() => setTick(tick + 1)}>
              다시 시도
            </button>
          </div>
        ) : !query.data ? (
          <div role="status" className="empty">
            테이블을 읽는 중…
          </div>
        ) : (
          <Grid key={active.id + '/' + limit} sample={query.data} busy={query.busy} />
        )}
      </section>
    </div>
  )
}

function SQL({ model }: { model: Model }) {
  const [notice, setNotice] = useState('')
  if (!model.sql) return <div className="empty">이 테이블에는 모델 SQL이 없습니다.</div>
  return (
    <div className="scroll">
      <div className="tools">
        <button
          className="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(model.sql!)
              setNotice('복사됨')
            } catch {
              setNotice('클립보드 권한을 확인하세요.')
            }
          }}
        >
          <Copy size={14} />
          SQL 복사
        </button>
        <span role="status">{notice}</span>
      </div>
      <pre>{model.sql}</pre>
    </div>
  )
}

function Grid({ sample, busy }: { sample: Sample; busy: boolean }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ index: -1, asc: true })
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [message, setMessage] = useState('')
  const [widths, setWidths] = useState<Record<number, number>>({})
  const rows = useMemo(() => sortRows(sample.rows, sort.index, sort.asc, query), [sample, sort, query])
  const chosen = rows.filter((_, i) => selected.has(i))
  useEffect(() => {
    setSelected(new Set())
    setMessage('')
  }, [rows])
  async function copy() {
    try {
      await navigator.clipboard.writeText(tabSeparated([sample.columns, ...(chosen.length ? chosen : rows)]))
      setMessage(`${chosen.length || rows.length}행 복사됨`)
    } catch {
      setMessage('클립보드 접근을 허용해 주세요.')
    }
  }
  return (
    <>
      <div className="tools">
        <label className="filter">
          <Search size={15} />
          <input
            type="search"
            placeholder="조회한 행에서 찾기"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="spacer" />
        <small role="status">{busy ? '갱신 중…' : message}</small>
        <button className="secondary" disabled={!rows.length} onClick={copy}>
          <Copy size={14} />
          {chosen.length ? `선택 ${chosen.length}행` : '결과'} 복사
        </button>
      </div>
      <div
        className="scroll dataGrid"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
            e.preventDefault()
            void copy()
          }
        }}
      >
        <table>
          <thead>
            <tr>
              <th className="selector">
                <input
                  type="checkbox"
                  aria-label="전체 선택"
                  checked={!!rows.length && selected.size === rows.length}
                  onChange={(e) => setSelected(new Set(e.target.checked ? rows.keys() : []))}
                />
              </th>
              {sample.columns.map((col, i) => (
                <th key={i} aria-sort={sort.index === i ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
                  <button
                    style={{ width: widths[i] ?? Math.min(300, Math.max(136, col.length * 8 + 42)) }}
                    title={col}
                    onClick={() => setSort({ index: i, asc: sort.index !== i || !sort.asc })}
                  >
                    <span>
                      {col}
                      <small>{sample.types?.[i]}</small>
                    </span>
                    {sort.index === i && (sort.asc ? <ArrowUp size={14} /> : <ArrowDown size={14} />)}
                  </button>
                  <span
                    className="resizer"
                    onPointerDown={(e) => {
                      const start = e.clientX,
                        size = e.currentTarget.parentElement!.offsetWidth
                      e.currentTarget.setPointerCapture(e.pointerId)
                      e.currentTarget.onpointermove = (ev) =>
                        setWidths((w) => ({
                          ...w,
                          [i]: Math.max(85, Math.min(800, size + ev.clientX - start)),
                        }))
                    }}
                    onLostPointerCapture={(e) => {
                      e.currentTarget.onpointermove = null
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} aria-selected={selected.has(i)}>
                <td className="selector">
                  <input
                    type="checkbox"
                    aria-label={`${i + 1}행 선택`}
                    checked={selected.has(i)}
                    onChange={() => {
                      const next = new Set(selected)
                      if (!next.delete(i)) next.add(i)
                      setSelected(next)
                      setMessage('')
                    }}
                  />
                </td>
                {row.map((v, k) => (
                  <td key={k} title={String(v)}>
                    <div
                      style={{
                        width: widths[k] ?? Math.min(300, Math.max(136, sample.columns[k].length * 8 + 42)),
                      }}
                    >
                      {v === null ? <em>NULL</em> : String(v)}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="empty">표시할 행이 없습니다.</div>}
      </div>
      <footer>
        {sample.columns.length}개 컬럼 <span>·</span> {rows.length.toLocaleString()}행 표시
        {sample.totalRows != null && (
          <>
            <span> / </span>전체 {sample.totalRows.toLocaleString()}행
          </>
        )}
      </footer>
    </>
  )
}
