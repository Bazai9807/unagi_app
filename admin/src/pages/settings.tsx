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
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (body.due) body.due = new Date(body.due).toISOString();
    else delete body.due;
    if (
      !busy &&
      data.enabled &&
      confirm('Подтвердить рассылку для группы «' + audiences[body.audience] + '»?')
    )
      void send(path, body);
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
      <Panel title="Новая рассылка">
        <form id="pushForm" onSubmit={submit}>
          <label>
            Заголовок
            <input required name="title" maxLength={80} />
          </label>
          <label>
            Сообщение
            <textarea required name="body" maxLength={250} />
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
            Создать рассылку
          </button>
        </form>
      </Panel>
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
                onClick={() => send(path + '/' + j.id + '/cancel', {})}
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
          <form id="icon-settings" onSubmit={submit}>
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
  selectedBrand: string;
  palettes: { name: string }[];
  theme: { draft: Record<string, string>; history: unknown[]; version: number };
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
export function Theme({ user, overview, selectedBrand, theme, palettes }: Context & Appearance) {
  const d = theme.draft;
  return (
    <>
      <Header
        user={user}
        title="Оформление приложения"
        description="Черновик можно проверить перед публикацией."
      >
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
              {[
                ['🍣', 'Филадельфия', '590 ₽'],
                ['🍱', 'Вечер вдвоём', '1 490 ₽'],
              ].map(([img, title, price]) => (
                <div key={title} className="phone-product">
                  <div className="phone-art">{img}</div>
                  {title}
                  <div className="phone-price">{price}</div>
                  <div className="phone-button">В корзину</div>
                </div>
              ))}
            </div>
          </div>
          <p className="report-note">Условный предпросмотр, не реальные цены бренда.</p>
        </div>
      </div>
    </>
  );
}
