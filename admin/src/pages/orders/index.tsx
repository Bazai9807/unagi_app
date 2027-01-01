import {
  ArrowDownUp,
  ArrowUp,
  ArrowRight,
  Bike,
  CalendarDays,
  ChevronDown,
  Clock3,
  RotateCcw,
  Search as SearchIcon,
  SlidersHorizontal,
  Store,
  Utensils,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { render } from '../../ui';

export interface Order {
  id: string;
  status: string;
  payment_status: string;
  total: number;
  created_at: string;
  customer?: { name?: string; phone?: string; address?: string };
  data: {
    number?: number | string;
    brandName?: string;
    branchName?: string;
    fulfillment?: string;
    promisedAt?: number;
    source?: string;
    originalTotalMinor?: number;
    originalTotalSource?: string;
    methodName?: string;
    cancellationReason?: string;
    lines: { name: string; quantity: number; sum: number }[];
  };
}
interface OrderPage {
  orders: Order[];
  page: number;
  pages: number;
  total: number;
  totalMinor: number;
  averageMinor: number;
  refundMinor: number;
  productTotalMinor: number;
}
interface Format {
  rub: (amount: number) => string;
  label: (key: string) => string;
  orderDate: (at: number | string) => string;
}
interface Filters {
  values: Record<string, string>;
  branches: { id: string; data: { name: string } }[];
  drill: { title: string; kind: string } | null;
  from: string;
  to: string;
}

type Counts = { all: number; active: number; preorders: number; byStatus: Record<string, number> };
export function orderTabs(target: Element, planned: boolean, drill: boolean, counts?: Counts) {
  render(
    target,
    <div className="view-tabs">
      <button data-action="orders-view" data-view="all" aria-pressed={!planned}>
        Заказы <span>{counts?.all}</span>
      </button>
      {!drill && (
        <button data-action="orders-view" data-view="preorders" aria-pressed={planned}>
          Предзаказы <span>{counts?.preorders}</span>
        </button>
      )}
    </div>
  );
}

function Search({ values: v, branches, drill, from, to }: Filters) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Moscow',
  });
  const [show, setShow] = useState(!!(v.number && v.phone));
  const [range, setRange] = useState([v.from || '', v.to || '']);
  const [kind, setKind] = useState(v.number && v.phone ? 'split' : 'combined');

  const [quick, setQuick] = useState(
    !v.from && !v.to ? 'all' : v.from === v.to && [today, yesterday].includes(v.from) ? v.from : 'custom'
  );
  const custom = quick === 'custom';

  const apply = (form: HTMLFormElement | null) => {
    if (form?.isConnected) form.requestSubmit();
  };
  function select(name: string, title: string, options: string[][]) {
    return (
      <label className="field">
        <span>{title}</span>
        <select name={name} defaultValue={v[name] || options[0][0]}>
          {options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const [term, setTerm] = useState(v.search || v.phone || v.number || '');
  const [typed, setTyped] = useState(v.phone ? 'phone' : v.number ? 'number' : 'search');
  const [advanced, setAdvanced] = useState(
    !!(
      v.fulfillment ||
      v.payment ||
      (v.dateBy === 'delivery' && !v.preorders) ||
      (v.preorders && v.dateBy === 'created')
    )
  );
  const active = advanced || custom || kind === 'split' || typed !== 'search';
  return (
    <>
      {drill && (
        <div className="report-drill-head">
          <button className="btn" data-action="report-back">
            ← К аналитике
          </button>
          <strong>{drill.title}</strong>
          <span className="dim">
            {from} — {to} · Москва
          </span>
        </div>
      )}
      <form id="order-filters" autoComplete="off">
        <div className="order-tools">
          <div className="order-query">
            <button type="submit" title="Найти" aria-label="Найти">
              <SearchIcon />
            </button>
            {kind === 'split' ? (
              <span>Поиск по двум полям</span>
            ) : (
              <input
                name={typed}
                type="search"
                aria-label="Номер заказа или телефон"
                maxLength={typed === 'number' ? 30 : 40}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder={
                  typed === 'phone'
                    ? 'Телефон или часть номера'
                    : typed === 'number'
                      ? 'Номер iiko'
                      : 'Номер заказа или телефон'
                }
              />
            )}
          </div>
          <label className="order-select">
            <Store />
            <select
              name="branch"
              aria-label="Точка"
              defaultValue={v.branch || ''}
              onChange={(e) => apply(e.currentTarget.form)}
            >
              <option value="">Все точки</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.data.name}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <label className="order-select">
            <CalendarDays />
            <select
              aria-label="Период"
              value={quick}
              onChange={(e) => {
                const val = e.target.value,
                  form = e.currentTarget.form;
                setQuick(val);
                if (val === 'custom') {
                  setShow(true);
                  return;
                }
                setRange(val === 'all' ? ['', ''] : [val, val]);
                queueMicrotask(() => apply(form));
              }}
            >
              <option value="all">Все даты</option>
              <option value={today}>Сегодня</option>
              <option value={yesterday}>Вчера</option>
              <option value="custom">Период</option>
            </select>
            <ChevronDown />
          </label>
          <button
            type="button"
            className="filter-toggle"
            aria-expanded={show}
            aria-controls="order-advanced"
            onClick={() => setShow(!show)}
          >
            <SlidersHorizontal />
            Фильтры{active && <i />}
          </button>
        </div>
        <div
          id="order-advanced"
          hidden={!show}
          onChange={(e) => {
            const values = new FormData(e.currentTarget.closest('form')!);
            setAdvanced(
              !!(
                values.get('fulfillment') ||
                values.get('payment') ||
                values.get('dateBy') === (v.preorders ? 'created' : 'delivery')
              )
            );
          }}
        >
          <label className="field">
            <span>Искать по</span>
            <select
              aria-label="Искать по"
              value={kind === 'split' ? 'split' : typed}
              onChange={(e) => {
                const val = e.target.value;
                setKind(val === 'split' ? 'split' : 'combined');
                setTyped(val === 'split' ? 'search' : val);
              }}
            >
              <option value="search">Заказ или телефон</option>
              <option value="number">Номер заказа</option>
              <option value="phone">Телефон</option>
              <option value="split">Оба поля</option>
            </select>
          </label>
          {kind === 'split' && (
            <>
              <label className="field">
                <span>Заказ</span>
                <input name="number" defaultValue={v.number} maxLength={30} />
              </label>
              <label className="field">
                <span>Телефон</span>
                <input type="tel" name="phone" defaultValue={v.phone} maxLength={40} />
              </label>
            </>
          )}
          {!drill &&
            select('dateBy', 'Дата по МСК', [
              ['created', 'Создания'],
              ['delivery', 'Получения'],
            ])}
          {['from', 'to'].map((name, i) => (
            <label className="field" key={name}>
              <span>{i ? 'По дату' : 'С даты'}</span>
              <input
                type="date"
                name={name}
                value={range[i]}
                onChange={(e) => {
                  const pair = [...range];
                  pair[i] = e.target.value;
                  setRange(pair);
                  setQuick('custom');
                }}
              />
            </label>
          ))}
          {select('fulfillment', 'Получение', [
            ['', 'Все'],
            ['delivery', 'Доставка'],
            ['pickup', 'Самовывоз'],
          ])}
          {select('payment', 'Оплата', [
            ['', 'Все'],
            ['paid', 'Оплачен'],
            ['unpaid', 'Не оплачен'],
            ['refunded', 'Возвращён'],
          ])}
          <button type="submit" className="btn primary">
            Применить
          </button>
          <button type="button" className="btn" data-action="orders-reset">
            Сбросить
          </button>
        </div>
      </form>
    </>
  );
}

function Amount({ order: o, rub }: { order: Order; rub: Format['rub'] }) {
  if (o.status !== 'cancelled' || o.total !== 0 || o.data.source !== 'iiko-import') return rub(o.total);
  const { originalTotalMinor: amount, originalTotalSource: source } = o.data;
  if (!amount)
    return (
      <span className="dim" title="iiko не передала исходную сумму">
        Нет данных
      </span>
    );
  const note = source === 'gross' ? 'До скидок' : source === 'items' ? 'По позициям' : '';
  return (
    <>
      {rub(amount)}
      {note && <div className="dim">{note}</div>}
    </>
  );
}

const msk = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  timeZone: 'Europe/Moscow',
});
const stateName = (s: string, label: Format['label']) => (s === 'delivering' ? 'У курьера' : label(s));

function Register({
  orders,
  label,
  orderDate,
  rub,
  sortByDue,
}: Format & { orders: Order[]; sortByDue: boolean }) {
  return (
    <table className="orders-table register">
      <thead>
        <tr>
          <th>Заказ</th>
          <th>Клиент</th>
          <th>Получение</th>
          <th aria-sort={sortByDue ? 'ascending' : 'none'}>
            <button
              data-action="orders-sort"
              title={sortByDue ? 'Сначала новые заказы' : 'Сначала ближайший срок получения'}
            >
              К сроку {sortByDue ? <ArrowUp /> : <ArrowDownUp />}
            </button>
          </th>
          <th>Сумма</th>
          <th>Статус</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const pickup = o.data.fulfillment === 'pickup',
            due = o.data.promisedAt;
          const address = pickup
            ? 'Самовывоз'
            : o.data.fulfillment === 'dinein'
              ? 'В зале'
              : o.customer?.address || 'Адрес не указан';
          const phone = o.customer?.phone || '';
          const formatted = phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 $1 $2-$3-$4');
          return (
            <tr
              key={o.id}
              tabIndex={0}
              data-action="order"
              data-id={o.id}
              aria-label={'Открыть заказ ' + (o.data.number ?? 'без номера')}
            >
              <td
                title={[o.data.brandName, o.data.branchName, 'Создан ' + orderDate(o.created_at) + ' МСК']
                  .filter(Boolean)
                  .join(' · ')}
              >
                <strong>{o.data.number != null ? '№ ' + o.data.number : 'Без номера'}</strong>
                <small>{o.data.branchName || o.data.brandName}</small>
              </td>
              <td title={o.customer?.name}>
                <strong>{o.customer?.name || 'Не указано'}</strong>
                <small className="order-phone">{formatted || 'Не указан'}</small>
              </td>
              <td title={address}>
                <div className="receipt-address">
                  {pickup ? <Store /> : o.data.fulfillment === 'dinein' ? <Utensils /> : <Bike />}
                  <span>{address}</span>
                </div>
              </td>
              <td title={'Создан ' + orderDate(o.created_at) + ' МСК'}>
                <strong>{due ? msk.format(due) : '—'}</strong>
                <small>{due ? shortDate.format(due) : 'Без срока'}</small>
                <small className="late-minutes" hidden />
              </td>
              <td title={o.data.methodName}>
                <strong>
                  <Amount order={o} rub={rub} />
                </strong>
                <small className={'pay-' + o.payment_status}>{label(o.payment_status)}</small>
              </td>
              <td>
                <span className={'order-state state-' + o.status}>{stateName(o.status, label)}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type Delay = {
  id: string;
  number: string;
  attention?: string;
  branch: string;
  due: number;
  customer?: { name: string; phone: string; address: string };
};
function Alerts({ list }: { list: Delay[] }) {
  const [all, toggle] = useState(false);
  return (
    <>
      {(all ? list : list.slice(0, 1)).map((o) => (
        <button
          className="order-alert"
          key={o.id}
          data-action="order"
          data-id={o.id}
          title={[o.branch, o.customer?.name, o.customer?.phone, o.customer?.address]
            .filter(Boolean)
            .join(' · ')}
        >
          <Clock3 />
          <span>
            Заказ № {o.number}{' '}
            {o.attention
              ? '· ' + o.attention
              : 'задерживается на ' + Math.max(1, Math.floor((Date.now() - o.due) / 60000)) + ' мин'}
          </span>
          <b>
            Открыть <ArrowRight />
          </b>
        </button>
      ))}
      {list.length > 1 && (
        <button className="more-delays" onClick={() => toggle(!all)}>
          {all ? 'Свернуть' : 'Ещё ' + (list.length - 1)} <ChevronDown />
        </button>
      )}
    </>
  );
}
export function orderAlerts(target: Element, list: Delay[]) {
  render(target, <Alerts list={list} />);
  const late = new Map(
    list.filter((o) => !o.attention).map((o) => [o.id, Math.max(1, Math.floor((Date.now() - o.due) / 60000))])
  );
  document.querySelectorAll<HTMLElement>('.register tr[data-id]').forEach((row) => {
    const minutes = late.get(row.dataset.id!);
    const el = row.querySelector<HTMLElement>('.late-minutes')!;
    el.hidden = !minutes;
    el.textContent = minutes ? '+' + minutes + ' мин' : '';
  });
}

export function List({ orders, label, orderDate, rub }: Format & { orders: Order[] }) {
  const headers = ['Заказ', 'Бренд / точка', 'Создан', 'Сумма', 'Статус', 'Оплата'];
  return (
    <div className="table-wrap">
      <table className="orders-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr
              key={o.id}
              tabIndex={0}
              data-action="order"
              data-id={o.id}
              aria-label={'Открыть заказ ' + (o.data.number ?? 'без номера')}
            >
              <td>
                <strong>{o.data.number != null ? '№ ' + o.data.number : 'Ожидает номера'}</strong>
              </td>
              <td>
                {o.data.brandName}
                <br />
                <span className="dim">{o.data.branchName}</span>
              </td>

              <td>{orderDate(o.created_at)}</td>
              <td>
                <Amount order={o} rub={rub} />
              </td>
              <td>
                <span className={o.status === 'cancelled' ? 'pill bad' : 'pill'}>{label(o.status)}</span>
              </td>
              <td>
                <span className={o.payment_status === 'unpaid' ? 'pill warn' : 'pill'}>
                  {label(o.payment_status)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pages({ page, pages, total }: OrderPage) {
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const numbers = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  if (!numbers.includes(pages)) numbers.push(pages);
  return (
    <nav className="orders-pagination" aria-label="Страницы заказов">
      <button
        className="btn"
        data-action="orders-page"
        data-page={page - 1}
        aria-label="Предыдущая страница"
        disabled={page === 1}
      >
        ←
      </button>
      {numbers.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && n > numbers[i - 1] + 1 && <span className="dim">…</span>}
          <button
            className="btn"
            data-action="orders-page"
            data-page={n}
            aria-current={page === n ? 'page' : undefined}
          >
            {n}
          </button>
        </Fragment>
      ))}
      <button
        className="btn"
        data-action="orders-page"
        data-page={page + 1}
        aria-label="Следующая страница"
        disabled={page === pages}
      >
        →
      </button>
      <span className="dim">
        {total ? (page - 1) * 20 + 1 : 0}–{Math.min(page * 20, total)} из {total}
      </span>
    </nav>
  );
}

export function filters(target: Element, props: Filters) {
  render(target, <Search {...props} />);
}
function Chips({
  all,
  selected,
  planned,
  label,
  counts,
}: {
  all: string[];
  selected: string[];
  planned: boolean;
  label: Format['label'];
  counts?: Counts;
}) {
  const [more, setMore] = useState(false);
  const main = ['new', 'preparing', 'ready', 'delivering'];
  const names: Record<string, string> = {
    new: 'Новые',
    preparing: 'Готовятся',
    ready: 'Готовы',
    delivering: 'У курьера',
  };
  const chip = (s: string) => (
    <button
      key={s}
      className="btn"
      data-action="orders-status"
      data-status={s}
      aria-pressed={selected.includes(s)}
    >
      {names[s] || label(s)}
      {counts && <span>{counts.byStatus[s] || 0}</span>}
    </button>
  );
  const extra = all.filter((s) => !main.includes(s) && s !== 'preorders');
  return (
    <>
      <button className="btn" data-action="orders-status" data-status="" aria-pressed={!selected.length}>
        {planned ? 'В работе' : 'Все'} <span>{planned ? counts?.preorders : counts?.all}</span>
      </button>
      {main.map(chip)}
      {extra.filter((s) => selected.includes(s)).map(chip)}
      <button className="btn" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Скрыть' : 'Ещё'}
        <ChevronDown />
      </button>
      {more && extra.filter((s) => !selected.includes(s)).map(chip)}
      <button
        className="reset-link"
        data-action="orders-reset"
        title="Сбросить фильтры"
        aria-label="Сбросить фильтры"
      >
        <RotateCcw />
      </button>
    </>
  );
}
export function statuses(
  target: Element,
  all: string[],
  selected: string[],
  planned: boolean,
  label: Format['label'],
  counts?: Counts
) {
  render(target, <Chips {...{ all, selected, planned, label, counts }} />);
}
export function failure(target: Element, message: string) {
  render(
    target,
    <div className="notice warning">
      <span>ⓘ</span>
      <div>
        <strong>Не удалось загрузить заказы</strong>
        {message}
      </div>
    </div>
  );
}
export function results(
  target: Element,
  result: OrderPage,
  planned: boolean,
  drill: Filters['drill'],
  format: Format,
  sortByDue: boolean
) {
  const { rub } = format;
  render(
    target,
    <>
      {drill && (
        <div className="report-drill-summary">
          <span>
            Заказов <strong>{result.total}</strong>
          </span>
          <span>
            Сумма заказов <strong>{rub(result.totalMinor)}</strong>
          </span>
          {drill.kind === 'completed' && (
            <span>
              Средний заказ <strong>{rub(result.averageMinor)}</strong>
            </span>
          )}
          {drill.kind === 'refunds' && (
            <span>
              Возвраты <strong>{rub(result.refundMinor)}</strong>
            </span>
          )}
          {drill.kind === 'product' && (
            <span>
              Выбранное блюдо <strong>{rub(result.productTotalMinor)}</strong>
            </span>
          )}
        </div>
      )}
      <section className="panel register-panel">
        {result.orders.length ? (
          <Register orders={result.orders} sortByDue={sortByDue} {...format} />
        ) : (
          <div className="empty">
            <div className="empty-icon">◌</div>
            <strong>Заказы не найдены</strong>Измените фильтры
          </div>
        )}
      </section>
      <Pages {...result} />
    </>
  );
}

type ReviewKind = 'manual' | 'transfer' | 'automatic';
interface FullOrder extends Order {
  mode: 'live' | 'sandbox';
  paymentReview?: { kind: ReviewKind; title: string };
  events: { type: string; created_at: string; details?: { reason?: string } }[];
}
const advice: Record<ReviewKind, string> = {
  manual:
    'Сверьте платёж и уже проведённые возвраты в Т-Банке. Если деньги нужно вернуть, оформите возврат вручную в кабинете банка. После подтверждения полного возврата предупреждение исчезнет.',
  transfer:
    'Сверьте платёж с заказом на новой точке. Проверьте, куда зачтена оплата, до оформления возврата.',
  automatic:
    'iiko отклонила создание заказа. Идёт проверка автоматического возврата. Проверьте состояние платежа в банке, чтобы исключить повторный возврат.',
};

function Details({
  order: o,
  format,
  actions,
}: {
  order: FullOrder;
  format: Format & { date: (value: string) => string };
  actions: string[];
}) {
  const { label, date, orderDate, rub } = format;
  const pickup = o.data.fulfillment === 'pickup';
  const review = o.mode === 'live' && o.paymentReview;
  const fields = [
    ['Бренд', o.data.brandName],
    ['Точка', o.data.branchName],
    ['Клиент', o.customer?.name || 'Не указано'],
    ['Телефон', o.customer?.phone || 'Не указан'],
    ['Получение', pickup ? 'Самовывоз' : o.customer?.address || 'Адрес не указан'],
    ['Создан · МСК', orderDate(o.created_at)],
    [pickup ? 'Самовывоз · МСК' : 'Доставка · МСК', o.data.promisedAt ? orderDate(o.data.promisedAt) : '—'],
  ];
  return (
    <>
      <div className="order-summary">
        <span className={'order-state state-' + o.status}>{stateName(o.status, label)}</span>
        <strong>
          Итого <Amount order={o} rub={rub} />
        </strong>
      </div>
      <div className="detail-grid">
        {fields.map(([key, value]) => (
          <div key={key}>
            <span>{key}</span>
            {value}
          </div>
        ))}
        {o.data.cancellationReason && (
          <div>
            <span>Причина отмены</span>
            {o.data.cancellationReason}
          </div>
        )}
        <div>
          <span>Оплата</span>
          {label(o.payment_status)}
        </div>
      </div>
      {review && (
        <div className="notice warning">
          <span>ⓘ</span>
          <div>
            <strong>{review.title}</strong>
            {advice[review.kind]}
          </div>
        </div>
      )}
      <div className="notice">
        <span>ⓘ</span>
        <div>
          <strong>{o.mode === 'live' ? 'Заказ iiko' : 'Тестовый заказ'}</strong>
          {o.mode === 'live'
            ? o.data.methodName || 'Способ оплаты не указан'
            : 'Все операции ниже локальные. Данные остаются в тестовой среде.'}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Блюдо</th>
              <th>Кол-во</th>
              <th>Сумма</th>
            </tr>
          </thead>
          <tbody>
            {!o.data.lines.length && (
              <tr>
                <td colSpan={3} className="dim">
                  Состав заказа не передан
                </td>
              </tr>
            )}
            {o.data.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.name}</td>
                <td>{l.quantity}</td>
                <td>{rub(l.sum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!o.events.length && <h3>История заказа</h3>}
      <div className="timeline">
        {o.events.map((event, i) => (
          <div className="timeline-item" key={i}>
            {event.type}
            <small>{date(event.created_at)}</small>
            {event.details?.reason && <small>{event.details.reason}</small>}
          </div>
        ))}
      </div>
      {!!actions.length && o.mode === 'sandbox' && (
        <div className="form-grid">
          <label className="field">
            <span>Действие</span>
            <select name="action" defaultValue={actions[0]}>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a === 'mark_paid'
                    ? 'Отметить тестовую оплату'
                    : a === 'refund'
                      ? 'Тестовый возврат'
                      : label(a)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Причина / комментарий</span>
            <input name="reason" required minLength={3} maxLength={300} />
          </label>
        </div>
      )}
    </>
  );
}

export function details(
  target: Element,
  order: FullOrder,
  format: Format & { date: (s: string) => string },
  actions: string[]
) {
  render(target, <Details order={order} format={format} actions={actions} />);
}
