import { useControl, type Context, Header, Panel, Empty, Action, Notice, Pill } from '../ui';
import { List, type Order } from './orders';
type Row = { value: number; label: string; productId?: string };
type Report = {
  from?: string;
  to?: string;
  hourlyValue?: Row[];
  summary: Record<string, number>;
  byDay: Row[];
  byBrand: Row[];
  byBranch: Row[];
  byStatus: Row[];
  byPayment: Row[];
  byFulfillment: Row[];
  byHour: Row[];
  products: Row[];
  coverage: string;
  unavailable: string[];
};
const drill = (kind: string, title: string, value = '') => ({
  'data-action': 'report-drill',
  'data-kind': kind,
  'data-title': title,
  'data-value': value,
});
type Rub = Context['rub'];

function Stats({ s, rub, previous }: { s: Report['summary']; rub: Rub; previous?: Report }) {
  const entries: [string, string | number, string, string][] = [
    ['Сумма заказов', rub(s.orderValue), 'До вычета отмен и возвратов', 'all'],
    ['Заказы', s.orders, 'В выбранном периоде', 'all'],
    ['Средний чек', rub(s.average), 'Только выполненные заказы', 'completed'],
    ['Отмены', s.cancelled, 'Без переносов на другие точки', 'cancelled'],
    ['Переносы', s.transferred || 0, 'На другую точку', 'transferred'],
  ];
  return (
    <div className="stats">
      {entries.map(([title, value, foot, kind]) => (
        <article key={title} className="stat">
          <button className="stat-drill" {...drill(kind, title)}>
            <div className="stat-label">
              {title}
              <span>↗</span>
            </div>
            <div className="stat-value">{value}</div>
            <div className="stat-foot">
              {foot}
              {!!previous && (
                <small>
                  Ранее ·{' '}
                  {kind === 'all' && title === 'Сумма заказов'
                    ? rub(previous.summary.orderValue)
                    : kind === 'completed'
                      ? rub(previous.summary.average)
                      : previous.summary[kind === 'all' ? 'orders' : kind] || 0}
                </small>
              )}
            </div>
          </button>
          {kind === 'cancelled' && (
            <button className="refund-drill" {...drill('refunds', 'Возвраты')}>
              Возвраты: {rub(s.refunds)} →
            </button>
          )}
        </article>
      ))}
    </div>
  );
}

import { useState } from 'react';
import { RefreshCw, Download } from 'lucide-react';
type Period = { from: string; to: string; branch?: string };
type View = Context & { filters: Period; previous?: Report };
function Range({ overview, filters }: View) {
  return (
    <form id="filters" className="toolbar">
      <select aria-label="Точка" name="branch" defaultValue={filters.branch || ''}>
        <option value="">Все точки</option>
        {overview.branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.data.name}
          </option>
        ))}
      </select>
      <input type="hidden" name="mode" value="live" />
      <label>
        С <input type="date" name="from" defaultValue={filters.from} required />
      </label>
      <label>
        По <input type="date" name="to" defaultValue={filters.to} required />
      </label>
      <button className="btn primary" type="submit">
        Применить
      </button>
      <Action action="period-today">Сегодня</Action>
    </form>
  );
}
function Trend({ r, previous, hour, rub }: { r: Report; previous?: Report; hour: boolean; rub: Rub }) {
  const series = hour ? r.hourlyValue || [] : r.byDay,
    prior = hour ? previous?.hourlyValue : previous?.byDay;
  const [focus, set] = useState(-1);
  if (!series.length) return <Empty title="Нет заказов за период">Попробуйте другие даты</Empty>;
  const byKey = new Map(series.map((x) => [x.label, x.value]));
  const priorMap = new Map(prior?.map((x) => [x.label, x.value]));
  const dates = (data: Report | undefined) => (data?.from && data.to ? Date.parse(data.from) : 0);
  const span = hour ? 24 : r.to && dates(r) ? 1 + (Date.parse(r.to) - dates(r)) / 86400000 : 0;
  const labels = hour
    ? Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
    : span && span <= 366
      ? Array.from({ length: span }, (_, i) => new Date(dates(r) + 86400000 * i).toISOString().slice(0, 10))
      : series.map((x) => x.label);
  const data = labels.map((k, i) => ({
    label: k,
    value: byKey.get(k) || 0,
    prev: priorMap.get(hour ? k : new Date(dates(previous) + 86400000 * i).toISOString().slice(0, 10)) || 0,
  }));
  const max = data.reduce((v, x) => Math.max(v, x.value, x.prev), 1),
    step = 620 / Math.max(data.length, 1);
  const x = (i: number) => 60 + step * (i + 0.5),
    y = (v: number) => 204 - (176 * v) / max;
  const path = (key: 'prev' | 'value') =>
    data.map((d, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(d[key])).join(' ');
  const fmt = (s: string) => (hour ? s + ':00' : s.slice(8) + '.' + s.slice(5, 7));
  const active = data[focus];
  return (
    <div className="trend">
      <div className="legend">
        {active ? (
          <b>
            {fmt(active.label)} · {rub(active.value)}
          </b>
        ) : (
          'Сумма заказов'
        )}
        {previous && <span>Предыдущий период {active && rub(active.prev)}</span>}
      </div>
      <svg
        viewBox="0 0 700 240"
        width="100%"
        role="group"
        aria-label="Сумма заказов"
        onMouseLeave={() => set(-1)}
      >
        <defs>
          <linearGradient id="tint" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#ff6500" stopOpacity=".25" />
            <stop offset="1" stopColor="var(--plot-floor, #fff5ed)" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <path stroke="var(--plot-grid, #e4e6ed)" strokeDasharray="4 4" d={'M60 ' + y(t * max) + 'H680'} />
            <text x="54" textAnchor="end" y={y(t * max) + 4}>
              {((max * t) / 100).toLocaleString('ru', { notation: 'compact', maximumFractionDigits: 1 })}
            </text>
          </g>
        ))}
        {hour ? (
          <>
            <path fill="url(#tint)" d={path('value') + 'L' + x(data.length - 1) + ' 204L' + x(0) + ' 204Z'} />
            {previous && (
              <path fill="none" stroke="#969fac" strokeDasharray="6 5" strokeWidth="2" d={path('prev')} />
            )}
            <path fill="none" stroke="#ed540b" strokeWidth="3" d={path('value')} />
          </>
        ) : null}
        {data.map((o, i) => (
          <g key={o.label}>
            {!hour && (
              <>
                <rect
                  x={x(i) - step * 0.4}
                  y={y(o.prev)}
                  width={step * 0.36}
                  height={204 - y(o.prev)}
                  rx="3"
                  fill="var(--plot-previous, #dee2e9)"
                />
                <rect
                  x={x(i)}
                  y={y(o.value)}
                  width={step * 0.36}
                  height={204 - y(o.value)}
                  rx="3"
                  fill={i === focus ? 'var(--plot-highlight, #ba3900)' : '#ff7939'}
                />
              </>
            )}
            {hour && i === focus && <circle cx={x(i)} cy={y(o.value)} r="5" fill="#ed540b" />}
            {i % Math.ceil(data.length / 7) === 0 && (
              <text x={x(i)} y="228" textAnchor="middle">
                {fmt(o.label)}
              </text>
            )}
            <rect
              x={x(i) - step / 2}
              width={step}
              height="236"
              fill="transparent"
              className="chart-hit"
              role="button"
              aria-label={o.label + ' · ' + rub(o.value)}
              tabIndex={0}
              onMouseEnter={() => set(i)}
              onFocus={() => set(i)}
              onBlur={() => set(-1)}
              {...drill(hour ? 'hour' : 'day', 'Заказы · ' + fmt(o.label), o.label)}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
function Ranking({
  data,
  title,
  kind,
  rub,
  label,
}: {
  data: Row[];
  title: string;
  kind: string;
  rub?: Rub;
  label: Context['label'];
}) {
  const max = data.reduce((v, x) => Math.max(v, x.value), 1);
  return (
    <Panel title={title}>
      <div className="ranking">
        {data.length ? (
          data.map((d, i) => (
            <button key={i} {...drill(kind, label(d.label), d.productId || d.label)}>
              <span>{label(d.label) || 'Без названия'}</span>
              <b>{rub ? rub(d.value) : d.value} ↗</b>
              <progress max={max} value={d.value} />
            </button>
          ))
        ) : (
          <Empty title="Нет данных">Измените период или точку</Empty>
        )}
      </div>
    </Panel>
  );
}
function Ring({ report: r, label }: { report: Report; label: Context['label'] }) {
  let running = 0;
  const paths = r.byFulfillment.map((d, i) => {
    const start = running;
    running += (100 * d.value) / Math.max(1, r.summary.orders);
    return (
      <circle
        key={i}
        cx="60"
        cy="60"
        r="48"
        stroke={['#f35c11', '#745ac9', '#159678'][i % 3]}
        fill="none"
        strokeWidth="15"
        pathLength="100"
        strokeDasharray={running - start + ' ' + (100 - (running - start))}
        strokeDashoffset={-start}
        transform="rotate(-90 60 60)"
        role="button"
        className="chart-hit"
        aria-label={label(d.label)}
        tabIndex={0}
        {...drill('fulfillment', label(d.label), d.label)}
      />
    );
  });
  return (
    <Panel title="Способ получения">
      <div className="ring">
        <svg viewBox="0 0 120 120">
          {paths}
          <text x="60" y="66" textAnchor="middle">
            {r.summary.orders || 0}
          </text>
        </svg>
        <div>
          {r.byFulfillment.map((d, i) => (
            <button key={i} {...drill('fulfillment', label(d.label), d.label)}>
              {label(d.label)}{' '}
              <b>
                {d.value} · {Math.round((100 * d.value) / r.summary.orders)} % ↗
              </b>
            </button>
          ))}
        </div>
      </div>
    </Panel>
  );
}
export function Reports(c: View & { report: Report }) {
  const { user, report: r, rub, label } = c;
  const [tab, set] = useControl<number>('tab', 0),
    [compare, toggle] = useControl<boolean>('compare', true);
  const sections: [string, Row[], boolean, string][] = [
    ['По точкам', r.byBranch, true, 'branch'],
    ['Блюда', r.products, true, 'product'],
    ['Получение', r.byFulfillment, false, 'fulfillment'],
    ['Оплата', r.byPayment, false, 'method'],
    ['Статусы', r.byStatus, false, 'status'],
    ['По часам', r.byHour, false, 'hour'],
    ['Бренды', r.byBrand, true, 'brand'],
  ];
  return (
    <>
      <Header user={user} title="Аналитика">
        {c.previous && (
          <button className="btn" aria-pressed={compare} onClick={() => toggle(!compare)}>
            {compare ? 'Скрыть сравнение' : 'Сравнить'}
          </button>
        )}
        <Action action="export">
          <Download size={17} /> Экспорт CSV
        </Action>
      </Header>
      <Range {...c} />
      <div className="tabs-lite">
        {['Продажи', ...sections.map((s) => s[0])].map((s, i) => (
          <button key={s} onClick={() => set(i)} aria-pressed={i === tab}>
            {s}
          </button>
        ))}
      </div>
      <Stats s={r.summary} rub={rub} previous={compare ? c.previous : undefined} />
      {tab === 0 && (
        <div className="chart-grid-lite">
          <Panel title="Сумма по дням">
            <Trend r={r} rub={rub} hour={false} previous={compare ? c.previous : undefined} />
          </Panel>
          <Ring report={r} label={label} />
        </div>
      )}
      {sections.map(
        ([title, data, money, kind], i) =>
          (i === tab - 1 || (!tab && !i)) && (
            <Ranking key={kind} {...{ title, data, kind, label }} rub={money ? rub : undefined} />
          )
      )}
      <p className="report-note">
        {r.coverage}. Сумма до вычета отмен и возвратов. Время московское.{' '}
        {compare && c.previous && 'Сравнение с периодом ' + c.previous.from + ' — ' + c.previous.to}
      </p>
      {!!r.unavailable.length && (
        <details>
          <summary>Ограничения отчёта</summary>
          {r.unavailable.join('. ')}
        </details>
      )}
    </>
  );
}
export function Dashboard(
  c: View & {
    report: Report | null;
    orders: Order[];
    counts?: { active: number; byStatus: Record<string, number> };
  }
) {
  const { user, report: r, orders, rub, label, overview } = c;
  return (
    <>
      <Header user={user} title="Обзор">
        <Action action="orders-view" data-view="preorders">
          Предзаказы
        </Action>
        <Action action="refresh">
          <RefreshCw size={17} /> Обновить
        </Action>
      </Header>
      <Range {...c} />
      {overview.capabilities.orders !== 'live' && (
        <Notice title="Приём заказов отключён" warn>
          Проверьте настройки бизнеса и точки.
        </Notice>
      )}
      {r && (
        <div className="stats dash-main">
          {(
            [
              [
                'Сумма заказов',
                rub(r.summary.orderValue),
                'all',
                r.summary.orderValue,
                c.previous?.summary.orderValue,
              ],
              ['Заказы', r.summary.orders || 0, 'all', r.summary.orders, c.previous?.summary.orders],
              ['В работе', c.counts?.active ?? '—', 'active', 0, 0],
            ] as const
          ).map(([name, value, kind, now, before]) => (
            <article key={name} className="stat">
              <button className="stat-drill" {...drill(kind, name)}>
                <span className="stat-label">
                  {name}
                  <span>↗</span>
                </span>
                <div className="stat-value">{value}</div>
                <span className="stat-foot">
                  {kind === 'active'
                    ? 'Готовятся · ' + (c.counts?.byStatus.preparing || 0)
                    : before
                      ? ((now - before) / before).toLocaleString('ru', {
                          style: 'percent',
                          maximumFractionDigits: 1,
                          signDisplay: 'exceptZero',
                        }) + ' к прошлому периоду'
                      : 'За выбранный период'}
                </span>
              </button>
            </article>
          ))}
          {user.role !== 'analyst' && (
            <article className="stat">
              <button
                className="stat-drill"
                onClick={() => document.getElementById('order-alerts')?.scrollIntoView({ block: 'center' })}
              >
                <span className="stat-label">Требуют внимания</span>
                <div className="stat-value" id="attention-count">
                  —
                </div>
                <span className="stat-foot">Все точки · сейчас</span>
              </button>
            </article>
          )}
        </div>
      )}
      <div id="order-alerts" role="region" aria-label="Заказы, требующие внимания" />
      {r && (
        <div className="chart-grid-lite">
          <Panel title="Сумма по часам · МСК" action={<span id="order-sync" />}>
            <Trend hour r={r} previous={c.previous} rub={rub} />
          </Panel>
          <Ranking title="Точки" data={r.byBranch} kind="branch" rub={rub} label={label} />
        </div>
      )}
      <Panel
        title="Последние заказы"
        action={
          <Action action="orders-view" data-view="all">
            Все заказы →
          </Action>
        }
      >
        {orders.length ? (
          <div id="recent-orders">
            <List {...c} orders={orders.slice(0, 5)} />
          </div>
        ) : (
          <Empty title="Заказов нет">Выберите другой период</Empty>
        )}
      </Panel>
    </>
  );
}
