export { confirmAction } from './confirm';
import type { ComponentType, ComponentProps } from 'react';
import { render, type Identity } from './ui';
import { Business } from './pages/business';
import { Dashboard, Reports } from './pages/reports';
import { Guests, Sync } from './pages/guests';
import { Icons, Push, Theme } from './pages/settings';

export { dispose, disposeDialog } from './ui';
export { filters, statuses, failure, results, details, orderTabs, orderAlerts } from './pages/orders';

function mount<P extends object>(Component: ComponentType<P>) {
  return (target: Element, props: P) => render(target, <Component {...props} />);
}
export const business = mount(Business),
  dashboard = mount(Dashboard),
  reports = mount(Reports);
export const push = mount(Push),
  icons = mount(Icons),
  theme = mount(Theme),
  sync = mount(Sync);
let revision = 0;
export function guests(target: Element, props: ComponentProps<typeof Guests>) {
  render(target, <Guests key={++revision} {...props} />);
}

import {
  ListFilter,
  RefreshCw,
  LayoutDashboard,
  Building2,
  MailPlus,
  Package,
  UserRoundMinus,
  Store,
  BriefcaseBusiness,
  BookOpen,
  Bell,
  Users,
  Gift,
  Settings,
  Palette,
  ChartNoAxesCombined,
  Motorbike,
  Contact,
  ReceiptText,
  Plug,
  ClipboardList,
  Mail,
  ShieldCheck,
  LogOut,
  type LucideIcon,
} from 'lucide-react';

const navIcons: Record<string, LucideIcon> = {
  segments: ListFilter,
  guestSync: RefreshCw,
  overview: LayoutDashboard,
  tenants: Building2,
  invitations: MailPlus,
  orders: Package,
  deletionRequests: UserRoundMinus,
  brands: Store,
  legalEntity: BriefcaseBusiness,
  catalog: BookOpen,
  push: Bell,
  guests: Users,
  loyalty: Gift,
  appSettings: Settings,
  appearance: Palette,
  reports: ChartNoAxesCombined,
  couriers: Motorbike,
  team: Contact,
  billing: ReceiptText,
  integrations: Plug,
  audit: ClipboardList,
  mail: Mail,
  security: ShieldCheck,
};
function NavIcon({ id }: { id: string }) {
  const Icon = navIcons[id];
  return Icon ? <Icon size={20} strokeWidth={1.75} aria-hidden="true" /> : null;
}
interface Shell {
  page: string;
  user: Identity;
  nav: [string, string][];
  tenant: string;
  tenants: { id: string; name: string }[];
  label: (s: string) => string;
  portalTitle: string;
}
export function shell(target: Element, { nav, page, tenant, tenants, user, label, portalTitle }: Shell) {
  const link = (key: string, name: string, icon = false) => (
    <button
      key={key}
      aria-current={page === key ? 'page' : undefined}
      className={'nav-link ' + (page === key ? 'active' : '')}
      data-action="nav"
      data-page={key}
    >
      {icon && <NavIcon id={key} />}
      {name}
      {key === 'orders' && <span className="nav-count" id="nav-active" hidden />}
    </button>
  );
  const platform = user.role === 'platform';
  render(
    target,
    <div className="shell">
      <aside className="sidebar">
        <div className="wordmark">
          <img src="/assets/unagi-logo.png" alt="UNAGI" />
        </div>

        <nav aria-label={portalTitle}>
          {nav.map(([key, title]) => (
            <div className={'nav-unit unit-' + key} key={key}>
              {link(key, title, true)}
            </div>
          ))}
        </nav>
        <div className="side-bottom">
          {platform && (
            <select
              id="tenant-select"
              className="tenant-select"
              aria-label="Выбрать бизнес"
              defaultValue={tenant}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <div className="identity">
            <span className="avatar">{(user.name || label(user.role)).slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{label(user.role)}</strong>
              <span>{user.name}</span>
            </div>
            <button
              className="logout"
              data-action="logout"
              title="Выйти из кабинета"
              aria-label="Выйти из кабинета"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main">
        <div id="import-warning" role="alert" />
        {!['overview', 'orders'].includes(page) && (
          <details className="alert-fold">
            <summary id="attention-toggle" hidden></summary>
            <div id="extra-alerts" />
          </details>
        )}
        <main
          className={'content ' + (page === 'orders' ? '' : 'studio studio-' + page)}
          id="content"
          data-store={'unagi.business.v1.' + JSON.stringify([user.id, user.role]) + '.controls'}
          data-section={JSON.stringify([tenant, page])}
        >
          <div className="loading">Загружаем данные…</div>
        </main>
      </div>
    </div>
  );
  const rail = target.querySelector('nav'),
    current = rail?.querySelector('[aria-current="page"]');
  if (rail && current) {
    const viewport = rail.getBoundingClientRect(),
      item = current.getBoundingClientRect();
    rail.scrollTop += Math.max(0, item.bottom - viewport.bottom) + Math.min(0, item.top - viewport.top);
    rail.scrollLeft += Math.max(0, item.right - viewport.right) + Math.min(0, item.left - viewport.left);
  }
}

export function auth(target: Element, invitation: boolean) {
  render(
    target,
    invitation ? (
      <main className="login-form">
        <form id="accept-invitation" className="login-box">
          <h1>Создать бизнес</h1>
          <p>Регистрация владельца по приглашению. Приём заказов включит оператор после проверки.</p>
          <div className="error hidden"></div>
          <label className="field">
            <span>Ваше имя</span>
            <input name="name" type="text" required maxLength={100} />
          </label>
          <label className="field">
            <span>Название бизнеса</span>
            <input name="businessName" type="text" required maxLength={120} />
          </label>
          <label className="field">
            <span>Пароль — от 14 символов</span>
            <input
              name="password"
              type="password"
              required
              minLength={14}
              maxLength={200}
              autoComplete="new-password"
            />
          </label>
          <button type="submit" className="btn primary">
            Создать кабинет
          </button>
        </form>
      </main>
    ) : (
      <div className="login">
        <section className="login-story">
          <div className="wordmark">
            <img src="/assets/unagi-logo.png" alt="UNAGI" />
          </div>
          <div>
            <div className="eyebrow">Одно пространство для вашего бизнеса</div>
            <h1>
              Больше внимания
              <br />
              вашим гостям.
            </h1>
            <p>
              Заказы, бренды и работа заведений — в одном кабинете. Всё под контролем, от первого блюда до
              последнего заказа.
            </p>
          </div>
          <footer>UNAGI · кабинет бизнеса</footer>
        </section>
        <section className="login-form">
          <form id="login" className="login-box">
            <span className="login-badge">Кабинет бизнеса</span>
            <h2>С возвращением</h2>
            <p className="sub">Войдите с учётной записью сотрудника.</p>
            <div id="login-error" className="error hidden"></div>
            <label className="field">
              <span>Электронная почта</span>
              <input name="email" type="email" required autoComplete="username" />
            </label>
            <label className="field">
              <span>Пароль</span>
              <input name="password" type="password" required autoComplete="current-password" />
            </label>
            <button className="btn primary" type="submit">
              Войти в кабинет →
            </button>
            <p className="account-note">Используйте доступ, выданный администратором вашего бизнеса.</p>
          </form>
        </section>
      </div>
    )
  );
}
export {phoneAction,phoneOn,phoneOff,phoneState} from './phone';
