import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useControl, Action, Header, Notice, type API, type Context, failureText } from '../ui';
import { Directory, Pair } from './directory';
type Product = {
  id: string;
  name: string;
  category: string;
  priceMinor: number;
  image?: string;
  description: string;
  modifierGroups?: unknown[];
  canAddToCart?: boolean;
};
type Menu = {
  revision: number;
  publishedRevision: number;
  products: Product[];
  categories: [string, string][];
};
function Availability({
  api,
  tenant,
  brand,
  id,
  revision,
  overview,
}: {
  api: API;
  tenant: string;
  brand: string;
  id: string;
  revision: number;
  overview: Context['overview'];
}) {
  const [checks, set] = useState<Record<string, string>>({});
  async function checkPoint(branchId: string) {
    const write = (value: string) => set((old) => ({ ...old, [branchId]: value }));
    write('Проверка…');
    try {
      const r = await api<{ blocked: boolean }>(
        '/admin/' + encodeURIComponent(tenant) + '/menu-availability',
        { method: 'POST', body: { brandId: brand, branchId, revision, product: id } }
      );
      write(r.blocked ? 'Стоп-лист' : 'Вне стоп-листа');
    } catch {
      write('Нет данных');
    }
  }
  return (
    <>
      <h3>Стоп-листы iiko</h3>
      {overview.branches
        .filter((b) => b.data.brandId === brand && b.data.active)
        .map((b) => (
          <Pair key={b.id} title={b.data.name}>
            <button
              className="btn"
              type="button"
              disabled={checks[b.id] === 'Проверка…'}
              onClick={() => checkPoint(b.id)}
            >
              {checks[b.id] || 'Проверить'}
            </button>
          </Pair>
        ))}
      <small>Проверяется одна порция без добавок. Для повторной проверки нажмите на результат.</small>
    </>
  );
}
export function Catalog({ user, overview, api, tenant, rub }: Context & { api: API; tenant: string }) {
  const [preferred, setBrand] = useControl<string>('brand', ''),
    brand = overview.brands.find((b) => b.id === preferred)?.id || overview.brands[0]?.id || '',
    [changed, toggle] = useState(false),
    [reload, again] = useState(0);
  const [menus, setMenus] = useState<{ live?: Menu; next?: Menu; error?: string }>();
  const editor = ['owner', 'platform', 'manager'].includes(user.role);
  useEffect(() => {
    let current = true;
    if (!brand) return;
    setMenus(undefined);
    toggle(false);
    const id = encodeURIComponent(tenant),
      b = encodeURIComponent(brand);
    Promise.allSettled([
      api<Menu>('/public/' + id + '/published-menu/' + b),
      editor ? api<Menu>('/admin/' + id + '/menu-preview/' + b) : Promise.resolve(undefined),
    ]).then(([a, c]) => {
      if (!current) return;
      const live = a.status === 'fulfilled' && a.value?.products ? a.value : undefined,
        next = c.status === 'fulfilled' && c.value?.products ? c.value : undefined;
      setMenus({
        live,
        next,
        error:
          c.status === 'rejected'
            ? failureText(c.reason)
            : a.status === 'rejected' && !next
              ? failureText(a.reason)
              : undefined,
      });
    });
    return () => {
      current = false;
    };
  }, [brand, reload, editor, tenant, api]);
  const { live, next } = menus || {};
  const compare = !!next && (live?.revision ?? 0) === next.publishedRevision;
  const old = new Map(live?.products.map((p) => [p.id, p])),
    fresh = new Map(next?.products.map((p) => [p.id, p]));
  const items = compare
    ? [...fresh.values(), ...[...old.values()].filter((p) => !fresh.has(p.id))]
    : (live || next)?.products || [];
  const names = new Map([...(live?.categories || []), ...(next?.categories || [])]);
  const list = items.map((p) => {
    const prev = old.get(p.id);
    const delta = !compare
      ? ''
      : !prev
        ? 'Новинка'
        : !fresh.has(p.id)
          ? 'Снято'
          : prev.priceMinor !== p.priceMinor
            ? 'Цена'
            : prev.name !== p.name ||
                prev.category !== p.category ||
                prev.description !== p.description ||
                JSON.stringify(prev.modifierGroups) !== JSON.stringify(p.modifierGroups)
              ? 'Изменено'
              : '';
    const cat = names.get(p.category) || 'Без категории';
    return {
      key: p.id,
      title: p.name,
      category: cat,
      subtitle: cat,
      keywords: p.id,
      extra: <b>{rub(p.priceMinor)}</b>,
      status: delta ? <span className="pill warn">{delta}</span> : undefined,
      image: p.image ? (
        <img className="thumb" loading="lazy" src={prev?.image || p.image} alt="" />
      ) : (
        <ImageOff size={20} />
      ),
      body: (
        <>
          {p.image && <img className="dish-photo" src={p.image} alt={p.name} />}
          <p>{p.description}</p>
          <Pair title="На витрине">{prev ? rub(prev.priceMinor) : '—'}</Pair>
          {next && <Pair title="В новом снимке">{fresh.has(p.id) ? rub(p.priceMinor) : '—'}</Pair>}
          <Pair title="Группы добавок">{p.modifierGroups?.length || 0}</Pair>
          {prev && live && editor && (
            <Availability
              key={brand + p.id + live.revision}
              {...{ tenant, api, brand, overview }}
              id={p.id}
              revision={live.revision}
            />
          )}
          {prev && (
            <p className="dim">
              {prev.canAddToCart
                ? 'Можно добавить в корзину. Наличие проверяется для выбранной точки.'
                : 'Добавление в корзину недоступно.'}
            </p>
          )}
        </>
      ),
      actions:
        prev?.canAddToCart && !prev.modifierGroups?.length && editor ? (
          <Action action="check-menu-item" data-id={brand} data-product={p.id}>
            Проверить цену и наличие
          </Action>
        ) : undefined,
    };
  });
  const diff = list.filter((r) => r.status);
  return (
    <>
      <Header user={user} title="Меню">
        {brand && (
          <>
            <select aria-label="Бренд" value={brand} onChange={(e) => setBrand(e.target.value)}>
              {overview.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.data.name}
                </option>
              ))}
            </select>
            {['platform', 'owner'].includes(user.role) && (
              <Action action="menu-preview" data-id={brand}>
                Получить снимок iiko
              </Action>
            )}
            {editor && (
              <Action action="preview-catalog" data-id={brand} primary>
                Предпросмотр и публикация
              </Action>
            )}
          </>
        )}
      </Header>
      {!brand ? (
        <Notice title="Сначала добавьте бренд">Настройте его в разделе «Бренды и точки».</Notice>
      ) : (
        <>
          <div className="tabs-lite">
            <button aria-pressed="true" onClick={() => again(reload + 1)}>
              Обновить список
            </button>
            {editor &&
              [
                ['menu-parents', 'Родительские категории'],
                ['menu-videos', 'Блюда и видео'],
                ['cover-video', 'Видео первого экрана'],
                ['check-menu-item', 'Проверить блюдо'],
              ].map(([key, title]) => (
                <Action key={key} action={key} data-id={brand}>
                  {title}
                </Action>
              ))}
          </div>
          {menus?.error && <Notice title="Снимок меню">{menus.error}</Notice>}
          {compare && (
            <div className="comparison">
              Новые и снятые блюда, изменения цены, описания и добавок · {diff.length}
              {!!diff.length && (
                <button className="btn" onClick={() => toggle(!changed)}>
                  {changed ? 'Все блюда' : 'Показать изменения'}
                </button>
              )}
            </div>
          )}
          {!compare && next && (
            <Notice title="Сравнение недоступно" warn>
              Обновите список для сверки версий витрины и снимка.
            </Notice>
          )}
          {menus ? (
            <Directory
              key={brand + changed}
              title={compare ? 'Сравнение с витриной' : live ? 'Опубликованные блюда' : 'Снимок'}
              list={changed ? diff : list}
              placeholder="Блюдо или категория"
              filter="Все категории"
              empty="Меню пока не опубликовано"
            />
          ) : (
            <div className="loading">Загружаем меню…</div>
          )}
        </>
      )}
    </>
  );
}
