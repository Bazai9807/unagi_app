import { useState, useRef, type FormEvent } from 'react';
import {
  type API,
  type Context,
  type Notify,
  Action,
  Header,
  Panel,
  Notice,
  Table,
  Pill,
  failureText,
} from '../ui';
type Service = { path: string; api: API; toast: Notify };
const audiences: Record<string, string> = {
  all: 'Все подписчики',
  personal: 'Один покупатель',
  new: 'Без завершённых заказов',
  regular: 'От трёх завершённых заказов',
  inactive: 'Без повторных заказов 30 дней',
};
interface Job {
  id: string;
  title: string;
  audience: string;
  due: string;
  sent: number;
  total: number;
  failed: number;
  cancelled: boolean;
  expanded: boolean;
}
export function Push({
  user,
  api,
  path,
  data,
}: Context & Service & { data: { enabled: boolean; jobs: Job[] } }) {
  const [notice, preview] = useState({ title: '', body: '' });
  const [personal, setPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send(url: string, body: object) {
    setBusy(true);
    try {
      await api(url, { method: 'POST', body });
      location.reload();
    } catch (error) {
      alert(failureText(error));
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (body.due) body.due = new Date(body.due).toISOString();
    else delete body.due;
    if (busy || !data.enabled) return;
    const target = e.currentTarget;
    setBusy(true);
    try {
      const preview = await api<{ guests: number; devices: number }>(path + '/preview', {
        method: 'POST',
        body,
      });
      if (!target.isConnected) return;
      if (!preview.devices) return alert('У этой аудитории нет устройств с подпиской на акции.');
      const time = body.due ? new Date(body.due).toLocaleString('ru') : 'сразу';
      if (
        confirm(
          [
            body.title,
            body.body,
            'Аудитория · ' + audiences[body.audience],
            'Сейчас гостей · ' + preview.guests + ' / устройств · ' + preview.devices,
            'Время · ' + time,
            'Подтвердить рассылку?',
          ].join('\n')
        )
      )
        await send(path, body);
    } catch (error) {
      alert(failureText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header
        user={user}
        title="Уведомления"
        description="Только для подписчиков акций. Время указано по вашему часовому поясу."
      />
      {!data.enabled && (
        <Notice title="Firebase не настроен" warn>
          Отправка недоступна до подключения FCM.
        </Notice>
      )}
      <div className="split-view">
        <Panel title="Новая рассылка">
          <form id="pushForm" onSubmit={submit}>
            <label>
              Заголовок
              <input
                required
                name="title"
                maxLength={80}
                onChange={(e) => preview({ ...notice, title: e.target.value })}
              />
            </label>
            <label>
              Сообщение
              <textarea
                required
                name="body"
                maxLength={250}
                onChange={(e) => preview({ ...notice, body: e.target.value })}
              />
              <small>{notice.body.length} / 250</small>
            </label>
            <label>
              Получатели
              <select name="audience" onChange={(e) => setPersonal(e.target.value === 'personal')}>
                {options(audiences)}
              </select>
            </label>
            <label hidden={!personal}>
              Телефон
              <input type="tel" name="phone" required={personal} disabled={!personal} />
            </label>
            <label>
              Дата и время (пусто — сразу)
              <input type="datetime-local" name="due" />
            </label>
            <button type="submit" disabled={!data.enabled || busy}>
              Проверить рассылку
            </button>
          </form>
        </Panel>
        <div className="phone-stage">
          <div className="notification-phone">
            <strong>18:30</strong>
            <div>
              <h3>
                <img src="/assets/unagi-roll.png" alt="" /> {'Уведомление'}
              </h3>
              <b>{notice.title || 'Заголовок'}</b>
              <p>{notice.body || 'Текст сообщения'}</p>
            </div>
          </div>
          <small>Предпросмотр уведомления</small>
        </div>
      </div>
      <Panel title="История">
        <Table
          headers={['Заголовок', 'Аудитория', 'Время', 'Принято FCM / всего', 'Ошибки', '']}
          rows={data.jobs.map((j) => [
            j.title,
            audiences[j.audience],
            new Date(j.due).toLocaleString('ru'),
            j.sent + ' / ' + j.total,
            j.failed,
            j.cancelled ? (
              'Отменена'
            ) : j.expanded && j.sent === j.total ? (
              'Завершена'
            ) : (
              <button
                data-stop={j.id}
                disabled={busy}
                onClick={() => confirm('Отменить эту рассылку?') && send(path + '/' + j.id + '/cancel', {})}
              >
                Отменить
              </button>
            ),
          ])}
        />
      </Panel>
    </>
  );
}

const styles: Record<string, string> = {
  default: 'Улыбается',
  roll01: 'Сердится',
  roll02: 'Ухмыляется',
  roll03: 'Обижается',
  roll04: 'Умиляется',
  roll05: 'Удивляется',
  roll06: 'Грустит',
  roll07: 'В ярости',
  roll08: 'Без сил',
  roll09: 'С нимбом',
  roll10: 'Проголодался',
  roll11: 'Плачет',
  roll12: 'Выглядывает',
  sun: 'Манго',
  night: 'Ночь',
  rose: 'Сакура',
};
const segments = {
  new: 'Без завершённых заказов',
  regular: 'От трёх завершённых заказов',
  inactive: 'Последний заказ более 30 дней назад',
  all: 'Все клиенты',
};
function options(values: Record<string, string>) {
  return Object.entries(values).map(([v, n]) => (
    <option key={v} value={v}>
      {n}
    </option>
  ));
}
type Rule = { days?: number; segment?: string; icon: string };
interface Settings {
  revision: number;
  rules: Rule[];
  manual: Rule[];
  draft: boolean;
}
function Rules({ manual = false, items }: { manual?: boolean; items: Rule[] }) {
  const sequence = useRef(items.length);
  const [rows, setRows] = useState(() => items.map((item, key) => ({ item, key })));
  return (
    <>
      <div id={manual ? 'segments' : 'thresholds'}>
        {rows.map(({ item, key }) => (
          <div className="icon-rule" key={key}>
            {manual ? (
              <label>
                Сегмент
                <select name="segment" defaultValue={item.segment}>
                  {options(segments)}
                </select>
              </label>
            ) : (
              <label>
                Дней без запуска
                <input required type="number" min="1" max="365" defaultValue={item.days} />
              </label>
            )}
            <label>
              Иконка
              <select name="icon" defaultValue={item.icon}>
                {options(styles)}
              </select>
            </label>
            <button type="button" onClick={() => setRows(rows.filter((r) => r.key !== key))}>
              Удалить
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        id={manual ? 'add-segment' : 'add-threshold'}
        onClick={() => setRows([...rows, { item: { icon: 'sun' }, key: sequence.current++ }])}
      >
        {manual ? '+ Добавить сегмент' : '+ Добавить срок'}
      </button>
    </>
  );
}

export function Icons({ user, api, path, toast, data }: Service & Context & { data: Settings }) {
  const [days, daysChange] = useState(7),
    [sample, choose] = useState('none');
  const [previewRules, update] = useState({ manual: data.manual, rules: data.rules });
  const example =
    previewRules.manual.find(
      (r) =>
        r.segment === 'all' ||
        r.segment === sample ||
        (sample === 'both' && (r.segment === 'regular' || r.segment === 'inactive'))
    ) ||
    [...previewRules.rules]
      .sort((a, b) => (b.days || 0) - (a.days || 0))
      .find((r) => r.days && r.days <= days);
  const icon = example?.icon || 'default';
  function readRules() {
    const read = (id: string) =>
      Array.from(document.querySelectorAll('#icon-settings #' + id + ' .icon-rule'), (row) => ({
        icon: row.querySelector<HTMLSelectElement>('[name=icon]')!.value,
        days: row.querySelector('input')?.valueAsNumber,
        segment: row.querySelector<HTMLSelectElement>('[name=segment]')?.value,
      }));
    update({ manual: read('segments'), rules: read('thresholds') });
  }
  const revision = useRef(data.revision);
  const [draft, setDraft] = useState(data.draft ? Date.now() : 0);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const read = (id: string) =>
      Array.from(e.currentTarget.querySelectorAll('#' + id + ' .icon-rule'), (row) => {
        const value = row.querySelector<HTMLSelectElement>('select[name=icon]')!.value;
        return id === 'segments'
          ? { segment: row.querySelector('select')!.value, icon: value }
          : { days: row.querySelector('input')!.valueAsNumber, icon: value };
      });
    const rules = read('thresholds'),
      manual = read('segments');
    if (rules.length > 12 || manual.length > 4) return toast('Можно указать до 12 сроков и 4 сегментов');
    setSaving(true);
    try {
      const saved = await api<Settings>(path, {
        method: 'POST',
        body: { revision: revision.current, rules, manual },
      });
      revision.current = saved.revision;
      toast('Настройки иконки сохранены');
    } catch (error) {
      toast(failureText(error));
    } finally {
      setSaving(false);
    }
  }
  const link = '/api' + path + '/artwork?v=' + draft;
  async function upload(image: string | null) {
    try {
      const result = await api<Settings>(path + '/artwork', { method: 'POST', body: { image } });
      setDraft(result.draft ? Date.now() : 0);
      form.current?.reset();
      toast(result.draft ? 'Макет сохранён' : 'Макет удалён');
    } catch (error) {
      toast(failureText(error));
    }
  }
  return (
    <>
      <Header user={user} title="Настройки приложения" description="Android · UNAGI с версии 212" />
      <div className="split-view">
        <Panel title="Иконка приложения">
          <div className="panel-body icon-settings">
            <div className="icon-gallery">
              {Object.entries(styles).map(([id, name]) => (
                <div key={id}>
                  <div className={'icon-sample sample-' + id}>
                    <img
                      alt=""
                      src={
                        '/assets/' +
                        (id.startsWith('roll')
                          ? id + '.webp'
                          : id === 'default'
                            ? 'unagi-roll.png'
                            : 'unagi-logo.png')
                      }
                    />
                  </div>
                  {name}
                </div>
              ))}
            </div>
            <p>
              На телефоне значок обновляется при фоновой проверке. Android может отложить её. В версии Google
              Play требуется согласие клиента. На iPhone фоновая смена не поддерживается.
            </p>
            <form
              id="icon-settings"
              onSubmit={submit}
              onChange={readRules}
              onClick={() => queueMicrotask(readRules)}
            >
              <h3>После перерыва</h3>
              <p>
                Сутки с последнего использования на этом телефоне. Действует последний достигнутый срок. При
                возвращении восстанавливается основная иконка.
              </p>
              <Rules items={data.rules} />
              <h3>Назначить по сегменту</h3>
              <p>
                Первое совпадение сверху важнее сроков. Назначение действует до удаления правила или выхода из
                сегмента. Учитываются завершённые заказы.
              </p>
              <Rules manual items={data.manual} />
              <p>Чтобы вернуть стандартный значок всем, удалите все правила и сохраните настройки.</p>
              <button type="submit" className="primary" disabled={saving}>
                Сохранить настройки
              </button>
            </form>
          </div>
        </Panel>
        <div className="side-info">
          <Panel title="Проверка правила">
            <div className="panel-body">
              <div className="icon-stage">
                <div className={'icon-sample sample-' + icon}>
                  <img
                    alt={styles[icon]}
                    src={
                      '/assets/' +
                      (icon.startsWith('roll')
                        ? icon + '.webp'
                        : icon === 'default'
                          ? 'unagi-roll.png'
                          : 'unagi-logo.png')
                    }
                  />
                </div>
                {styles[icon]}
              </div>
              <label>
                Дней без запуска
                <input
                  type="number"
                  min="0"
                  value={days}
                  onChange={(e) => daysChange(Number(e.target.value))}
                />
              </label>
              <label>
                Пример гостя
                <select value={sample} onChange={(e) => choose(e.target.value)}>
                  <option value="none">Один недавний заказ</option>
                  {options(segments)}
                  <option value="both">От трёх заказов и перерыв более 30 дней</option>
                </select>
              </label>
              <p className="dim">
                {example?.segment
                  ? 'Назначение по сегменту'
                  : example?.days
                    ? 'Правило от ' + example.days + ' дн.'
                    : 'Основная иконка'}
              </p>
            </div>
          </Panel>
        </div>
      </div>
      <Panel title="Изображение для следующей сборки">
        <div className="panel-body icon-settings">
          <p>
            Новые изображения требуют обновления приложения. Здесь можно передать разработчику один макет.
            Новый файл заменит предыдущий.
          </p>
          <form
            id="artwork"
            ref={form}
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const file = e.currentTarget.querySelector('input')?.files?.[0];
              if (!file) return;
              if (file.size > 2097152) return toast('Максимальный размер файла 2 МБ');
              const reader = new FileReader();
              reader.onload = () => upload(String(reader.result).split(',')[1]);
              reader.readAsDataURL(file);
            }}
          >
            <label>
              PNG или JPEG · 1024 × 1024 · до 2 МБ
              <input required type="file" accept="image/png,image/jpeg" />
            </label>
            <button>Загрузить макет</button>
          </form>
          <div id="draft">
            {draft > 0 && (
              <>
                <a href={link} download="unagi.png">
                  <img alt="Скачать макет" width="100" src={link} />
                </a>{' '}
                <button type="button" onClick={() => upload(null)}>
                  Удалить макет
                </button>
              </>
            )}
          </div>
        </div>
      </Panel>
    </>
  );
}

interface Appearance {
  products: { name: string; priceMinor: number; image: string; id: string }[];
  selectedBrand: string;
  palettes: { name: string }[];
  theme: { published?: unknown; draft: Record<string, string>; history: unknown[]; version: number };
}
const colors = {
  background: 'Фон приложения',
  card: 'Фон карточек',
  text: 'Основной текст',
  muted: 'Вторичный текст',
  primary: 'Основные кнопки',
  onPrimary: 'Текст на кнопках',
  secondary: 'Акцентный фон',
  price: 'Цена',
};
export function Theme({
  user,
  overview,
  selectedBrand,
  theme,
  palettes,
  products,
  rub,
}: Context & Appearance) {
  const d = theme.draft;
  return (
    <>
      <Header
        user={user}
        title="Оформление приложения"
        description="Черновик можно проверить перед публикацией."
      >
        {!!theme.published && <Action action="compare-theme">Показать опубликованную</Action>}
        <Action action="publish-theme" primary>
          Опубликовать
        </Action>
      </Header>
      <div className="filter-row">
        <label className="field">
          <span>Бренд</span>
          <select name="brand" id="theme-brand" defaultValue={selectedBrand}>
            {overview.brands.map((b) => (
              <option value={b.id} key={b.id}>
                {b.data.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="theme-layout">
        <Panel
          title="Настройки бренда"
          action={<Pill kind="warn">{theme.version ? 'Версия ' + theme.version : 'Не опубликовано'}</Pill>}
        >
          <form id="theme-form">
            <div className="panel-body">
              <h3>Цветовые профили</h3>
              <div className="palette-grid">
                {palettes.map((p, i) => (
                  <button type="button" key={i} className="palette-btn" data-action="palette" data-id={i}>
                    <span />
                    {p.name}
                  </button>
                ))}
              </div>
              <p className="sub">
                Выберите профиль или измените любой цвет вручную. Нажмите «Опубликовать», чтобы обновить
                приложение.
              </p>
            </div>
            <div className="panel-body form-grid">
              {Object.entries(colors).map(([k, t]) => (
                <label key={k} className="field">
                  <span>{t}</span>
                  <div className="color-pair">
                    <input type="color" name={k} defaultValue={d[k]} />
                    <input
                      type="text"
                      data-hex={k}
                      aria-label={t + ' HEX'}
                      defaultValue={d[k]}
                      maxLength={7}
                      pattern="#[a-fA-F0-9]{6}"
                      required
                    />
                  </div>
                </label>
              ))}
              <label className="field">
                <span>Скругление карточек, px</span>
                <input type="number" name="radius" defaultValue={d.radius} min="0" max="32" required />
              </label>
              <label className="field">
                <span>Расположение</span>
                <select name="layout" defaultValue={d.layout}>
                  <option value="grid">Сетка</option>
                  <option value="list">Список</option>
                </select>
              </label>
              <label className="field">
                <span>Заголовок</span>
                <input name="headline" defaultValue={d.headline} maxLength={100} />
              </label>
              <label className="field">
                <span>Логотип: HTTPS URL</span>
                <input type="url" name="logo" defaultValue={d.logo} />
              </label>
              <label className="field">
                <span>Обложка: HTTPS URL</span>
                <input type="url" name="cover" defaultValue={d.cover} />
              </label>
            </div>
            <div className="panel-body">
              <div className="actions">
                <button className="btn primary" type="submit">
                  Сохранить черновик
                </button>
                {theme.history.length > 1 && (
                  <Action action="restore-theme">Вернуть предыдущую версию</Action>
                )}
              </div>
            </div>
          </form>
        </Panel>
        <div>
          <div className="phone" id="phone-preview">
            <div className="phone-status">9:41　　● ▰</div>
            <div className="phone-logo">{overview.brands.find((b) => b.id === selectedBrand)?.data.name}</div>
            <div className="phone-hero" id="preview-headline">
              {d.headline}
            </div>
            <h3>Что попробуем?</h3>
            <div className="section-space phone-grid">
              {products.map((item) => (
                <div key={item.id} className="phone-product">
                  <img className="dish-photo" src={item.image} alt="" />
                  {item.name}
                  <div className="phone-price">{rub(item.priceMinor)}</div>
                  <div className="phone-button">В корзину</div>
                </div>
              ))}
            </div>
          </div>
          <p className="report-note">
            {products.length
              ? 'Пример на блюдах из опубликованного меню'
              : 'Нет доступных фотографий из меню'}
          </p>
        </div>
      </div>
    </>
  );
}
