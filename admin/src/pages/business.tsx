import { Action, Header, Notice, Panel, Table, Pill, Empty, type Context } from '../ui';

interface Tenant {
  id: string;
  name: string;
  email: string;
  accepting_orders: boolean;
}
interface Invite {
  id: string;
  email: string;
  expires_at: string;
  consumed_at?: string;
  revoked_at?: string;
}
interface Staff {
  id: string;
  name: string;
  email: string;
  active: boolean;
  role: string;
}
interface Seller {
  id: string;
  data: { name: string; inn: string; address: string };
}
interface Promo {
  id: string;
  data: { name: string; code: string; brandId: string };
}
interface Request {
  createdAt: string;
  name: string;
  phone: string;
  comment: string;
}
interface Entry {
  created_at: string;
  action: string;
  target: string;
  actor: string;
}
interface Mail {
  created_at: string;
  recipient: string;
  subject: string;
  status: string;
}
interface Plan {
  data: {
    effectiveFrom: string;
    type: string;
    monthly: number;
    commissionBps: number;
    implementation: number;
  };
}
interface Bill {
  id: string;
  period: string;
  amount: number;
  due_at: string;
  status: string;
}
export type BusinessPage =
  | { page: 'security' | 'brands' | 'integrations' | 'catalog' }
  | { page: 'tenants'; rows: Tenant[] }
  | { page: 'invitations'; rows: Invite[] }
  | { page: 'team'; rows: Staff[] }
  | { page: 'legalEntity'; rows: Seller[] }
  | { page: 'loyalty'; rows: Promo[] }
  | { page: 'deletionRequests'; rows: Request[] }
  | { page: 'audit'; rows: Entry[] }
  | { page: 'mail'; rows: Mail[] }
  | { page: 'billing'; rows: Bill[]; plans: Plan[] };

export function Business(props: Context & BusinessPage) {
  const { user, overview, date, label, rub } = props;
  const platform = user.role === 'platform';
  const brandName = (id: string) => overview.brands.find((b) => b.id === id)?.data.name || id;
  switch (props.page) {
    case 'security':
      return (
        <>
          <Header user={user} title="Безопасность" description="Защита доступа к кабинету." />
          <Panel title="Ваша сессия">
            <div className="panel-body">
              <p>
                {user.email} · {label(user.role)}
              </p>
              <p className="sub">Сессия действует до 8 часов. Cookie недоступна JavaScript.</p>
              <div className="section-space">
                <Action action="logout">Выйти</Action>
              </div>
            </div>
          </Panel>
        </>
      );
    case 'tenants':
      return (
        <>
          <Header
            user={user}
            title="Бизнесы"
            description="Раздельные приложения, бренды и данные заказчиков."
          >
            <Action action="new-tenant" primary>
              + Добавить бизнес
            </Action>
          </Header>
          <Panel title="Клиенты платформы">
            <Table
              headers={['Бизнес', 'Почта для счетов', 'Приём заказов', 'Действия']}
              rows={props.rows.map((t) => [
                t.name,
                t.email,
                <Pill kind={t.accepting_orders ? '' : 'bad'}>
                  {t.accepting_orders ? 'Включён' : 'Остановлен'}
                </Pill>,
                <Action action="restrictions" data-id={t.id}>
                  Ограничения
                </Action>,
              ])}
            />
          </Panel>
        </>
      );
    case 'invitations':
      return (
        <>
          <Header
            user={user}
            title="Приглашения владельцев"
            description="Ссылка показывается один раз. Передайте её клиенту лично."
          >
            <Action action="new-invitation" primary>
              + Приглашение
            </Action>
          </Header>
          <Panel title="Приглашения">
            <Table
              headers={['Почта', 'Действует до', 'Состояние', '']}
              rows={props.rows.map((i) => [
                i.email,
                date(i.expires_at),
                i.consumed_at
                  ? 'Принято'
                  : i.revoked_at
                    ? 'Отозвано'
                    : new Date(i.expires_at) <= new Date()
                      ? 'Истекло'
                      : 'Ожидает',
                !i.consumed_at && !i.revoked_at && (
                  <Action action="revoke-invitation" data-id={i.id}>
                    Отозвать
                  </Action>
                ),
              ])}
            />
          </Panel>
        </>
      );
    case 'team':
      return (
        <>
          <Header user={user} title="Команда" description="Доступ сотрудников ограничен вашим бизнесом.">
            <Action action="new-user" primary>
              + Сотрудник
            </Action>
          </Header>
          <Panel title="Пользователи">
            <Table
              headers={['Имя', 'Почта', 'Роль', 'Состояние', '']}
              rows={props.rows.map((u) => [
                u.name,
                u.email,
                label(u.role),
                <Pill kind={u.active ? '' : 'warn'}>{u.active ? 'Активен' : 'Отключён'}</Pill>,
                u.id === user.id ? (
                  'Вы'
                ) : u.role === 'owner' && !platform ? (
                  ''
                ) : (
                  <Action action="user-active" data-id={u.id} data-active={String(!u.active)}>
                    {u.active ? 'Отключить' : 'Включить'}
                  </Action>
                ),
              ])}
            />
          </Panel>
        </>
      );
    case 'deletionRequests':
      return (
        <>
          <Header user={user} title="Запросы на удаление аккаунтов" description="Заявки покупателей UNAGI.">
            <Action action="refresh">Обновить</Action>
          </Header>
          <Notice title="Проверьте владельца номера" warn>
            Заявка не удаляет данные автоматически. Перед удалением подтвердите номер заявителя и проверьте,
            какие данные требуется сохранить по обязательным основаниям.
          </Notice>
          <Panel title="Заявки">
            <Table
              headers={['Дата', 'Имя', 'Телефон', 'Комментарий', 'Статус']}
              rows={props.rows.map((r) => [
                date(r.createdAt),
                r.name || 'Не указано',
                r.phone,
                r.comment || '—',
                <Pill kind="warn">Ожидает проверки</Pill>,
              ])}
            >
              <Empty title="Заявок пока нет">После отправки формы запрос появится здесь</Empty>
            </Table>
          </Panel>
        </>
      );
    case 'legalEntity':
      return (
        <>
          <Header user={user} title="Продавцы" description="Юридические лица и ИП вашего бизнеса.">
            <Action action="create" data-kind="legalEntity" primary>
              + Продавец
            </Action>
          </Header>
          <Notice title="Реквизиты не подключают банк">
            Владелец может настроить терминал в разделе «Интеграции».
          </Notice>
          <Panel title="Продавцы">
            <Table
              headers={['Название', 'ИНН', 'Адрес', '']}
              rows={props.rows.map((r) => [
                r.data.name,
                r.data.inn,
                r.data.address,
                <Action action="edit" data-kind="legalEntity" data-id={r.id}>
                  Изменить
                </Action>,
              ])}
            />
          </Panel>
        </>
      );
    case 'catalog':
      return (
        <>
          <Header
            user={user}
            title="Публикация меню"
            description="Снимок → предпросмотр → публикация в приложении и на сайте."
          />
          <Notice title="Публикация витрины">
            Цены и фотографии из iiko. Перед отправкой заказа сервер проверяет стоимость и доступность.
          </Notice>
          <Panel title="Бренды">
            <Table
              headers={['Бренд', 'Действие']}
              rows={overview.brands.map((b) => [
                b.data.name,
                [
                  ['preview-catalog', 'Предпросмотр и публикация'],
                  ['menu-parents', 'Родительские категории'],
                  ['cover-video', 'Видео первого экрана'],
                  ['menu-videos', 'Блюда и видео'],
                  ['check-menu-item', 'Проверить цену и наличие'],
                ].map(([key, title]) => (
                  <Action key={key} action={key} data-id={b.id}>
                    {title}
                  </Action>
                )),
              ])}
            />
          </Panel>
        </>
      );
    case 'brands':
      return (
        <>
          <Header
            user={user}
            title="Бренды и точки"
            description="У каждого бренда своё меню iiko и оформление."
          >
            <Action action="create" data-kind="brand" primary>
              + Бренд
            </Action>
            <Action action="create" data-kind="branch">
              + Точка
            </Action>
          </Header>
          <div className="cards">
            {overview.brands.map(({ id, data: b }) => (
              <article key={id} className="brand-card">
                <div className="brand-cover">
                  <span>
                    <Pill kind={b.active ? '' : 'warn'}>{b.active ? 'Включён' : 'Выключен'}</Pill>
                  </span>
                  <span className="brand-mark">{b.name.slice(0, 2)}.</span>
                </div>
                <div className="brand-info">
                  <h2>{b.name}</h2>
                  <p className="sub">
                    {platform || user.role === 'owner'
                      ? b.menuId
                        ? 'Меню iiko: ' + b.menuId
                        : 'Внешнее меню не подключено'
                      : 'Меню и цены синхронизирует оператор платформы'}
                  </p>
                  <div className="actions">
                    <Action action="edit" data-kind="brand" data-id={id}>
                      Настроить
                    </Action>
                    <Action action="brand-theme" data-id={id}>
                      Оформление
                    </Action>
                    <Action action="delivery-zones" data-id={id}>
                      Зоны доставки
                    </Action>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="section-space">
            <Panel title="Заведения">
              <Table
                headers={['Название', 'Бренд', 'Получение', 'Адрес', '']}
                rows={overview.branches.map(({ id, data: b }) => [
                  b.name,
                  brandName(b.brandId),
                  Object.entries(b.modes)
                    .filter(([, v]) => v)
                    .map(([k]) => label(k))
                    .join(', '),
                  b.address || 'Не указан',
                  <Action action="edit" data-kind="branch" data-id={id}>
                    Изменить
                  </Action>,
                ])}
              />
            </Panel>
          </div>
        </>
      );
    case 'loyalty':
      return (
        <>
          <Header user={user} title="Лояльность" description="Баланс, начисления и списания — в iikoCard.">
            <Action action="create" data-kind="promo" primary>
              + Промокод
            </Action>
          </Header>
          <Notice title="Промокоды iikoCard" warn>
            Лимиты сохраняются в настройках бренда. Для применения промокодов требуется подтверждённая
            интеграция с iikoCard.
          </Notice>
          <Panel title="Лимиты применения бонусов">
            <Table
              headers={['Бренд', 'Лимит на заказ', '']}
              rows={overview.brands.map((b) => [
                b.data.name,
                b.data.bonusLimit + (b.data.bonusLimitType === 'percent' ? ' %' : ' бонусов'),
                <Action action="edit" data-kind="brand" data-id={b.id}>
                  Изменить
                </Action>,
              ])}
            />
          </Panel>
          <Panel title="Промокоды">
            <Table
              headers={['Код', 'Название', 'Бренд', '']}
              rows={props.rows.map((r) => [
                r.data.code,
                r.data.name,
                brandName(r.data.brandId),
                <Action action="edit" data-kind="promo" data-id={r.id}>
                  Настроить
                </Action>,
              ])}
            >
              <Empty title="Промокоды ещё не добавлены">Настройте соответствие акции iikoCard</Empty>
            </Table>
          </Panel>
        </>
      );
    case 'billing':
      return (
        <>
          <Header
            user={user}
            title="Тариф и счета"
            description="История условий обслуживания и оплаты платформы."
          >
            {platform && (
              <>
                <Action action="create" data-kind="tariff">
                  + Тариф
                </Action>
                <Action action="new-invoice" primary>
                  + Счёт
                </Action>
              </>
            )}
          </Header>
          <Notice title="Просрочка не отключает приложение">
            Напоминания отправляются владельцу. Ограничения может включить только оператор платформы вручную.
          </Notice>
          <Panel title="Тарифы">
            <Table
              headers={['С даты', 'Модель', 'Стоимость', 'Внедрение']}
              rows={props.plans.map(({ data: p }) => [
                p.effectiveFrom,
                p.type === 'subscription' ? 'Подписка' : 'Процент с заказов',
                p.type === 'subscription' ? rub(p.monthly) : p.commissionBps / 100 + ' %',
                rub(p.implementation),
              ])}
            >
              <Empty title="Тариф пока не назначен">Его назначит оператор платформы</Empty>
            </Table>
          </Panel>
          <Panel title="Счета">
            <Table
              headers={['Период', 'Сумма', 'Срок', 'Статус', '']}
              rows={props.rows.map((i) => [
                i.period,
                rub(i.amount),
                date(i.due_at),
                <Pill kind={i.status === 'unpaid' ? 'warn' : ''}>{label(i.status)}</Pill>,
                platform && i.status === 'unpaid' && (
                  <Action action="invoice-paid" data-id={i.id}>
                    Отметить оплату
                  </Action>
                ),
              ])}
            >
              <Empty title="Счетов пока нет">После назначения тарифа оператор может сформировать счёт</Empty>
            </Table>
          </Panel>
        </>
      );
    case 'integrations':
      return (
        <>
          <Header
            user={user}
            title="Интеграции"
            description="Доступы хранятся на сервере в зашифрованном виде."
          />
          <Notice title="Подключение и проверка — отдельные этапы">
            Наличие ключа ещё не означает готовность реальных заказов, чеков, возвратов или списания бонусов.
          </Notice>
          <div className="cards">
            {overview.brands.map(({ id, data }) => (
              <article key={id} className="brand-card">
                <div className="brand-info">
                  <h2>{data.name}</h2>
                  <p className="sub">
                    iiko:{' '}
                    {overview.integrations.some((i) => i.id === 'iiko_' + id) ? 'ключ сохранён' : 'нет ключа'}
                    <br />
                    Т-Банк:{' '}
                    {overview.integrations.some((i) => i.id === 'tbank_' + id)
                      ? 'доступ сохранён'
                      : 'нет доступа'}
                  </p>
                  <div className="actions">
                    <Action action="credentials" data-provider="iiko" data-id={id}>
                      Ключ iiko
                    </Action>
                    <Action action="credentials" data-provider="tbank" data-id={id}>
                      Настроить Т-Банк
                    </Action>
                    <Action action="check-iiko" data-id={id}>
                      Проверить iiko
                    </Action>
                    <Action action="menu-preview" data-id={id}>
                      Снимок меню
                    </Action>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div id="messengers" />
        </>
      );
    case 'audit':
      return (
        <>
          <Header
            user={user}
            title="Журнал действий"
            description="Кто и когда менял настройки или обрабатывал заказы."
          />
          <Panel title="Последние 200 событий">
            <Table
              headers={['Время', 'Действие', 'Объект', 'Сотрудник']}
              rows={props.rows.map((e) => [
                date(e.created_at),
                <span className="log-line">{e.action}</span>,
                e.target,
                e.actor.slice(0, 8),
              ])}
            >
              <Empty title="Событий пока нет">Операции будут записываться автоматически</Empty>
            </Table>
          </Panel>
        </>
      );
    case 'mail':
      return (
        <>
          <Header
            user={user}
            title="Почтовые уведомления"
            description="Письма об оплате и результаты отправки."
          >
            <Action action="queue-mail" primary>
              Сформировать напоминания
            </Action>
          </Header>
          <Notice title="Настройка SMTP">
            Для отправки требуются адрес отправителя и доступ к почтовому сервису.
          </Notice>
          <Panel title="Очередь">
            <Table
              headers={['Дата', 'Получатель', 'Тема', 'Статус']}
              rows={props.rows.map((m) => [
                date(m.created_at),
                m.recipient,
                m.subject,
                <Pill kind={m.status === 'unknown' ? 'bad' : 'warn'}>{label(m.status)}</Pill>,
              ])}
            >
              <Empty title="Очередь пуста">
                Напоминания создаются по неоплаченным счетам после срока оплаты
              </Empty>
            </Table>
          </Panel>
        </>
      );
  }
}
