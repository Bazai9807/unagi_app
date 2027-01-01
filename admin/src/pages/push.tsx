import { confirmAction } from '../confirm';
import { PushOrders, type Sales } from './push-orders';
import {
  fingerprint,
  RuleEditor,
  definition,
  metrics,
  type Rule,
  type Definition,
  type Segment,
} from './guests';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { ImagePlus, RefreshCw, Send, Users, Check, Plus } from 'lucide-react';
import { type API, type Context, type Notify, Header, Panel, Notice, Table, Empty, failureText } from '../ui';
const audiences: Record<string, string> = {
  all: 'Все подписчики',
  personal: 'Один покупатель',
  new: 'Без завершённых заказов',
  regular: 'От трёх завершённых заказов',
  inactive: 'Без повторных заказов 30 дней',
};
const channels: Record<string, string> = {
  all: 'Все уведомления',
  marketing: 'Рассылки',
  orders: 'Заказы',
  loyalty: 'Бонусы',
};
type Counts = {
  sent: number;
  total: number;
  failed: number;
  pending: number;
  skipped: number;
  received: number;
  opened: number;
  guests: number;
  reached: number;
  clicked: number;
};
type Job = Counts &
  Sales & {
    id: string;
    title: string;
    kind: string;
    audience: string;
    segment?: string;
    illustrated: boolean;
    due: string;
    cancelled: boolean;
    expanded: boolean;
  };
type Data = {
  enabled: boolean;
  jobs: Job[];
  summary: Counts & Sales & { jobs: number };
  hours: number;
  kind: string;
  page: number;
  segments: Segment[];
};
type Reach = { guests: number; devices: number; matched?: number };
const initialRule: Rule = { field: 'orders', op: 'gte', value: 3 };
const presets: [string, Rule][] = [
  ['Постоянные', initialRule],
  ['Без заказов', { field: 'orders', op: 'eq', value: 0 }],
  ['Не заказывали 30 дней', { field: 'days', op: 'gte', value: 30 }],
  ['Средний чек от 2 000 ₽', { field: 'average', op: 'gte', value: 2000 }],
];
function describe(r: Rule, overview: Context['overview']) {
  const label = metrics.find(([id]) => id === r.field)?.[1];
  const options = r.field === 'branch' ? overview.branches : r.field === 'brand' ? overview.brands : [];
  const op = r.op === 'gte' ? '≥' : r.op === 'lte' ? '≤' : r.op === 'eq' ? '=' : '·';
  const value =
    typeof r.value === 'boolean'
      ? r.value
        ? 'Да'
        : 'Нет'
      : (options.find((o) => o.id === r.value)?.data.name ?? r.value);
  return [label, op, value].join(' ');
}
function ctr(c: Counts) {
  return c.received
    ? new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1 }).format(
        c.opened / c.received
      )
    : '—';
}
async function encode(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw Error('Выберите JPG, PNG или WebP до 8 МБ');
  const photo = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas'),
      s = Math.min(1080 / photo.width, 720 / photo.height, 1);
    canvas.width = Math.max(1, Math.round(photo.width * s));
    canvas.height = Math.max(1, Math.round(photo.height * s));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const picture = canvas.toDataURL('image/jpeg', 0.84);
    return picture.length > 900000 ? canvas.toDataURL('image/jpeg', 0.62) : picture;
  } finally {
    photo.close();
  }
}
export function Push({
  user,
  rub,
  label,
  orderDate,
  overview,
  api,
  path,
  data,
  toast,
  segmentId,
  segmentPath,
  draft,
}: Context & {
  api: API;
  path: string;
  data: Data;
  toast: Notify;
  segmentId?: string;
  segmentPath: string;
  draft?: { definition?: Definition; draftName?: string; saved?: string; number?: string };
}) {
  const [report, setReport] = useState(data),
    [notice, preview] = useState({ title: '', body: '' });
  const [audience, choose] = useState(segmentId ? 'seg:' + segmentId : '');
  const custom = audience === 'custom';
  const mine = !audience || audience.startsWith('seg:');
  const canSave = user.role === 'owner' || user.role === 'platform';
  const [filter, setFilter] = useState('');
  const [draftAvailable, offerDraft] = useState(
    !!draft?.definition &&
      !draft.saved &&
      !draft.number &&
      canSave &&
      !data.segments.some(
        (s) => s.name === draft.draftName && fingerprint(s.definition) === fingerprint(draft.definition!)
      )
  );
  const choices = report.segments.filter((s) => s.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const [phone, setPhone] = useState(''),
    [name, setName] = useState(''),
    [match, setMatch] = useState('all');
  const [rules, setRules] = useState([{ key: 0, rule: initialRule }]);
  const counter = useRef(1),
    editor = useRef<HTMLFieldSetElement>(null);
  const [revision, changed] = useState(0);
  const [counts, setCounts] = useState<Reach>(),
    [error, setError] = useState('');
  function selectGroup(id: string, def?: Definition, label = '') {
    setFilter('');
    choose(id);
    setPhone('');
    setName(label.slice(0, 80));
    setMatch(def?.match || 'all');
    if (id === 'custom')
      setRules((def?.rules || [initialRule]).map((rule) => ({ key: counter.current++, rule })));
  }
  const [image, setImage] = useState(''),
    [busy, wait] = useState(false),
    [loading, load] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { summary: c, kind = 'marketing', page = 1, jobs } = report;
  const saved = report.segments?.find((s) => 'seg:' + s.id === audience);
  function getTarget() {
    if (custom) {
      const root = editor.current;
      if (!root || !rules.length || root.querySelector(':invalid')) return;
      const d = definition(root);
      if (!d || d.rules.some((r) => typeof r.value === 'string' && !r.value.trim())) return;
      return { audience: 'segment', definition: d };
    }
    if (saved) return { audience: 'segment', segmentId: saved.id, revision: saved.revision };
    if (audience === 'personal')
      return /^[78]\d{10}$/.test(phone.replace(/\D/g, '')) ? { audience, phone } : undefined;
    if (audiences[audience]) return { audience };
  }
  const [target, setTarget] = useState<ReturnType<typeof getTarget>>();
  useEffect(() => {
    const next = getTarget();
    setTarget(next);
    setCounts(undefined);
    setError('');
    if (!next) return;
    let active = true;
    const timer = setTimeout(() => {
      api<Reach>(path + '/preview', { method: 'POST', body: next })
        .then((r) => {
          if (active) setCounts(r);
        })
        .catch((e) => {
          if (active) setError(failureText(e));
        });
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [audience, phone, match, rules, saved, revision]);
  async function refresh(next = kind, n = page, hours = report.hours || 24) {
    load(true);
    try {
      setReport(await api<Data>(path + '?kind=' + next + '&page=' + n + '&hours=' + hours));
    } catch (e) {
      toast(failureText(e));
    } finally {
      load(false);
    }
  }
  async function saveSegment() {
    const current = getTarget();
    if (!current?.definition) return toast('Заполните условия сегмента');
    if (!name.trim()) {
      editor.current?.querySelector<HTMLInputElement>('[name=segmentName]')?.focus();
      return toast('Введите название сегмента');
    }
    wait(true);
    try {
      const entry = await api<{ id: string }>(segmentPath, {
        method: 'POST',
        body: { name: name.trim(), definition: current.definition },
      });
      const group: Segment = { id: entry.id, name: name.trim(), definition: current.definition, revision: 1 };
      setReport((prev) => ({
        ...prev,
        segments: [group, ...prev.segments.filter((s) => s.id !== entry.id)],
      }));
      offerDraft(false);
      selectGroup('seg:' + entry.id);
      toast('Сегмент сохранён и выбран для рассылки');
    } catch (e) {
      toast(failureText(e));
    } finally {
      wait(false);
    }
  }
  async function upload(f?: File) {
    if (!f) return;
    wait(true);
    setImage('');
    try {
      setImage(await encode(f));
    } catch (e) {
      if (file.current) file.current.value = '';
      toast(failureText(e));
    } finally {
      wait(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const form = e.currentTarget;
    if (busy || !data.enabled) return;
    const selected = getTarget();
    if (!selected || !counts?.devices || JSON.stringify(selected) !== JSON.stringify(target))
      return toast('Проверьте получателей');
    const due = String(new FormData(form).get('due') || '');
    const b = { ...notice, due: due ? new Date(due).toISOString() : undefined };
    const payload = { ...b, ...selected, ...(custom && name.trim() ? { segmentName: name.trim() } : {}) };
    wait(true);
    try {
      const counts = await api<Reach>(path + '/preview', {
        method: 'POST',
        body: payload,
      });
      if (!form.isConnected) return;
      if (!counts.devices)
        return await confirmAction(
          'Рассылка недоступна',
          'У этой аудитории нет устройств с подпиской на акции.'
        );
      const summary = document.createElement('div');
      summary.className = 'dispatch-review';
      const card = document.createElement('section');
      const subject = document.createElement('strong');
      subject.textContent = b.title;
      const copy = document.createElement('p');
      copy.textContent = b.body;
      card.append(subject, copy);
      if (image) {
        const picture = document.createElement('img');
        picture.src = image;
        picture.alt = 'Фото для рассылки';
        card.append(picture);
      }
      summary.append(card);
      function row(label: string, value: string) {
        const line = document.createElement('div');
        const key = document.createElement('span');
        key.textContent = label;
        line.append(key, value);
        summary.append(line);
      }
      row('Аудитория', custom ? name.trim() || 'По условиям' : saved?.name || audiences[audience]);
      if (selected.definition)
        row(
          match === 'all' ? 'Все условия' : 'Любое условие',
          selected.definition.rules.map((r) => describe(r, overview)).join('\n')
        );
      row('Охват', 'Гостей · ' + counts.guests + '   /   Устройств · ' + counts.devices);
      row('Отправка', b.due ? new Date(b.due).toLocaleString('ru') : 'Сейчас');
      if (
        !(await confirmAction('Проверка рассылки', summary, b.due ? 'Запланировать' : 'Отправить сейчас')) ||
        !form.isConnected
      )
        return;
      await api(path, { method: 'POST', body: { ...payload, ...(image ? { image } : {}) } });
      form.reset();
      setImage('');
      preview({ title: '', body: '' });
      selectGroup('');
      toast('Рассылка добавлена в очередь');
      await refresh('marketing', 1);
    } catch (e) {
      await confirmAction('Ошибка рассылки', failureText(e));
    } finally {
      wait(false);
    }
  }
  async function cancel(id: string) {
    if (
      !(await confirmAction(
        'Остановить рассылку?',
        'Оставшиеся уведомления не будут отправлены.',
        'Остановить',
        true
      ))
    )
      return;
    wait(true);
    try {
      await api(path + '/' + id + '/cancel', { method: 'POST', body: {} });
      await refresh();
    } catch (e) {
      toast(failureText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Header
        title="Уведомления"
        user={user}
        description="Рассылки получают только гости, которые разрешили акции в приложении."
      />
      {!data.enabled && (
        <Notice title="Firebase не настроен" warn>
          Отправка недоступна до подключения FCM.
        </Notice>
      )}
      <Panel title="Кому отправить">
        <fieldset className="push-target" ref={editor} disabled={busy}>
          <div className="push-modes" role="group" aria-label="Получатели">
            {(
              [
                ['', 'Мои сегменты'],
                ['custom', 'По условиям'],
                ['personal', 'По телефону'],
                ['all', 'Все подписчики'],
              ] as const
            ).map(([v, label]) => (
              <button
                type="button"
                className="btn"
                aria-pressed={v === '' ? mine : audience === v}
                key={v}
                onClick={() => {
                  if (!(v === '' ? mine : audience === v)) selectGroup(v);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {mine && (
            <>
              <div className="push-conditions">
                <strong>Мои сегменты · {report.segments.length}</strong>
                <div className="push-shortcuts">
                  <button className="btn" type="button" disabled={loading} onClick={() => refresh()}>
                    <RefreshCw size={15} />
                    Обновить список
                  </button>
                  {canSave && (
                    <button className="btn" type="button" onClick={() => selectGroup('custom')}>
                      <Plus size={16} />
                      Создать сегмент
                    </button>
                  )}
                </div>
              </div>
              {audience && !saved && (
                <small role="alert">Сегмент недоступен. Выберите получателей заново.</small>
              )}
              {report.segments.length > 6 && (
                <input
                  type="search"
                  aria-label="Поиск по названию сегмента"
                  placeholder="Найти сегмент"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              )}
              {report.segments.length === 0 ? (
                <div className="push-empty">
                  Сохранённых сегментов пока нет.{' '}
                  {canSave
                    ? 'Нажмите «Создать сегмент» или сохраните условия в разделе «Сегментация».'
                    : 'Сохранённые в разделе «Сегментация» группы появятся здесь.'}
                </div>
              ) : choices.length === 0 ? (
                <small>Ничего не найдено</small>
              ) : (
                <div className="push-saved-list">
                  {choices.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="btn"
                      aria-pressed={saved?.id === s.id}
                      onClick={() => selectGroup('seg:' + s.id)}
                    >
                      {saved?.id === s.id ? <Check size={18} /> : <Users size={18} />}
                      <span>{s.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {draftAvailable && draft?.definition && (
                <div className="push-conditions">
                  <small>
                    Несохранённые условия из «Сегментации»{draft.draftName ? ' · ' + draft.draftName : ''}
                  </small>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => selectGroup('custom', draft.definition, draft.draftName)}
                  >
                    Открыть черновик
                  </button>
                </div>
              )}
            </>
          )}
          {!mine && audience !== 'all' && (
            <div className="push-options">
              {audience === 'personal' && (
                <label>
                  Телефон
                  <input
                    type="tel"
                    name="phone"
                    placeholder="+7"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
              )}
              {custom && (
                <label>
                  {canSave ? 'Название сегмента' : 'Название для истории'}
                  <input
                    name="segmentName"
                    value={name}
                    placeholder="Например, гости Московской"
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {custom && (
                <label>
                  Гость соответствует
                  <select name="match" value={match} onChange={(e) => setMatch(e.target.value)}>
                    <option value="all">Всем условиям</option>
                    <option value="any">Любому условию</option>
                  </select>
                </label>
              )}
            </div>
          )}
          {custom && (
            <div className="push-shortcuts">
              <small>Шаблоны условий</small>
              {presets.map(([title, rule]) => (
                <button
                  type="button"
                  className="btn"
                  key={title}
                  onClick={() => selectGroup('custom', { match: 'all', rules: [rule] }, title)}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
          {custom && (
            <div onChange={() => changed((n) => n + 1)}>
              {rules.map(({ key, rule }) => (
                <RuleEditor
                  key={key}
                  rule={rule}
                  overview={overview}
                  remove={() => setRules((items) => items.filter((x) => x.key !== key))}
                />
              ))}
              <button
                type="button"
                className="btn"
                disabled={rules.length >= 20}
                onClick={() => setRules([...rules, { key: counter.current++, rule: initialRule }])}
              >
                + Условие
              </button>
              {canSave && (
                <button type="button" className="btn primary" disabled={loading} onClick={saveSegment}>
                  Сохранить в «Мои сегменты»
                </button>
              )}
            </div>
          )}
          {saved && (
            <div className="push-conditions">
              <div>
                <strong className="push-chosen">Выбран сегмент «{saved.name}»</strong>
                <b>{saved.definition.match === 'all' ? 'Все условия' : 'Любое условие'}</b>
                {saved.definition.rules.map((r, i) => (
                  <div key={i}>{describe(r, overview)}</div>
                ))}
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => selectGroup('custom', saved.definition, saved.name + ' (копия)')}
              >
                Изменить для рассылки
              </button>
            </div>
          )}
          {audience && (
            <div className="push-conditions">
              <div role="status" className="push-reach">
                {counts ? (
                  <>
                    {counts.matched != null && (
                      <span>
                        В сегменте <b>{counts.matched}</b>
                      </span>
                    )}
                    <span>
                      Гостей с подпиской <b>{counts.guests}</b>
                    </span>
                    <span>
                      Устройств <b>{counts.devices}</b>
                    </span>
                    {!counts.devices && (
                      <small>Нет доступных получателей. Измените условия или выберите другой сегмент.</small>
                    )}
                  </>
                ) : (
                  error ||
                  (!audience
                    ? 'Выберите группу или задайте условия рассылки.'
                    : !target
                      ? audience === 'personal'
                        ? 'Введите номер телефона.'
                        : 'Заполните условия сегмента.'
                      : 'Считаем получателей…')
                )}
              </div>
              {target && (
                <button
                  className="btn"
                  type="button"
                  aria-label="Пересчитать получателей"
                  title="Пересчитать получателей"
                  onClick={() => changed((n) => n + 1)}
                >
                  <RefreshCw size={17} />
                </button>
              )}
            </div>
          )}
          <small>
            Учитываем только действующие подписки на акции. Перед отправкой заново проверим состав аудитории.
          </small>
        </fieldset>
      </Panel>
      <div className="split-view">
        <Panel title={saved ? 'Рассылка · ' + saved.name : 'Новая рассылка'}>
          <form id="pushForm" onSubmit={submit}>
            <label>
              Заголовок
              <input
                required
                name="title"
                maxLength={80}
                readOnly={busy}
                onChange={(e) => preview({ ...notice, title: e.target.value })}
              />
            </label>
            <label>
              Сообщение
              <textarea
                required
                name="body"
                maxLength={250}
                readOnly={busy}
                onChange={(e) => preview({ ...notice, body: e.target.value })}
              />
              <small>{notice.body.length} / 250</small>
            </label>
            <div className="media-row">
              <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
                <ImagePlus size={18} />
                {image ? 'Заменить фото' : 'Добавить фото'}
              </button>
              <input
                type="file"
                aria-label="Изображение"
                ref={file}
                hidden
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => upload(e.target.files?.[0])}
              />
              {image ? (
                <button
                  type="button"
                  disabled={busy}
                  className="btn"
                  onClick={() => {
                    setImage('');
                    file.current!.value = '';
                  }}
                >
                  Убрать
                </button>
              ) : (
                <small>JPG, PNG, WebP до 8 МБ</small>
              )}
            </div>
            <label>
              Когда отправить
              <input name="due" type="datetime-local" readOnly={busy} />
              <small>Оставьте пустым для отправки сразу. Время местное.</small>
            </label>
            <button
              type="submit"
              className="btn primary"
              disabled={!data.enabled || busy || !counts?.devices}
            >
              <Send size={17} /> Проверить рассылку
            </button>
          </form>
        </Panel>
        <div className="phone-stage">
          <div className="notification-phone">
            <strong>18:30</strong>
            <div>
              <h3>
                <img src="/assets/unagi-roll.png" alt="" /> Unagi Rolls
              </h3>
              <b>{notice.title || 'Заголовок'}</b>
              <p>{notice.body || 'Текст сообщения'}</p>
              {image && <img className="push-picture" src={image} alt="Фото для рассылки" />}
            </div>
          </div>
          <small>Предпросмотр развёрнутого уведомления</small>
        </div>
      </div>
      <div className="push-tools">
        <div className="tabs-lite">
          {Object.entries(channels).map(([k, n]) => (
            <button key={k} disabled={loading} aria-pressed={kind === k} onClick={() => refresh(k, 1)}>
              {n}
            </button>
          ))}
        </div>
        {(kind === 'marketing' || kind === 'all') && (
          <label className="sales-window">
            Учитывать заказы за
            <select
              aria-label="Период после уведомления"
              disabled={loading}
              value={report.hours || 24}
              onChange={(e) => refresh(kind, page, Number(e.target.value))}
            >
              {[1, 3, 6, 12, 24, 48, 72].map((h) => (
                <option key={h} value={h}>
                  {h} ч
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="btn" disabled={loading} onClick={() => refresh()}>
          <RefreshCw size={17} />
          Обновить
        </button>
      </div>
      {c && (
        <div className="push-stats">
          {[
            ['Уведомления', c.jobs],
            ['Принято FCM', c.sent],
            ['Получено', c.received],
            ['Нажатия', c.opened],
            ['Доля нажатий', ctr(c)],
            ['Ошибки', c.failed],
          ].map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
      )}
      {c && (kind === 'marketing' || kind === 'all') && (
        <div className="push-sales">
          {!loading && (
            <PushOrders
              rub={rub}
              label={label}
              orderDate={orderDate}
              api={api}
              path={path}
              hours={report.hours || 24}
              jobs={jobs.filter((j) => j.kind === 'marketing')}
              summary={c}
              audience={(j) => j.segment || audiences[j.audience]}
            />
          )}
        </div>
      )}
      <Panel title="История и статистика">
        <div className="push-help">
          Сводка по устройствам за срок хранения. Получение подтверждает приложение. Доля нажатий рассчитана
          от подтверждённых получений. Прочтение не отслеживается. История доступна 90 дней, для отложенных
          рассылок — не менее 30 дней с даты отправки.
        </div>
        <Table
          headers={['Уведомление', 'Получатели', 'Устройства', 'Получили', 'Нажали', 'Доля', 'Статус']}
          rows={jobs.map((j) => [
            <>
              <b>{j.title}</b>
              <small>
                {new Date(j.due).toLocaleString('ru')}
                {j.illustrated ? ' · Фото' : ''}
              </small>
            </>,
            <>
              {j.kind === 'marketing' ? j.segment || audiences[j.audience] : channels[j.kind]}
              <small>Гостей · {j.guests}</small>
            </>,
            <>
              {j.total}
              <small>Принято FCM · {j.sent}</small>
            </>,
            <>
              Гостей · {j.reached}
              <small>Устройств · {j.received}</small>
            </>,
            <>
              Гостей · {j.clicked}
              <small>Устройств · {j.opened}</small>
            </>,
            ctr(j),
            <>
              {j.cancelled
                ? 'Отменено'
                : !j.expanded
                  ? 'В очереди'
                  : j.pending
                    ? 'Отправляется'
                    : !j.total
                      ? 'Нет подписчиков'
                      : 'Завершено'}
              <small>
                Ошибки · {j.failed} / Пропущено · {j.skipped}
              </small>
              {j.kind === 'marketing' && !j.cancelled && (!j.expanded || j.pending > 0) && (
                <button className="btn" disabled={busy} onClick={() => cancel(j.id)}>
                  Отменить
                </button>
              )}
            </>,
          ])}
        >
          <Empty title="Уведомлений пока нет">Здесь появятся результаты отправки</Empty>
        </Table>
        {c?.jobs > 20 && (
          <div className="pager-lite">
            <button disabled={loading || page <= 1} className="btn" onClick={() => refresh(kind, page - 1)}>
              Назад
            </button>
            {page} / {Math.ceil(c.jobs / 20)}
            <button
              disabled={loading || page * 20 >= c.jobs}
              className="btn"
              onClick={() => refresh(kind, page + 1)}
            >
              Далее
            </button>
          </div>
        )}
      </Panel>
    </>
  );
}
