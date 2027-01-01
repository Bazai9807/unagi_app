import { useState, useRef, type FormEvent } from 'react';
import { ImagePlus, RefreshCw, Send } from 'lucide-react';
import {
  type API,
  type Context,
  type Notify,
  Action,
  Header,
  Panel,
  Notice,
  Table,
  Empty,
  failureText,
} from '../ui';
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
type Job = Counts & {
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
  summary: Counts & { jobs: number };
  kind: string;
  page: number;
  segments: { id: string; name: string; revision: number }[];
};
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
  api,
  path,
  data,
  toast,
  segmentId,
}: Context & { api: API; path: string; data: Data; toast: Notify; segmentId?: string }) {
  const [report, setReport] = useState(data),
    [notice, preview] = useState({ title: '', body: '' });
  const [audience, choose] = useState(segmentId ? 'seg:' + segmentId : '');
  const [image, setImage] = useState(''),
    [busy, wait] = useState(false),
    [loading, load] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { summary: c, kind = 'marketing', page = 1, jobs } = report;
  const saved = report.segments?.find((s) => 'seg:' + s.id === audience);
  async function refresh(next = kind, n = page) {
    load(true);
    try {
      setReport(await api<Data>(path + '?kind=' + next + '&page=' + n));
    } catch (e) {
      toast(failureText(e));
    } finally {
      load(false);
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
    if (!audience || (audience.startsWith('seg:') && !saved)) return toast('Выберите получателей');
    const b = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (b.due) b.due = new Date(b.due).toISOString();
    else delete b.due;
    const payload = {
      ...b,
      audience: saved ? 'segment' : audience,
      ...(saved ? { segmentId: saved.id, revision: saved.revision } : {}),
    };
    wait(true);
    try {
      const counts = await api<{ guests: number; devices: number }>(path + '/preview', {
        method: 'POST',
        body: payload,
      });
      if (!form.isConnected) return;
      if (!counts.devices) return alert('У этой аудитории нет устройств с подпиской на акции.');
      if (
        !confirm(
          [
            b.title,
            b.body,
            image ? 'С изображением' : 'Без изображения',
            'Получатели · ' + (saved?.name || audiences[audience]),
            'Сейчас гостей · ' + counts.guests + ' / устройств · ' + counts.devices,
            b.due ? 'Отправить ' + new Date(b.due).toLocaleString('ru') : 'Отправить сейчас',
            'Подтвердить рассылку?',
          ].join('\n')
        )
      )
        return;
      await api(path, { method: 'POST', body: { ...payload, ...(image ? { image } : {}) } });
      form.reset();
      setImage('');
      preview({ title: '', body: '' });
      choose('');
      toast('Рассылка добавлена в очередь');
      await refresh('marketing', 1);
    } catch (e) {
      alert(failureText(e));
    } finally {
      wait(false);
    }
  }
  async function cancel(id: string) {
    if (!confirm('Остановить оставшиеся отправки?')) return;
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
      >
        {user.role !== 'manager' && (
          <Action action="nav" data-page="segments">
            Сегментация гостей
          </Action>
        )}
      </Header>
      {!data.enabled && (
        <Notice title="Firebase не настроен" warn>
          Отправка недоступна до подключения FCM.
        </Notice>
      )}
      <div className="split-view">
        <Panel title="Новая рассылка">
          <form id="pushForm" onSubmit={submit}>
            <label>
              Получатели
              <select
                required
                name="audience"
                value={audience}
                disabled={busy}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="" disabled>
                  Выберите аудиторию
                </option>
                {!!report.segments?.length && (
                  <optgroup label="Мои сегменты">
                    {report.segments.map((s) => (
                      <option key={s.id} value={'seg:' + s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Стандартные группы">
                  {Object.entries(audiences).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </optgroup>
              </select>
              {saved && (
                <small>Сохраним условия сегмента. Гостей и их подписки проверим перед отправкой.</small>
              )}
            </label>
            {audience === 'personal' && (
              <label>
                Телефон
                <input type="tel" name="phone" required disabled={busy} />
              </label>
            )}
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
            <button type="submit" className="btn primary" disabled={!data.enabled || busy}>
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
