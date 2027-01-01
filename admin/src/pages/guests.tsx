import { useEffect, useState, useRef } from 'react';
import {
  type API,
  type Context,
  type Notify,
  Action,
  Header,
  Panel,
  Empty,
  Table,
  Pill,
  failureText,
} from '../ui';
type Rule = { field: string; op?: string; value: boolean | number | string };
interface Definition {
  match: string;
  rules: Rule[];
}
interface Segment {
  id: string;
  name: string;
  revision: number;
  definition: Definition;
}
interface Guest {
  name: string;
  phone: string;
  anonymous: boolean;
  registered: boolean;
  iiko: boolean;
  orders: number;
  total: number;
  average: number;
  last: string;
  token: string;
}
interface Page {
  guests: Guest[];
  count: number;
  registered: number;
  overall: number;
}
interface Query {
  number?: string;
  sort?: string;
  registered?: string;
  saved?: string;
  page?: number;
  definition?: Definition;
  segmentView?: boolean;
}
interface GuestProps extends Context {
  selected: string;
  builder: boolean;
  view?: Query;
  path: string;
  api: API;
  toast: Notify;
  segments: Segment[];
  sync?: { last_run: string };
  record: (q: Query) => void;
  reload: (id?: string) => Promise<void>;
  remove: (s: Segment) => void;
  open: (g: Guest) => Promise<void>;
  importCsv: () => void;
}
const metrics = [
  ['registered', 'Регистрация в приложении'],
  ['iiko', 'Есть в iiko'],
  ['orders', 'Завершённых заказов'],
  ['recent', 'Заказов за 30 дней'],
  ['total', 'Потрачено, ₽'],
  ['average', 'Средний чек, ₽'],
  ['days', 'Дней с последнего заказа'],
  ['first', 'Дата первого заказа'],
  ['last', 'Дата последнего заказа'],
  ['delivery', 'Доставок'],
  ['pickup', 'Самовывозов'],
  ['cancelled', 'Отменённых заказов'],
  ['branch', 'Точка'],
  ['brand', 'Бренд'],
  ['product', 'Название блюда содержит'],
  ['payment', 'Способ оплаты'],
];
const templates: [string, Rule?][] = [
  ['Все гости'],
  ['Без регистрации', { field: 'registered', value: false }],
  ['В приложении', { field: 'registered', value: true }],
  ['Без заказов', { field: 'orders', op: 'eq', value: 0 }],
  ['Постоянные', { field: 'orders', op: 'gte', value: 3 }],
  ['Не заказывали 30 дней', { field: 'days', op: 'gte', value: 30 }],
  ['Высокий чек', { field: 'average', op: 'gte', value: 2000 }],
];
function Select({
  name,
  title,
  options,
  value,
}: {
  name: string;
  title: string;
  options: string[][];
  value?: string;
}) {
  return (
    <label className="field">
      <span>{title}</span>
      <select name={name} defaultValue={value}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
function RuleEditor({
  rule,
  overview,
  remove,
}: {
  rule: Rule;
  overview: Context['overview'];
  remove: () => void;
}) {
  const [field, setField] = useState(rule.field);
  const date = ['first', 'last'].includes(field);
  const original = field === rule.field ? rule.value : undefined;
  const isBool = ['registered', 'iiko'].includes(field);
  return (
    <div className="guest-rule">
      <label className="field">
        <span>Параметр</span>
        <select name="metric" value={field} onChange={(e) => setField(e.target.value)}>
          {metrics.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <div key={field} className="rule-values">
        {isBool ? (
          <Select
            name="value"
            title="Значение"
            value={String(original ?? true)}
            options={[
              ['true', 'Да'],
              ['false', 'Нет'],
            ]}
          />
        ) : ['branch', 'brand'].includes(field) ? (
          <Select
            name="value"
            title="Значение"
            value={String(original ?? '')}
            options={(field === 'branch' ? overview.branches : overview.brands).map((b) => [
              b.id,
              b.data.name,
            ])}
          />
        ) : ['product', 'payment'].includes(field) ? (
          <label className="field">
            <span>Значение</span>
            <input name="value" required maxLength={180} defaultValue={String(original ?? '')} />
          </label>
        ) : (
          <>
            <Select
              name="op"
              title="Сравнение"
              value={rule.op || 'gte'}
              options={[
                ['gte', date ? 'С даты' : 'Не меньше'],
                ['lte', date ? 'По дату' : 'Не больше'],
                ['eq', date ? 'В дату' : 'Равно'],
              ]}
            />
            <label className="field">
              <span>Значение</span>
              <input
                name="value"
                required
                type={date ? 'date' : 'number'}
                min={date ? undefined : 0}
                step={date ? undefined : 'any'}
                defaultValue={String(original ?? (date ? '' : 1))}
              />
            </label>
          </>
        )}
      </div>
      <button type="button" className="btn" aria-label="Удалить условие" onClick={remove}>
        ✕
      </button>
    </div>
  );
}
function definition(form: HTMLFormElement): Definition | undefined {
  const rules = Array.from(form.querySelectorAll('.guest-rule'), (row) => {
    const field = row.querySelector('select')!.value;
    const input = row.querySelector<HTMLInputElement>('[name=value]')!;
    const op = row.querySelector<HTMLSelectElement>('[name=op]')?.value;
    const value = ['registered', 'iiko'].includes(field)
      ? input.value === 'true'
      : input.type === 'number'
        ? input.valueAsNumber
        : input.value;
    return { field, op, value };
  });
  return rules.length
    ? { match: form.querySelector<HTMLSelectElement>('[name=match]')!.value, rules }
    : undefined;
}

export function Guests(c: GuestProps) {
  const { user, builder, segments, sync, view, selected, api, path, toast, orderDate, rub } = c;
  const saved = segments.find((x) => x.id === selected);
  const [initial, setInitial] = useState({
    name: saved?.name || '',
    definition: view?.definition || saved?.definition,
    revision: 0,
  });
  const [rules, setRules] = useState(() =>
    (initial.definition?.rules || []).map((rule, key) => ({ rule, key }))
  );
  const counter = useRef(rules.length);
  const [result, setResult] = useState<Page>();
  const [page, setPage] = useState(view?.page || 1);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null),
    serial = useRef(0);
  const report = (e: unknown) => toast(failureText(e));
  async function search(n = 1) {
    const f = form.current;
    if (!f || !f.reportValidity()) return;
    const params = new FormData(f);
    const q: Query = {
      page: n,
      segmentView: builder,
      number: String(params.get('number') || '').trim(),
      sort: String(params.get('sort')),
      registered: builder ? undefined : String(params.get('registered') || ''),
      definition: builder ? definition(f) : undefined,
    };
    const request = ++serial.current;
    try {
      const data = await api<Page>(path + '/search', { method: 'POST', body: q });
      if (!f.isConnected || request !== serial.current) return;
      c.record({ ...q, saved: initial.revision ? '' : selected });
      setResult(data);
      setPage(n);
    } catch (error) {
      if (f.isConnected && request === serial.current) report(error);
    }
  }
  useEffect(() => {
    void search(initial.revision ? 1 : view?.page || 1);
  }, [initial]);
  function preset(name: string, def?: Definition) {
    const entry = { name, definition: def };
    // Loading a template clears the saved ID before any subsequent save.
    setRules((def?.rules || []).map((rule) => ({ rule, key: counter.current++ })));
    setInitial({ ...entry, revision: initial.revision + 1 });
  }
  const editing = initial.revision ? undefined : saved;
  async function save() {
    const f = form.current;
    if (!f?.reportValidity() || saving) return;
    const input = f.querySelector<HTMLInputElement>('[name=name]')!,
      name = input.value.trim(),
      rules = definition(f);
    if (!name) {
      input.focus();
      return toast('Введите название сегмента');
    }
    if (!rules) return toast('Добавьте хотя бы одно условие');
    setSaving(true);
    try {
      const entry = await api<Segment>(editing ? path + '/' + editing.id : path, {
        method: editing ? 'PUT' : 'POST',
        body: { name, definition: rules, revision: editing?.revision },
      });
      if (f.isConnected) {
        await c.reload(entry.id);
        toast('Сегмент сохранён');
      }
    } catch (error) {
      report(error);
    } finally {
      setSaving(false);
    }
  }
  const info = builder
    ? 'Объединяйте условия и проверяйте состав сегмента перед сохранением. Список обновляется при каждом открытии.'
    : 'Профили приложения, гости из заказов iiko и импорта CSV. Совпадающие номера объединены.' +
      (sync?.last_run ? ' Последняя синхронизация ' + orderDate(sync.last_run) + ' МСК.' : '');
  const pages = Math.ceil((result?.count || 0) / 20);
  return (
    <>
      <Header user={user} title={builder ? 'Сегментация гостей' : 'Гости'} description={info}>
        {builder ? (
          <button className="btn primary" onClick={() => preset('')}>
            + Создать сегмент
          </button>
        ) : (
          <>
            <button className="btn" onClick={c.importCsv}>
              Импорт CSV из iiko
            </button>
            <Action action="nav" data-page="segments" primary>
              Сегментация гостей
            </Action>
          </>
        )}
      </Header>
      <form
        id="guest-search"
        key={initial.revision}
        ref={form}
        className="guest-editor"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void search();
        }}
        onChange={(e) => {
          const el = e.target;
          if (!(el instanceof HTMLSelectElement)) return;
          if (el.name === 'saved') c.reload(el.value).catch(report);
          if (['registered', 'sort'].includes(el.name)) void search();
        }}
      >
        {builder && (
          <>
            <div className="guest-tabs">
              {templates.map(([name, rule]) => (
                <button
                  type="button"
                  key={name}
                  className="btn"
                  onClick={() => preset(rule ? name : '', rule ? { match: 'all', rules: [rule] } : undefined)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="guest-saved">
              <Select
                name="saved"
                title="Мои сегменты"
                value={editing?.id || ''}
                options={[['', 'Новый сегмент'], ...segments.map((x) => [x.id, x.name])]}
              />
              {editing && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => preset((editing.name + ' (копия)').slice(0, 80), editing.definition)}
                  >
                    Дублировать
                  </button>
                  <button type="button" className="btn" onClick={() => c.remove(editing)}>
                    Удалить
                  </button>
                </>
              )}
            </div>
            <div className="guest-saved">
              <label className="field">
                <span>Название сегмента</span>
                <input
                  name="name"
                  maxLength={80}
                  defaultValue={initial.name}
                  placeholder="Например, постоянные гости"
                />
              </label>
              <Select
                name="match"
                title="Гость соответствует"
                value={initial.definition?.match}
                options={[
                  ['all', 'Всем условиям'],
                  ['any', 'Любому условию'],
                ]}
              />
            </div>
            <div id="guest-rules">
              {rules.map(({ key, rule }) => (
                <RuleEditor
                  key={key}
                  overview={c.overview}
                  rule={rule}
                  remove={() => setRules(rules.filter((x) => x.key !== key))}
                />
              ))}
            </div>
            <div className="guest-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (rules.length >= 20) return toast('Максимум 20 условий');
                  setRules([
                    ...rules,
                    { key: counter.current++, rule: { field: 'orders', op: 'gte', value: 1 } },
                  ]);
                }}
              >
                + Условие
              </button>
              <button type="button" className="btn primary" disabled={saving} onClick={save}>
                {editing ? 'Сохранить изменения' : 'Сохранить сегмент'}
              </button>
            </div>
            <p className="dim">
              Суммы и даты учитывают завершённые заказы. Время московское. Условия по блюду, точке, бренду и
              оплате проверяются по истории гостя.
            </p>
          </>
        )}
        <div className="guest-saved">
          {!builder && (
            <Select
              name="registered"
              title="Регистрация в приложении"
              value={view?.registered}
              options={[
                ['', 'Все гости'],
                ['yes', 'Зарегистрированы'],
                ['no', 'Без регистрации'],
              ]}
            />
          )}
          <label className="field">
            <span>Поиск по телефону</span>
            <input
              name="number"
              defaultValue={initial.revision ? '' : view?.number}
              type="tel"
              placeholder="+7 999 000-00-00"
            />
          </label>
          <Select
            name="sort"
            title="Сортировка"
            value={initial.revision ? 'last' : view?.sort}
            options={[
              ['last', 'Последний заказ'],
              ['first', 'Первый заказ'],
              ['orders', 'Количество заказов'],
              ['total', 'Сумма заказов'],
              ['average', 'Средний чек'],
            ]}
          />
          <button className="btn primary" type="submit">
            {builder ? 'Показать гостей' : 'Найти'}
          </button>
          <button type="button" className="btn" onClick={() => c.reload().catch(report)}>
            Сбросить
          </button>
        </div>
      </form>
      <div id="guest-results" aria-live="polite">
        {result && (
          <>
            <Panel
              title={'Гости · ' + result.count}
              action={
                <span className="dim">
                  В базе {result.overall} · зарегистрированы {result.registered}
                </span>
              }
            >
              <Table
                headers={[
                  'Гость и телефон',
                  'В приложении',
                  'Источник',
                  'Заказов',
                  'Сумма',
                  'Средний чек',
                  'Последний заказ · МСК',
                ]}
                rows={result.guests.map((g) => [
                  <button className="guest-link" onClick={() => c.open(g).catch(report)}>
                    <strong>{g.anonymous ? 'Служебный номер' : g.name || 'Имя не указано'} ↗</strong>
                    <br />
                    {g.phone || '—'}
                  </button>,
                  <Pill kind={g.registered ? 'good' : ''}>{g.registered ? 'Да' : 'Нет'}</Pill>,
                  g.iiko ? (g.registered ? 'iiko и приложение' : 'iiko') : 'Приложение',
                  g.orders,
                  rub(g.total),
                  rub(g.average),
                  g.last ? orderDate(g.last) : '—',
                ])}
              >
                <Empty title="Гости не найдены">Измените условия или сбросьте фильтр</Empty>
              </Table>
            </Panel>
            {pages > 1 && (
              <nav className="orders-pagination">
                <button className="btn" disabled={page === 1} onClick={() => search(page - 1)}>
                  Назад
                </button>{' '}
                {page} / {pages}{' '}
                <button className="btn" disabled={page >= pages} onClick={() => search(page + 1)}>
                  Далее
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </>
  );
}

export function Sync({
  user,
  data,
  orderDate,
  api,
  path,
  toast,
}: Context & {
  data: { minutes: number; last_run?: string; added: number };
  api: API;
  path: string;
  toast: Notify;
}) {
  return (
    <>
      <Header
        user={user}
        title="Синхронизация гостей"
        description="Настройка действует для выбранного бизнеса. В справочник попадают только новые номера из импортированных заказов iiko."
      />
      <form
        className="guest-editor"
        id="sync-settings"
        onSubmit={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const minutes = e.currentTarget.querySelector('input')!.valueAsNumber;
          try {
            await api(path, { method: 'PUT', body: { minutes } });
            toast('Интервал сохранён');
          } catch (error) {
            toast(failureText(error));
          }
        }}
      >
        <label className="field">
          <span>Интервал в минутах</span>
          <input type="number" name="minutes" min="1" max="1440" defaultValue={data.minutes} required />
        </label>
        <p className="dim">
          {data.last_run
            ? 'Последняя проверка ' + orderDate(data.last_run) + ' МСК · добавлено ' + data.added
            : 'Первая проверка ещё не выполнена'}
        </p>
        <button className="btn primary" type="submit">
          Сохранить
        </button>
      </form>
    </>
  );
}
