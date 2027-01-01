import {Fragment} from 'react';
import {flushSync} from 'react-dom';
import {createRoot, type Root} from 'react-dom/client';

interface Order {
  id: string;
  status: string;
  payment_status: string;
  total: number;
  created_at: string;
  customer?: {name?: string; phone?: string; address?: string};
  data: {
    number?: number | string;
    brandName?: string;
    branchName?: string;
    fulfillment?: string;
    promisedAt?: number;
    source?: string;
    originalTotalMinor?: number;
    originalTotalSource?: string;
    methodName?: string;
    cancellationReason?: string;
    lines: {name: string; quantity: number; sum: number}[];
  };
}
interface OrderPage {
  orders: Order[];
  page: number;
  pages: number;
  total: number;
  totalMinor: number;
  averageMinor: number;
  refundMinor: number;
  productTotalMinor: number;
}
interface Format {
  rub: (amount: number) => string;
  label: (key: string) => string;
  orderDate: (at: number | string) => string;
}
interface Filters {
  values: Record<string, string>;
  branches: {id: string; data: {name: string}}[];
  drill: {title: string; kind: string} | null;
  from: string;
  to: string;
}

function Search({values:v,branches,drill,from,to}: Filters) {
  function field(name: string,title: string,type='date',placeholder?: string) {
    return <label className="field"><span>{title}</span>
      <input type={type} name={name} defaultValue={v[name] || ''} placeholder={placeholder}
        maxLength={type==='tel'?40:type==='search'?30:undefined} autoComplete={type==='tel'?'off':undefined}/>
    </label>;
  }
  function select(name: string,title: string,options: string[][]) {
    return <label className="field"><span>{title}</span>
      <select name={name} defaultValue={v[name] || options[0][0]}>
        {options.map(([id,text])=><option key={id} value={id}>{text}</option>)}
      </select>
    </label>;
  }
  return <>
    {drill && <div className="report-drill-head">
      <button className="btn" data-action="report-back">← К аналитике</button>
      <strong>{drill.title}</strong><span className="dim">{from} — {to} · Москва</span>
    </div>}
    {v.preorders && !drill && <div className="orders-views dim">К назначенному времени · время московское</div>}
    <form id="order-filters" className="filter-row order-filters">
      {field('number','Номер заказа','search','Номер iiko')}
      {field('phone','Телефон','tel','Номер или часть')}
      {select('branch','Точка',[['','Все точки'],...branches.map(b=>[b.id,b.data.name])])}
      {!drill && select('dateBy','Фильтр по дате',[['created','Создания'],['delivery','Получения']])}
      {field('from','С даты')}{field('to','По дату')}
      {select('fulfillment','Получение',[['','Все'],['delivery','Доставка'],['pickup','Самовывоз']])}
      {select('payment','Оплата',[['','Все'],['paid','Оплачен'],['unpaid','Не оплачен'],['refunded','Возвращён']])}
      <button type="submit" className="btn primary">Применить</button>
      <button type="button" className="btn" data-action="orders-reset">Сбросить</button>
    </form>
  </>;
}

function Amount({order:o,rub}: {order:Order;rub:Format['rub']}) {
  if(o.status!=='cancelled'||o.total!==0||o.data.source!=='iiko-import')return rub(o.total);
  const {originalTotalMinor:amount,originalTotalSource:source}=o.data;
  if(!amount)return <span className="dim" title="iiko не передала исходную сумму">Нет данных</span>;
  const note=source==='gross'?'До скидок':source==='items'?'По позициям':'';
  return <>{rub(amount)}{note && <div className="dim">{note}</div>}</>;
}

function List({orders,detail=false,label,orderDate,rub}: Format & {orders: Order[];detail?:boolean}) {
  const headers=['Заказ','Бренд / точка',...(detail?['Клиент','Телефон','Адрес / получение','Получение · МСК']:[]),'Создан','Сумма','Статус','Оплата'];
  return <div className="table-wrap"><table className="orders-table">
    <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{orders.map(o=><tr key={o.id} tabIndex={0} data-action="order" data-id={o.id}
        aria-label={'Открыть заказ '+(o.data.number??'без номера')}>
      <td><strong>{o.data.number!=null?'№ '+o.data.number:'Ожидает номера'}</strong></td>
      <td>{o.data.brandName}<br/><span className="dim">{o.data.branchName}</span></td>
      {detail && <>
        <td>{o.customer?.name||'Не указано'}</td>
        <td className="order-phone">{o.customer?.phone||'Не указан'}</td>
        <td className="order-address">{o.data.fulfillment==='pickup'?'Самовывоз':o.customer?.address||'Адрес не указан'}</td>
        <td>{o.data.promisedAt?<strong>{orderDate(o.data.promisedAt)}</strong>:'—'}</td>
      </>}
      <td>{orderDate(o.created_at)}</td><td><Amount order={o} rub={rub}/></td>
      <td><span className={o.status==='cancelled'?'pill bad':'pill'}>{label(o.status)}</span></td>
      <td><span className={o.payment_status==='unpaid'?'pill warn':'pill'}>{label(o.payment_status)}</span></td>
    </tr>)}</tbody>
  </table></div>;
}

function Pages({page,pages}:OrderPage) {
  const start=Math.max(1,Math.min(page-2,pages-4));
  const numbers=Array.from({length:Math.min(5,pages)},(_,i)=>start+i);
  if(!numbers.includes(pages))numbers.push(pages);
  return <nav className="orders-pagination" aria-label="Страницы заказов">
    <button className="btn" data-action="orders-page" data-page={page-1} aria-label="Предыдущая страница" disabled={page===1}>←</button>
    {numbers.map((n,i)=><Fragment key={n}>
      {i>0 && n>numbers[i-1]+1 && <span className="dim">…</span>}
      <button className="btn" data-action="orders-page" data-page={n} aria-current={page===n?'page':undefined}>{n}</button>
    </Fragment>)}
    <button className="btn" data-action="orders-page" data-page={page+1} aria-label="Следующая страница" disabled={page===pages}>→</button>
    <span className="dim">По 20 заказов</span>
  </nav>;
}

const roots=new Map<Element,Root>();
function render(target:Element, element:React.ReactNode) {
  let root=roots.get(target);
  if(!root){root=createRoot(target);roots.set(target,root);}
  // The host's delegated listeners and restored scroll position use the DOM immediately.
  flushSync(()=>root.render(element));
}
export function dispose(){
  for(const root of roots.values())root.unmount();
  roots.clear();
}
export function filters(target:Element,props:Filters){render(target,<Search {...props}/>);}
export function recent(target:Element,orders:Order[],format:Format){render(target,<List orders={orders} {...format}/>);}
export function statuses(target:Element,all:string[],selected:string[],planned:boolean,drill:boolean,label:Format['label']){
  render(target,<>
    <button className="btn" data-action="orders-status" data-status="" aria-pressed={!selected.length}>{planned?'В работе':'Все статусы'}</button>
    {all.map(s=>s==='preorders'?(!drill && <button key={s} className={planned?'btn primary':'btn'} data-action="orders-view"
      data-view={planned?'all':'preorders'} aria-pressed={planned}>Предзаказы</button>):
      <button key={s} className="btn" data-action="orders-status" data-status={s} aria-pressed={selected.includes(s)}>{label(s)}</button>)}
  </>);
}
export function failure(target:Element,message:string){
  render(target,<div className="notice warning"><span>ⓘ</span><div><strong>Не удалось загрузить заказы</strong>{message}</div></div>);
}
export function results(target:Element, result:OrderPage, planned:boolean, drill:Filters['drill'],format:Format){
  const {rub}=format;
  render(target,<>
    {drill && <div className="report-drill-summary">
      <span>Заказов <strong>{result.total}</strong></span>
      <span>Сумма заказов <strong>{rub(result.totalMinor)}</strong></span>
      {drill.kind==='completed' && <span>Средний заказ <strong>{rub(result.averageMinor)}</strong></span>}
      {drill.kind==='refunds' && <span>Возвраты <strong>{rub(result.refundMinor)}</strong></span>}
      {drill.kind==='product' && <span>Выбранное блюдо <strong>{rub(result.productTotalMinor)}</strong></span>}
    </div>}
    <section className="panel">
      <div className="panel-head"><h2>{planned?'Предзаказы · ':'Заказы · '}{result.total}</h2></div>
      {result.orders.length ? <List orders={result.orders} detail {...format}/> :
        <div className="empty"><div className="empty-icon">◌</div><strong>Заказы не найдены</strong>Измените фильтры</div>}
    </section>
    <Pages {...result}/>
  </>);
}

type ReviewKind = 'manual'|'transfer'|'automatic';
interface FullOrder extends Order {
  mode: 'live'|'sandbox';
  paymentReview?: {kind: ReviewKind; title: string};
  events: {type:string;created_at:string;details?:{reason?:string}}[];
}
const advice: Record<ReviewKind, string>={
  manual:'Сверьте платёж и уже проведённые возвраты в Т-Банке. Если деньги нужно вернуть, оформите возврат вручную в кабинете банка. После подтверждения полного возврата предупреждение исчезнет.',
  transfer:'Сверьте платёж с заказом на новой точке. Проверьте, куда зачтена оплата, до оформления возврата.',
  automatic:'iiko отклонила создание заказа. Идёт проверка автоматического возврата. Проверьте состояние платежа в банке, чтобы исключить повторный возврат.',
};

function Details({order:o,format,actions}: {
  order:FullOrder;format:Format & {date:(value:string)=>string};actions:string[];
}) {
  const {label,date,orderDate,rub}=format;
  const pickup=o.data.fulfillment==='pickup';
  const review=o.mode==='live' && o.paymentReview;
  const fields=[
    ['Бренд',o.data.brandName],['Точка',o.data.branchName],['Клиент',o.customer?.name||'Не указано'],
    ['Телефон',o.customer?.phone||'Не указан'],['Получение',pickup?'Самовывоз':o.customer?.address||'Адрес не указан'],
    ['Создан · МСК',orderDate(o.created_at)],[pickup?'Самовывоз · МСК':'Доставка · МСК',o.data.promisedAt?orderDate(o.data.promisedAt):'—'],
    ['Статус',label(o.status)],
  ];
  return <>
    <div className="detail-grid">
      {fields.map(([key,value])=><div key={key}><span>{key}</span>{value}</div>)}
      {o.data.cancellationReason && <div><span>Причина отмены</span>{o.data.cancellationReason}</div>}
      {review && <div><span>Оплата</span>{label(o.payment_status)} · {rub(o.total)}</div>}
    </div>
    {review && <div className="notice warning"><span>ⓘ</span><div><strong>{review.title}</strong>{advice[review.kind]}</div></div>}
    <div className="notice"><span>ⓘ</span><div>
      <strong>{o.mode==='live'?'Заказ iiko':'Тестовый заказ'}</strong>
      {o.mode==='live'?o.data.methodName||'Способ оплаты не указан':'Все операции ниже локальные. Данные остаются в тестовой среде.'}
    </div></div>
    <div className="table-wrap"><table>
      <thead><tr><th>Блюдо</th><th>Кол-во</th><th>Сумма</th></tr></thead>
      <tbody>{o.data.lines.map((l,i)=><tr key={i}><td>{l.name}</td><td>{l.quantity}</td><td>{rub(l.sum)}</td></tr>)}</tbody>
    </table></div>
    <div className="section-space"><strong>Итого: <Amount order={o} rub={rub}/></strong></div>
    <div className="timeline">{o.events.map((event,i)=><div className="timeline-item" key={i}>
      {event.type}<small>{date(event.created_at)}</small>
      {event.details?.reason && <small>{event.details.reason}</small>}
    </div>)}</div>
    {!!actions.length && o.mode==='sandbox' && <div className="form-grid">
      <label className="field"><span>Действие</span><select name="action" defaultValue={actions[0]}>
        {actions.map(a=><option key={a} value={a}>{a==='mark_paid'?'Отметить тестовую оплату':a==='refund'?'Тестовый возврат':label(a)}</option>)}
      </select></label>
      <label className="field"><span>Причина / комментарий</span><input name="reason" required minLength={3} maxLength={300}/></label>
    </div>}
  </>;
}

export function details(target:Element,order:FullOrder,format:Format & {date:(s:string)=>string},actions:string[]){
  render(target,<Details order={order} format={format} actions={actions}/>);
}
export function disposeDialog(){
  const node=document.getElementById('order-details');
  if(node){roots.get(node)?.unmount();roots.delete(node);}
}
