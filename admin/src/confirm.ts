// Native modal focus, Escape and focus restoration also work over an existing editor.
export function confirmAction(
  title: string,
  text: string | HTMLElement,
  approve?: string,
  danger = false,
  cancel = 'Отмена'
): Promise<boolean> {
  const win = document.createElement('dialog');
  win.className = 'dialog decision';
  win.setAttribute('aria-label', title);
  const body = document.createElement('div');
  body.className = 'dialog-body';
  const heading = document.createElement('h2');
  heading.textContent = title;
  body.append(heading);
  if (typeof text === 'string') {
    const message = document.createElement('p');
    message.textContent = text;
    body.append(message);
  } else body.append(text);
  const actions = document.createElement('div');
  actions.className = 'dialog-footer';
  const button = (label: string, variant: string, result: string) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn ' + variant;
    control.textContent = label;
    control.onclick = () => win.close(result);
    actions.append(control);
  };
  if (approve) button(cancel, '', 'cancel');
  button(approve || 'Понятно', danger ? 'destructive' : 'primary', 'approve');
  win.append(body, actions);
  document.body.append(win);
  return new Promise((resolve) => {
    win.onclose = () => {
      win.remove();
      resolve(win.returnValue === 'approve');
    };
    win.showModal();
  });
}
