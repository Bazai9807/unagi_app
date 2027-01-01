import { type Context, Header, Panel, Empty, Action, Notice, Pill } from '../ui';
import { List, type Order } from './orders';
type Row = { value: number; label: string; productId?: string };
type Report = {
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

function Stats({ s, rub }: { s: Report['summary']; rub: Rub }) {
  const entries: [string, string | number, string, string][] = [
    ['Сумма заказов', rub(s.orderValue), 'До вычета отмен и возвратов', 'all'],
    ['Заказы', s.orders, 'В выбранном периоде', 'all'],
    ['Средний выполненный заказ', rub(s.average), 'Только выполненные заказы', 'completed'],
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
            <div className="stat-foot">{foot}</div>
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

function Chart({ data, rub }: { data: Row[]; rub: Rub }) {
  if (!data.length)
    return (
      <div className="chart-empty">
        <div>
          <strong>Здесь появится динамика заказов</strong>
          <span className="sub">График строится по сохранённым данным</span>
        </div>
      </div>
    );
  const max = Math.max(...data.map((d) => d.value), 1),
    step = 645 / Math.max(data.length - 1, 1);
  const points = data.map((d, i) => [18 + i * step, 145 - (d.value / max) * 125]);
  const path = points.map((p) => p.join(' ')).join('L');
  return (
    <svg className="chart" viewBox="0 0 700 190" role="group" aria-label="Динамика суммы заказов по дням">
      <path className="chart-grid" d="M15 25H680M15 70H680M15 115H680M15 160H680" />
      <path className="chart-fill" d={'M18 160L' + path + 'L' + points.at(-1)![0] + ' 160Z'} />
      <path className="chart-line" d={'M' + path} />
      {points.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill="#54836b">
          <title>
            {data[i].label}: {rub(data[i].value)}
          </title>
        </circle>
      ))}
      {points.map(([x], i) => {
        const left = i ? x - step / 2 : 0,
          right = i === points.length - 1 ? 700 : x + step / 2;
        const title = 'Заказы за ' + data[i].label;
        return (
          <rect
            key={i}
            className="chart-hit"
            x={left}
            y="0"
            width={right - left}
            height="170"
            fill="transparent"
            tabIndex={0}
            role="button"
            aria-label={title + ': ' + rub(data[i].value)}
            {...drill('day', title, data[i].label)}
          >
            <title>
              {data[i].label}: {rub(data[i].value)} — открыть заказы
            </title>
          </rect>
        );
      })}
      <text className="chart-label" x="15" y="184">
        {data[0].label}
      </text>
      <text className="chart-label" x="610" y="184">
        {data.at(-1)!.label}
      </text>
    </svg>
  );
}

export function Reports({
  user,
  rub,
  label,
  report: r,
  filters,
}: Context & { report: Report; filters: { from: string; to: string } }) {
  const sections: [string, Row[], boolean, string][] = [
    ['По брендам', r.byBrand, true, 'brand'],
    ['По точкам', r.byBranch, true, 'branch'],
    ['Статусы заказов', r.byStatus, false, 'status'],
    ['Способы оплаты', r.byPayment, false, 'method'],
    ['Способы получения', r.byFulfillment, false, 'fulfillment'],
    ['Заказы по часам', r.byHour, false, 'hour'],
    ['Популярные блюда · выполненные', r.products, true, 'product'],
  ];
  return (
    <>
      <Header user={user} title="Аналитика" description="Показатели заказов приложения. Время — Москва.">
        <Action action="export" primary>
          ↓ Экспорт CSV
        </Action>
      </Header>
      <form id="filters" className="filter-row">
        <label>
          С<input type="date" name="from" defaultValue={filters.from} required />
        </label>
        <label>
          По
          <input type="date" name="to" defaultValue={filters.to} required />
        </label>
        <label>
          Данные
          <select name="mode">
            <option value="live">Реальные</option>
          </select>
        </label>
        <button className="btn primary" type="submit">
          Применить
        </button>
      </form>
      <Stats s={r.summary} rub={rub} />
      <Panel title="Динамика суммы заказов">
        <div className="panel-body">
          <Chart data={r.byDay} rub={rub} />
        </div>
      </Panel>
      <div className="equal-columns">
        {sections.map(([title, data, money, kind]) => {
          const max = data.reduce((v, row) => Math.max(v, row.value), 1);
          return (
            <Panel key={kind} title={title}>
              {data.length ? (
                <div className="panel-body metrics-list">
                  {data.map((d, i) => (
                    <button
                      key={i}
                      className="metric-row metric-drill"
                      {...drill(kind, label(d.label), kind === 'product' ? d.productId : d.label)}
                    >
                      <span>{label(d.label)}</span>
                      <progress max={max} value={d.value} />
                      <strong>{money ? rub(d.value) : d.value} ↗</strong>
                    </button>
                  ))}
                </div>
              ) : (
                <Empty title="Пока нет данных">Отчёт заполнится после заказов</Empty>
              )}
            </Panel>
          );
        })}
      </div>
      <p className="report-note">
        {r.coverage}. «Сумма заказов» включает отменённые. Оплаченная сумма и возвраты считаются отдельно.
      </p>
      <Notice title="Дополнительные отчёты требуют данных">{r.unavailable.join('. ')}</Notice>
    </>
  );
}

export function Dashboard(c: Context & { report: Report | null; orders: Order[] }) {
  const { user, report, orders, rub, overview: o } = c,
    platform = user.role === 'platform';
  const connections = [
    [
      'iiko',
      'Меню и заказы',
      o.integrations.some((i) => i.provider === 'iiko') ? 'Ключ сохранён' : 'Не настроено',
    ],
    [
      '₽',
      'Т-Банк',
      o.integrations.some((i) => i.provider === 'tbank')
        ? 'Данные сохранены, требуется проверка'
        : 'Нет данных о подключении',
    ],
    ['🎁', 'iikoCard', 'Готовность бонусов требует проверки'],
    [
      '↗',
      'Вход по звонку',
      o.capabilities.call === 'not_configured' ? 'Не настроен' : 'Настроен, не проверен',
    ],
  ];
  return (
    <>
      <Header
        user={user}
        title={platform ? 'Платформа и клиенты' : 'Мой бизнес'}
        description={
          platform
            ? 'Управление подключениями и обслуживание выбранного клиента.'
            : 'Заказы, продажи и работа ваших заведений.'
        }
      >
        <Action action="orders-view" data-view="preorders">
          Предзаказы
        </Action>
        <Action action="refresh">↻ Обновить</Action>
      </Header>
      <Notice title="Приём заказов">
        {o.capabilities.orders === 'live'
          ? 'Реальные заказы первой точки. Способы оплаты зависят от настроек точки.'
          : 'Приём реальных заказов отключён.'}
      </Notice>
      {report && <Stats s={report.summary} rub={rub} />}
      <div className="columns">
        <Panel title="Заказы по дням" action={<Pill>Реальные заказы</Pill>}>
          <div className="panel-body">
            {report ? (
              <Chart data={report.byDay} rub={rub} />
            ) : (
              <Empty title="Отчёт недоступен">Для вашей роли открыт только список заказов</Empty>
            )}
          </div>
        </Panel>
        <Panel title="Подключения">
          <div className="panel-body">
            {connections.map(([logo, title, status]) => (
              <div key={title} className="integration">
                <div className="integration-logo">{logo}</div>
                <div className="integration-text">
                  <h3>{title}</h3>
                  <p>{status}</p>
                </div>
                <Pill kind="warn">○</Pill>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <Panel
        title="Последние заказы"
        action={
          <Action action="nav" data-page="orders">
            Все заказы →
          </Action>
        }
      >
        {orders.length ? (
          <div id="recent-orders">
            <List {...c} orders={orders.slice(0, 5)} />
          </div>
        ) : (
          <Empty title="Первый заказ впереди">Здесь появятся заказы покупателей</Empty>
        )}
      </Panel>
    </>
  );
}
