import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { type API, type Context, Panel, Table, Empty, failureText } from '../ui';

type Metrics = {
  created: number;
  buyers: number;
  completed: number;
  cancelled: number;
  average: number;
  revenue: number;
};
export type Sales = { purchases?: Metrics; indirect?: Metrics };
type Campaign = Sales & {
  audience: string;
  id: string;
  title: string;
  segment?: string;
  due: string;
  clicked: number;
};
type Via = 'tap' | 'receipt';
type Result = Metrics & {
  orders: {
    id: string;
    number?: string | number;
    name: string;
    phone: string;
    branch: string;
    status: string;
    at: string;
    created: string;
    total: number | null;
    net: number;
    items: { name: string; quantity: number }[];
  }[];
};
type Props = Pick<Context, 'label' | 'orderDate' | 'rub'> & {
  api: API;
  path: string;
  hours: number;
  jobs: Campaign[];
  summary: Sales;
  audience: (j: Campaign) => string;
};
const empty: Metrics = { created: 0, buyers: 0, completed: 0, cancelled: 0, average: 0, revenue: 0 };
const ways = { tap: 'После нажатия', receipt: 'Без нажатия' };
function conversion(j: Campaign) {
  return j.clicked
    ? new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1 }).format(
        (j.purchases?.buyers || 0) / j.clicked
      )
    : '—';
}
function delay(from: string, to: string) {
  const min = Math.floor((Date.parse(to) - Date.parse(from)) / 60000);
  if (min < 1) return 'меньше минуты';
  return [min >= 60 ? Math.floor(min / 60) + ' ч' : '', min % 60 ? (min % 60) + ' мин' : '']
    .filter(Boolean)
    .join(' ');
}

export function PushOrders(props: Props) {
  const { jobs, summary, hours, orderDate, rub, audience } = props;
  const [detail, select] = useState<{ job: Campaign; via: Via }>();
  if (detail) return <Purchases {...props} {...detail} close={() => select(undefined)} />;
  const m = summary.purchases || empty;
  return (
    <Panel title="Заказы после рассылок">
      <div className="sales-strip">
        {(
          [
            ['Создано', m.created],
            ['Завершено', m.completed],
            ['Отменено', m.cancelled],
            ['Средний чек', m.completed ? rub(m.average) : '—'],
            ['Выручка', rub(m.revenue)],
            ['Без нажатия', summary.indirect?.created || 0],
          ] as const
        ).map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p className="push-help">
        Сводка по всем рассылкам за срок хранения. Заказ относится к последнему нажатию за {hours} ч до
        оформления. Без нажатия учитываем отдельно последнее получение. В выручке и среднем чеке только
        закрытые и выполненные заказы после нажатия, за вычетом возвратов.
      </p>
      <Table
        headers={[
          'Рассылка',
          'Заказы',
          'Конверсия',
          'Завершено',
          'Отменено',
          'Средний чек',
          'Выручка',
          'Без нажатия',
        ]}
        rows={jobs.map((j) => {
          const a = j.purchases || empty;
          const link = (via: Via, n: number) =>
            n ? (
              <button
                type="button"
                className="sales-link"
                aria-label={ways[via] + ' · ' + j.title + ' · ' + n}
                onClick={() => select({ job: j, via })}
              >
                {n}
                <ArrowUpRight size={16} />
              </button>
            ) : (
              0
            );
          return [
            <>
              <b>{j.title}</b>
              <small>
                {audience(j)} · {orderDate(j.due)} МСК
              </small>
            </>,
            link('tap', a.created),
            <>
              {conversion(j)}
              <small>
                {a.buyers} из {j.clicked} гостей
              </small>
            </>,
            a.completed,
            a.cancelled,
            a.completed ? rub(a.average) : '—',
            <b>{rub(a.revenue)}</b>,
            link('receipt', j.indirect?.created || 0),
          ];
        })}
      >
        <Empty title="На этой странице нет рассылок">
          Выберите вкладку «Рассылки» или другую страницу истории.
        </Empty>
      </Table>
      <p className="push-help">
        Нажмите на число заказов, чтобы увидеть гостей и состав. Конверсия показывает, какая доля нажавших
        гостей оформила хотя бы один заказ. Связь по времени не доказывает влияние рассылки.
      </p>
    </Panel>
  );
}

function Purchases({
  job,
  via,
  hours,
  api,
  path,
  rub,
  orderDate,
  label,
  close,
}: Props & { job: Campaign; via: Via; close: () => void }) {
  const [page, setPage] = useState(1),
    [result, setResult] = useState<Result>(),
    [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setResult(undefined);
    api<Result>(
      path + '/' + encodeURIComponent(job.id) + '/orders?hours=' + hours + '&via=' + via + '&page=' + page
    )
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((e) => {
        if (active) setError(failureText(e));
      });
    return () => {
      active = false;
    };
  }, [page, job.id, hours, via, attempt]);
  return (
    <Panel
      title={job.title + ' · ' + ways[via]}
      action={
        <button className="btn" type="button" onClick={close}>
          <ArrowLeft size={16} />К рассылкам
        </button>
      }
    >
      <p className="push-help">
        {via === 'tap' ? 'От нажатия до заказа' : 'От получения до заказа без нажатия'} · до {hours} ч · Время
        московское.{' '}
        {via === 'receipt' ? 'Возможное влияние. Эти суммы не включены в выручку после нажатия.' : ''}
      </p>
      {error ? (
        <div className="push-help">
          {error}{' '}
          <button type="button" className="btn" onClick={() => retry(attempt + 1)}>
            Повторить
          </button>
        </div>
      ) : !result ? (
        <div className="push-help">Загружаем заказы…</div>
      ) : (
        <>
          <Table
            headers={[
              'Заказ / точка',
              'Гость',
              'Состав',
              via === 'tap' ? 'Нажатие' : 'Получение',
              'Оформление',
              'Статус',
              'Сумма',
            ]}
            rows={result.orders.map((o) => [
              <>
                <button type="button" className="sales-link" data-action="order" data-id={o.id}>
                  {o.number != null ? '№ ' + o.number : 'Открыть'}
                  <ArrowUpRight size={15} />
                </button>
                <small>{o.branch}</small>
              </>,
              <>
                {o.name || 'Имя не указано'}
                <small>{o.phone}</small>
              </>,
              o.items.length
                ? o.items.map((l, i) => (
                    <div key={i}>
                      {l.name} × {l.quantity}
                    </div>
                  ))
                : 'Нет данных',
              orderDate(o.at),
              <>
                {orderDate(o.created)}
                <small>Через {delay(o.at, o.created)}</small>
              </>,
              label(o.status),
              <>
                {o.total == null ? 'Нет данных' : rub(o.total)}
                {o.net !== o.total && o.total != null && ['closed', 'completed'].includes(o.status) && (
                  <small>После возвратов {rub(o.net)}</small>
                )}
              </>,
            ])}
          >
            <Empty title="Заказов нет">Данные могли измениться. Обновите статистику.</Empty>
          </Table>
          {(page > 1 || result.created > 20) && (
            <div className="pager-lite">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Назад
              </button>
              {page} / {Math.max(page, Math.ceil(result.created / 20))}
              <button disabled={page * 20 >= result.created} onClick={() => setPage(page + 1)}>
                Далее
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
