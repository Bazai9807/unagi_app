export const states={Unconfirmed:'unconfirmed',WaitCooking:'accepted',ReadyForCooking:'accepted',
  CookingStarted:'preparing',CookingCompleted:'ready',Waiting:'ready',OnWay:'delivering',
  Delivered:'delivered',Closed:'closed',Cancelled:'cancelled'};

export function kitchenStatus(order,mode){
  const status=states[order?.status];
  if(mode!=='pickup'||status!=='preparing')return status;
  const items=(order.items||[]).filter(i=>!i.deleted);
  const completed=order.whenCookingCompleted;
  if(completed&&Number.isFinite(Date.parse(completed))&&Date.parse(completed)>0)return 'ready';
  if(items.length&&items.every(i=>['CookingCompleted','Served'].includes(i.status)))return 'ready';
  return status;
}
