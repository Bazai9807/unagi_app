import { useState } from 'react';
import type { ReactNode, ButtonHTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

const roots = new Map<Element, Root>();
export function render(target: Element, element: ReactNode) {
  if (!target.isConnected) return;
  let root = roots.get(target);
  if (!root) {
    root = createRoot(target);
    roots.set(target, root);
  }
  flushSync(() => root.render(element));
}
export function disposeDialog() {
  const target = document.getElementById('order-details');
  if (target) {
    roots.get(target)?.unmount();
    roots.delete(target);
  }
}
export function dispose() {
  for (const root of Array.from(roots.values()).reverse()) root.unmount();
  roots.clear();
}
export interface Identity {
  id: string;
  name: string;
  role: string;
  email: string;
}
export interface Brand {
  id: string;
  data: { name: string; menuId?: string; active: boolean; bonusLimit: number; bonusLimitType: string };
}
export interface Branch {
  id: string;
  data: {
    name: string;
    brandId: string;
    address: string;
    active?: boolean;
    acceptingOrders?: boolean;
    opening?: string;
    closing?: string;
    legalEntityId?: string;
    minimum?: number;
    pickupMinutes?: number;
    deliveryFee?: number;
    modes: Record<string, boolean>;
  };
}
export interface Overview {
  brands: Brand[];
  branches: Branch[];
  capabilities: { orders: string; call: string };
  integrations: { id: string; provider: string }[];
}
export interface Context {
  user: Identity;
  overview: Overview;
  label: (s: string) => string;
  date: (s: string) => string;
  rub: (n: number) => string;
  orderDate: (s: string | number) => string;
}
export interface API {
  <T>(path: string, options?: { method: string; body: unknown }): Promise<T>;
}
export type Notify = (message: string) => void;
export function failureText(e: unknown) {
  return e instanceof Error ? e.message : 'Ошибка запроса';
}
export function Action({
  action,
  primary,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { action: string; primary?: boolean }) {
  return (
    <button type="button" className={primary ? 'btn primary' : 'btn'} data-action={action} {...rest}>
      {children}
    </button>
  );
}
export function Pill({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  return <span className={'pill ' + kind}>{children}</span>;
}
export function Header({
  user,
  title,
  description,
  children,
}: {
  user: Identity;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p className="sub">{description}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Notice({ title, warn, children }: { title: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className={warn ? 'notice warning' : 'notice'}>
      <span>ⓘ</span>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  );
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">◌</div>
      <strong>{title}</strong>
      {children}
    </div>
  );
}
export function Table({
  headers,
  rows,
  children,
}: {
  headers: string[];
  rows: ReactNode[][];
  children?: ReactNode;
}) {
  if (!rows.length && children) return <>{children}</>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Only remember display preferences in the current tab, separated by user and business.
export function useControl<T extends string | number | boolean>(
  name: string,
  fallback: T
): [T, (v: T) => void] {
  const { store, section } = document.getElementById('content')!.dataset;
  const key = section + '.' + name;
  function read() {
    try {
      return store ? JSON.parse(sessionStorage.getItem(store) || '{}') : {};
    } catch {
      return {};
    }
  }
  const [value, setValue] = useState<T>(() => {
    const v = read()?.[key];
    return typeof v === typeof fallback ? v : fallback;
  });
  return [
    value,
    (v: T) => {
      setValue(v);
      if (store)
        try {
          sessionStorage.setItem(store, JSON.stringify({ ...read(), [key]: v }));
        } catch {
          /* Private browsing. */
        }
    },
  ];
}
