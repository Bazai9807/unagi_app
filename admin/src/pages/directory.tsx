import { type ReactNode } from 'react';
import { ChevronRight, Search, ChevronLeft } from 'lucide-react';
import { Empty, Panel, useControl } from '../ui';
export type RecordView = {
  key: string;
  title: string;
  subtitle?: string;
  keywords?: string;
  category?: string;
  status?: ReactNode;
  extra?: ReactNode;
  image?: ReactNode;
  body: ReactNode;
  actions?: ReactNode;
};
export function Pair({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pair">
      <span>{title}</span>
      <strong>{children ?? '—'}</strong>
    </div>
  );
}
export function Portrait({ name, sub }: { name: string; sub?: string }) {
  return (
    <div className="portrait">
      <span className="initial">{name[0]?.toUpperCase()}</span>
      <div>
        <strong>{name}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
}
export function Directory({
  list,
  title,
  empty,
  placeholder = 'Поиск',
  filter = 'Все статусы',
  tabs = false,
}: {
  list: RecordView[];
  title: string;
  empty?: string;
  placeholder?: string;
  filter?: string;
  tabs?: boolean;
}) {
  const [q, setQ] = useControl<string>('query', ''),
    [key, select] = useControl<string>('selected', ''),
    [saved, setKind] = useControl<string>('group', ''),
    [page, setPage] = useControl<number>('page', 0);
  const categories = [...new Set(list.map((r) => r.category).filter((x): x is string => !!x))];
  const kind = categories.includes(saved) ? saved : '';
  const match = (s: string) => s.toLowerCase().replace(/[-()\s]/g, '');
  const rows = list.filter(
    (r) =>
      (!kind || r.category === kind) && match([r.title, r.subtitle, r.keywords].join(' ')).includes(match(q))
  );
  const last = Math.max(0, Math.ceil(rows.length / 12) - 1),
    num = Math.min(page, last),
    shown = rows.slice(num * 12, num * 12 + 12);
  const active = shown.find((r) => r.key === key) || shown[0];
  const change = (x: string) => {
    setKind(x);
    setPage(0);
    select('');
  };
  if (!list.length)
    return (
      <Panel title={title}>
        <Empty title={empty || 'Пока нет записей'}>Здесь появятся данные этого раздела</Empty>
      </Panel>
    );
  return (
    <>
      {tabs && categories.length > 0 && (
        <div className="tabs-lite">
          {['', ...categories].map((k) => (
            <button type="button" aria-pressed={kind === k} key={k} onClick={() => change(k)}>
              {k || 'Все'} · {k ? list.filter((r) => r.category === k).length : list.length}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        <label className="find">
          <Search size={18} />
          <input
            aria-label={placeholder}
            placeholder={placeholder}
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
              select('');
            }}
          />
        </label>
        {!tabs && !!categories.length && (
          <select aria-label={filter} value={kind} onChange={(e) => change(e.target.value)}>
            <option value="">{filter}</option>
            {categories.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <div className="split-view">
        <Panel title={title + ' · ' + rows.length}>
          {shown.map((r) => (
            <button
              className="record-btn"
              type="button"
              key={r.key}
              aria-pressed={r === active}
              onClick={() => {
                select(r.key);
                if (matchMedia('(max-width: 1050px)').matches)
                  document.getElementById('record-info')?.scrollIntoView({ block: 'start' });
              }}
            >
              {r.image === undefined ? <span className="initial">{r.title[0]?.toUpperCase()}</span> : r.image}
              <span className="record-name">
                <strong>{r.title}</strong>
                <small>{r.subtitle}</small>
              </span>
              {r.extra && <span className="record-extra">{r.extra}</span>}
              {r.status}
              <ChevronRight size={17} />
            </button>
          ))}
          {!rows.length && <Empty title="Ничего не найдено">Измените условия поиска</Empty>}
          {last > 0 && (
            <div className="pager-lite">
              <button
                type="button"
                className="btn"
                aria-label="Назад"
                disabled={!num}
                onClick={() => setPage(num - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              {num + 1} / {last + 1}
              <button
                type="button"
                className="btn"
                aria-label="Далее"
                disabled={num === last}
                onClick={() => setPage(num + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </Panel>
        {active && (
          <div className="side-info" id="record-info" key={active.key}>
            <Panel title={active.title} action={active.status}>
              <div className="panel-body">
                {active.body}
                {active.actions && <div className="actions">{active.actions}</div>}
              </div>
            </Panel>
          </div>
        )}
      </div>
    </>
  );
}
