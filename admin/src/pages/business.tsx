import { confirmAction } from '../confirm';
import { useState } from 'react';
import { Gift, Store, Landmark, Utensils, ShieldCheck, Monitor, Mail, ClipboardList } from 'lucide-react';
import { Directory, Pair, Portrait } from './directory';
import { Catalog } from './catalog';
import type { API } from '../ui';
type Changes = Record<string, [unknown, unknown]>;
const fields: Record<string, string> = {
  role: 'Роль',
  name: 'Название',
  active: 'Активность',
  acceptingOrders: 'Приём заказов',
  opening: 'Открытие',
  closing: 'Закрытие',
  bonusLimit: 'Лимит бонусов',
  bonusLimitType: 'Тип лимита',
  pickupMinutes: 'Самовывоз, мин',
  enabled: 'Включено',
};
const show = (x: unknown) => (x === true ? 'Да' : x === false ? 'Нет' : String(x ?? '—'));
function Permissions({ role }: { role: string }) {
  return (
    <>
      {[
        ['Заказы', true],
        ['Аналитика', role !== 'operator'],
        ['Рассылки', ['manager', 'owner'].includes(role)],
        ['Счета и интеграции', role === 'owner'],
      ].map(([k, v]) => (
        <Pair key={String(k)} title={String(k)}>
          {v ? 'Доступно' : 'Нет доступа'}
        </Pair>
      ))}
    </>
  );
}
function Review({ id, status, api, tenant }: { id: string; status: string; api: API; tenant: string }) {
  const [step, set] = useState(status),
    [busy, wait] = useState(false),
    [owner, verify] = useState(false),
    [retention, review] = useState(false);
  async function save() {
    if (busy) return;
    const next = step === 'new' ? 'review' : 'verified';
    if (
      next === 'verified' &&
      (!owner ||
        !retention ||
        !(await confirmAction('Завершить проверку?', 'Данные останутся на месте.', 'Завершить')))
    )
      return;
    wait(true);
    try {
      await api(
        '/admin/' + encodeURIComponent(tenant) + '/account-deletion-requests/' + encodeURIComponent(id),
        { method: 'PATCH', body: { status: next, owner, retention } }
      );
      set(next);
      location.reload();
    } catch (e) {
      await confirmAction('Не удалось сохранить', e instanceof Error ? e.message : 'Ошибка сохранения');
      wait(false);
    }
  }
  return (
    <>
      <Notice title="Проверка заявки" warn>
        Операция не удаляет аккаунт автоматически.
      </Notice>
      {step === 'review' && (
        <>
          <label className="tick">
            <input type="checkbox" checked={owner} onChange={(e) => verify(e.target.checked)} />
            Владелец номера подтверждён
          </label>
          <label className="tick">
            <input type="checkbox" checked={retention} onChange={(e) => review(e.target.checked)} />
            Проверено, какие данные нужно сохранить
          </label>
        </>
      )}
      {step === 'verified' ? (
        <p>Проверено. Требуется отдельная обработка удаления.</p>
      ) : (
        <button
          className="btn primary"
          disabled={busy || (step === 'review' && (!owner || !retention))}
          onClick={save}
        >
          {step === 'new' ? 'Взять в работу' : 'Подтвердить проверку'}
        </button>
      )}
    </>
  );
}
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
  data: { name: string; inn: string; address: string; active: boolean };
}
interface Promo {
  id: string;
  data: { name: string; code: string; brandId: string; active: boolean; iikoActionId?: string };
}
interface Request {
  id: string;
  status: string;
  createdAt: string;
  name: string;
  phone: string;
  comment: string;
}
interface Entry {
  actor_name?: string;
  changes?: Changes;
  details?: { changes?: Changes };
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
  | { page: 'security'; rows: { created_at: string; device?: string; browser?: string }[] }
  | { page: 'brands' | 'integrations' | 'catalog' }
  | { page: 'tenants'; rows: Tenant[] }
  | { page: 'invitations'; rows: Invite[] }
  | { page: 'team'; rows: Staff[] }
  | { page: 'legalEntity'; rows: Seller[] }
  | { page: 'loyalty'; rows: Promo[] }
  | { page: 'deletionRequests'; rows: Request[] }
  | { page: 'audit'; rows: Entry[] }
  | { page: 'mail'; rows: Mail[] }
  | { page: 'billing'; rows: Bill[]; plans: Plan[] };

export function Business(props: Context & BusinessPage & { api: API; tenant: string }) {
  const { user, overview, date, label, rub } = props;
  const platform = user.role === 'platform';
  const brandName = (id: string) => overview.brands.find((b) => b.id === id)?.data.name || id;
  switch (props.page) {
    case 'security':
      return (
        <>
          <Header user={user} title="Безопасность" />
          <div className="two-up">
            <Panel title="Текущий сеанс" action={<Pill>Активен</Pill>}>
              <div className="panel-body">
                <Portrait name={user.name} sub={user.email} />
                <Pair title="Роль">{label(user.role)}</Pair>
                <Pair title="Срок сеанса">До 8 часов</Pair>
                <button className="btn" data-action="logout">
                  Выйти на этом устройстве
                </button>
              </div>
            </Panel>
            <Panel title="Защита доступа" action={<ShieldCheck />}>
              <div className="panel-body">
                <p>
                  Используйте личную учётную запись для каждого сотрудника. На общем компьютере выходите из
                  кабинета после смены.
                </p>
                <div className="actions">
                  {(platform || user.role === 'owner') && (
                    <Action action="nav" data-page="team">
                      Проверить роли
                    </Action>
                  )}
                  {(platform || ['manager', 'owner'].includes(user.role)) && (
                    <Action action="nav" data-page="audit">
                      Журнал действий
                    </Action>
                  )}
                </div>
              </div>
            </Panel>
          </div>
          <Panel title="Последние входы в ваш аккаунт">
            <Table
              headers={['Когда', 'Устройство', 'Браузер']}
              rows={props.rows.map((r) => [
                date(r.created_at),
                r.device || 'Нет данных',
                r.browser || 'Нет данных',
              ])}
            >
              <Empty title="История пуста">Здесь появятся следующие входы</Empty>
            </Table>
          </Panel>
        </>
      );
    case 'tenants':
      return (
        <>
          <Header user={user} title="Бизнесы">
            <Action action="new-tenant" primary>
              + Добавить бизнес
            </Action>
          </Header>
          <Directory
            title="Клиенты платформы"
            placeholder="Название бизнеса или почта"
            filter="Приём заказов"
            list={props.rows.map((t) => ({
              key: t.id,
              title: t.name,
              subtitle: t.email,
              category: t.accepting_orders ? 'Принимают заказы' : 'Приём остановлен',
              status: (
                <Pill kind={t.accepting_orders ? '' : 'warn'}>
                  {t.accepting_orders ? 'Включён' : 'Остановлен'}
                </Pill>
              ),
              body: (
                <>
                  <Pair title="Почта для счетов">{t.email}</Pair>
                  <Pair title="Приём заказов">{t.accepting_orders ? 'Включён' : 'Остановлен'}</Pair>
                </>
              ),
              actions: (
                <>
                  <Action action="switch-business" data-id={t.id} primary>
                    Открыть кабинет
                  </Action>
                  <Action action="restrictions" data-id={t.id}>
                    Ограничения
                  </Action>
                </>
              ),
            }))}
          />
        </>
      );
    case 'invitations':
      return (
        <>
          <Header
            user={user}
            title="Приглашения владельцев"
            description="Ссылка показывается один раз. Передайте её владельцу лично."
          >
            <Action action="new-invitation" primary>
              + Пригласить владельца
            </Action>
          </Header>
          <Directory
            title="Приглашения"
            tabs
            placeholder="Поиск по почте"
            list={props.rows.map((i) => {
              const state = i.consumed_at
                ? 'Принято'
                : i.revoked_at
                  ? 'Отозвано'
                  : new Date(i.expires_at) <= new Date()
                    ? 'Истекло'
                    : 'Ожидает';
              return {
                key: i.id,
                title: i.email,
                subtitle: 'До ' + date(i.expires_at),
                category: state,
                status: <Pill kind={state === 'Принято' ? '' : 'warn'}>{state}</Pill>,
                body: (
                  <>
                    <Pair title="Действует до">{date(i.expires_at)}</Pair>
                    {i.consumed_at && <Pair title="Принято">{date(i.consumed_at)}</Pair>}
                    {i.revoked_at && <Pair title="Отозвано">{date(i.revoked_at)}</Pair>}
                  </>
                ),
                actions: state === 'Ожидает' && (
                  <Action action="revoke-invitation" data-id={i.id}>
                    Отозвать приглашение
                  </Action>
                ),
              };
            })}
          />
        </>
      );
    case 'team':
      return (
        <>
          <Header user={user} title="Сотрудники">
            <Action action="new-user" primary>
              + Сотрудник
            </Action>
          </Header>
          <Directory
            title="Команда"
            filter="Все роли"
            placeholder="Имя или почта сотрудника"
            list={props.rows.map((u) => ({
              key: u.id,
              title: u.name,
              subtitle: u.email,
              category: label(u.role),
              extra: label(u.role),
              status: <Pill kind={u.active ? '' : 'warn'}>{u.active ? 'Активен' : 'Отключён'}</Pill>,
              body: (
                <>
                  <Pair title="Почта">{u.email}</Pair>
                  <Pair title="Роль">{label(u.role)}</Pair>
                  <h3>Права роли</h3>
                  <Permissions role={u.role} />
                </>
              ),
              actions:
                u.id === user.id ? (
                  'Это ваш аккаунт'
                ) : (
                  <>
                    {u.role !== 'owner' && (
                      <Action action="staff-role" data-id={u.id} data-role={u.role} primary>
                        Изменить роль
                      </Action>
                    )}
                    {(u.role !== 'owner' || platform) && (
                      <Action action="user-active" data-id={u.id} data-active={String(!u.active)}>
                        {u.active ? 'Отключить' : 'Включить'}
                      </Action>
                    )}
                  </>
                ),
            }))}
          />
        </>
      );
    case 'deletionRequests':
      return (
        <>
          <Header user={user} title="Удаление аккаунтов">
            <Action action="refresh">Обновить</Action>
          </Header>
          <Directory
            title="Заявки"
            empty="Заявок пока нет"
            tabs
            placeholder="Имя или телефон"
            list={props.rows.map((r) => {
              const status =
                r.status === 'verified' ? 'Проверено' : r.status === 'review' ? 'В работе' : 'К проверке';
              return {
                key: r.id,
                title: r.name || 'Имя не указано',
                subtitle: r.phone,
                extra: date(r.createdAt),
                category: status,
                status: <Pill kind="warn">{status}</Pill>,
                body: (
                  <>
                    <Pair title="Телефон">{r.phone}</Pair>
                    <Pair title="Получено">{date(r.createdAt)}</Pair>
                    <p>{r.comment || 'Без комментария'}</p>
                    <Review {...r} api={props.api} tenant={props.tenant} />
                  </>
                ),
              };
            })}
          />
        </>
      );
    case 'legalEntity':
      return (
        <>
          <Header user={user} title="Продавцы">
            <Action action="create" data-kind="legalEntity" primary>
              + Продавец
            </Action>
          </Header>
          <Directory
            title="Реквизиты"
            placeholder="Название, ИНН или адрес"
            list={props.rows.map((r) => {
              const points = overview.branches.filter((x) => x.data.legalEntityId === r.id);
              return {
                key: r.id,
                title: r.data.name,
                subtitle: 'ИНН ' + r.data.inn,
                keywords: r.data.address,
                extra: 'Точек · ' + points.length,
                status: (
                  <Pill kind={r.data.active ? '' : 'warn'}>{r.data.active ? 'Активен' : 'Отключён'}</Pill>
                ),
                body: (
                  <>
                    <Pair title="ИНН">{r.data.inn}</Pair>
                    <Pair title="Адрес">{r.data.address}</Pair>
                    <h3>Точки продавца</h3>
                    {points.map((p) => (
                      <Pair key={p.id} title={brandName(p.data.brandId)}>
                        {p.data.name}
                      </Pair>
                    ))}
                    {!points.length && <p>Нет привязанных точек</p>}
                  </>
                ),
                actions: (
                  <>
                    <Action action="edit" data-kind="legalEntity" data-id={r.id} primary>
                      Изменить реквизиты
                    </Action>
                    {(platform || user.role === 'owner') && (
                      <Action action="nav" data-page="integrations">
                        Интеграции
                      </Action>
                    )}
                  </>
                ),
              };
            })}
          />
        </>
      );
    case 'catalog':
      return <Catalog {...props} />;
    case 'brands':
      return (
        <>
          <Header user={user} title="Бренды и точки">
            <Action action="create" data-kind="brand">
              + Бренд
            </Action>
            <Action action="create" data-kind="branch" primary>
              + Точка
            </Action>
          </Header>
          <Directory
            title="Заведения"
            placeholder="Название или адрес"
            filter="Все бренды"
            list={overview.branches.map(({ id, data: t }) => {
              const active =
                t.active &&
                t.acceptingOrders !== false &&
                overview.brands.some((x) => x.id === t.brandId && x.data.active) &&
                overview.capabilities.orders === 'live';
              const modes = Object.keys(t.modes)
                .filter((m) => t.modes[m])
                .map(label)
                .join(' · ');
              return {
                key: id,
                title: t.name,
                category: brandName(t.brandId),
                subtitle: t.address || brandName(t.brandId),
                extra: modes,
                image: <Store />,
                status: (
                  <Pill kind={active ? '' : 'warn'}>{active ? 'Приём включён' : 'Приём выключен'}</Pill>
                ),
                body: (
                  <>
                    <Pair title="Бренд">{brandName(t.brandId)}</Pair>
                    <Pair title="Адрес">{t.address || 'Не указан'}</Pair>
                    <Pair title="Часы работы">
                      {t.opening && t.closing ? t.opening + ' – ' + t.closing : '—'}
                    </Pair>
                    <Pair title="Получение">{modes || '—'}</Pair>
                    {t.modes.pickup && t.pickupMinutes && (
                      <Pair title="Самовывоз">{t.pickupMinutes} мин</Pair>
                    )}
                    {t.modes.delivery && t.minimum != null && <Pair title="Минимум">{rub(t.minimum)}</Pair>}
                  </>
                ),
                actions: (
                  <>
                    <Action action="edit" data-kind="branch" data-id={id} primary>
                      Изменить точку
                    </Action>
                    <Action action="point-payments" data-branch={id}>
                      Способы оплаты
                    </Action>
                    <Action action="delivery-zones" data-id={t.brandId}>
                      Зоны доставки
                    </Action>
                  </>
                ),
              };
            })}
          />
          <Panel title="Бренды">
            <Table
              headers={['Название', 'Меню iiko', 'Действия']}
              rows={overview.brands.map(({ id, data: x }) => [
                <Portrait name={x.name} sub={x.active ? 'Включён' : 'Выключен'} />,
                platform || user.role === 'owner' ? x.menuId || 'Не подключено' : 'Управляет владелец',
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
                </div>,
              ])}
            />
          </Panel>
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
          {overview.brands.map(({ id, data: t }) => (
            <div className="two-up" key={id}>
              <div className="bonus-card">
                <strong>{t.name}</strong>
                <Gift size={36} />
                <div>
                  {props.tenant === 'unagi' ? (
                    <>
                      <b>3 %</b> Начисление за заказ · Sellkit
                    </>
                  ) : (
                    <b>iikoCard</b>
                  )}
                </div>
                <span>Бонусная карта</span>
              </div>
              <Panel
                title="Списание бонусов"
                action={
                  <Action action="edit" data-kind="brand" data-id={id}>
                    Изменить
                  </Action>
                }
              >
                <div className="panel-body">
                  <Pair title="Лимит на заказ">
                    {t.bonusLimit}
                    {t.bonusLimitType === 'percent' ? ' %' : ' бонусов'}
                  </Pair>
                  {t.bonusLimitType === 'percent' && (
                    <>
                      <progress max="100" value={t.bonusLimit} />
                      <Pair title="Пример для заказа на 2 000 ₽">До {20 * t.bonusLimit} бонусов</Pair>
                    </>
                  )}
                  <p className="dim">
                    Итог зависит от баланса и правил iikoCard. Для промокодов требуется подтверждённая
                    интеграция.
                  </p>
                </div>
              </Panel>
            </div>
          ))}
          <Panel title="Промокоды">
            <Table
              headers={['Код', 'Название', 'Бренд', 'Статус', '']}
              rows={props.rows.map((r) => [
                r.data.code,
                r.data.name,
                brandName(r.data.brandId),
                <Pill kind={r.data.active ? '' : 'warn'}>{r.data.active ? 'Включён' : 'Выключен'}</Pill>,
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
      const plan = props.plans
          .map((t) => t.data)
          .filter(
            (t) => t.effectiveFrom <= new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
          )
          .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0],
        due = props.rows
          .filter((x) => x.status === 'unpaid')
          .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))[0];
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
          <div className="two-up">
            <Panel title="Текущий тариф">
              <div className="panel-body">
                {plan ? (
                  <>
                    <h2>
                      {plan.type === 'subscription'
                        ? rub(plan.monthly) + ' / месяц'
                        : plan.commissionBps / 100 + ' % с заказов'}
                    </h2>
                    <p>Действует с {plan.effectiveFrom}</p>
                  </>
                ) : (
                  <p>Пока не назначен</p>
                )}
              </div>
            </Panel>
            <Panel title="Ближайший платёж">
              <div className="panel-body">
                {due ? (
                  <>
                    <h2>{rub(due.amount)}</h2>
                    <Pair title={due.period}>До {date(due.due_at)}</Pair>
                  </>
                ) : (
                  <p>Нет неоплаченных счетов</p>
                )}
              </div>
            </Panel>
          </div>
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
            description="Сохранённые реквизиты ещё не подтверждают готовность к оплате, возвратам и списанию бонусов."
          />
          {overview.brands.map(({ id, data }) => {
            const has = (p: string) => overview.integrations.some((i) => i.id === p + '_' + id);
            return (
              <div key={id}>
                <h3>{data.name}</h3>
                <div className="two-up">
                  <Panel title="iiko" action={<Utensils />}>
                    <div className="panel-body">
                      <Pill kind="warn">{has('iiko') ? 'Ключ сохранён' : 'Нет ключа'}</Pill>
                      <p>Заказы, меню и цены</p>
                      <div className="actions">
                        <Action action="credentials" data-provider="iiko" data-id={id}>
                          Ключ iiko
                        </Action>
                        <Action action="check-iiko" data-id={id}>
                          Проверить iiko
                        </Action>
                        <Action action="menu-preview" data-id={id}>
                          Снимок меню
                        </Action>
                      </div>
                    </div>
                  </Panel>
                  <Panel title="Т-Банк" action={<Landmark />}>
                    <div className="panel-body">
                      <Pill kind="warn">{has('tbank') ? 'Доступ сохранён' : 'Нет доступа'}</Pill>
                      <p>Оплата картой и СБП. Состояние терминала проверяется отдельно.</p>
                      <Action action="credentials" data-provider="tbank" data-id={id}>
                        Настроить Т-Банк
                      </Action>
                    </div>
                  </Panel>
                  <Panel title="iikoCard" action={<Gift />}>
                    <div className="panel-body">
                      <p>Начисления и списания требуют проверки в iikoCard.</p>
                      <Action action="nav" data-page="loyalty">
                        Лояльность
                      </Action>
                    </div>
                  </Panel>
                  <Panel title="Вход по телефону" action={<ShieldCheck />}>
                    <div className="panel-body">
                      <p>
                        Звонок ·{' '}
                        {overview.capabilities.call === 'not_configured'
                          ? 'Не настроен'
                          : 'Требуется проверка'}
                      </p>
                      <a href="#messengers">Настройки мессенджеров ↓</a>
                    </div>
                  </Panel>
                </div>
              </div>
            );
          })}
          <div id="messengers" />
        </>
      );
    case 'audit':
      return (
        <>
          <Header user={user} title="Журнал действий" description="Последние 200 событий" />
          <Directory
            title="События"
            filter="Все действия"
            placeholder="Действие, объект или сотрудник"
            list={props.rows.map((r, i) => {
              const diff = Object.entries(r.changes || r.details?.changes || {}).filter(
                ([k, v]) => Object.hasOwn(fields, k) && Array.isArray(v)
              );
              const actor = r.actor_name || r.actor;
              const name: Record<string, string> = {
                'auth.login': 'Вход в кабинет',
                'menu.published': 'Публикация меню',
                'menu.snapshot': 'Снимок меню',
                'branch.updated': 'Изменение точки',
                'brand.updated': 'Изменение бренда',
                'promo.updated': 'Изменение промокода',
                'user.created': 'Добавление сотрудника',
                'user.role': 'Роль сотрудника',
                'user.active': 'Доступ сотрудника',
                'icons.changed': 'Смена иконок',
                'theme.published': 'Публикация темы',
                'accountDeletion.review': 'Заявка на удаление',
                'accountDeletion.verified': 'Заявка проверена',
              };
              return {
                key: String(i),
                title: name[r.action] || r.action,
                subtitle: date(r.created_at),
                category: name[r.action] || r.action,
                keywords: [actor, r.target, r.action].join(' '),
                extra: actor.slice(0, 22),
                image: <ClipboardList />,
                body: (
                  <>
                    <Pair title="Когда">{date(r.created_at)}</Pair>
                    <Pair title="Кто">{actor}</Pair>
                    <Pair title="Объект">{r.target}</Pair>
                    <Pair title="Событие">{r.action}</Pair>
                    {diff.map(([k, v]) => (
                      <div key={k}>
                        <h3>{fields[k]}</h3>
                        <div className="diff">
                          <div>
                            Было<strong>{label(show(v[0]))}</strong>
                          </div>
                          <div>
                            Стало<strong>{label(show(v[1]))}</strong>
                          </div>
                        </div>
                      </div>
                    ))}
                    {!diff.length && <p className="dim">Для этого события нет истории значений.</p>}
                  </>
                ),
              };
            })}
          />
        </>
      );
    case 'mail':
      return (
        <>
          <Header user={user} title="Письма" description="Напоминания об оплате отправляются через SMTP.">
            <Action action="queue-mail" primary>
              Сформировать напоминания
            </Action>
          </Header>
          {props.rows.some((r) => r.status === 'unknown') && (
            <Notice title="Есть письма с неизвестным результатом" warn>
              Проверьте доставку перед повторной отправкой.
            </Notice>
          )}
          <Directory
            tabs
            title="Очередь"
            placeholder="Получатель или тема"
            empty="Очередь пуста"
            list={props.rows.map((r, i) => ({
              key: String(i),
              title: r.subject,
              subtitle: r.recipient,
              category: label(r.status),
              extra: date(r.created_at),
              status: (
                <Pill kind={r.status === 'unknown' ? 'bad' : r.status === 'sent' ? '' : 'warn'}>
                  {label(r.status)}
                </Pill>
              ),
              image: <Mail />,
              body: (
                <>
                  <Pair title="Кому">{r.recipient}</Pair>
                  <Pair title="Создано">{date(r.created_at)}</Pair>
                  <Pair title="Результат">{label(r.status)}</Pair>
                </>
              ),
            }))}
          />
        </>
      );
  }
}
