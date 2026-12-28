import { MAX_H, MAX_W, MIN_H, MIN_W, STORAGE_KEY, defaultLayout, movePanel, parseLayout, updatePanel, type Panel, type PanelId } from '../shared/layout.ts';

/** Drag and resize with a pointer; every action also has a button, for keyboard and touch. */
export function startBoard(): void {
  const board = document.getElementById('board')!;
  const add = document.getElementById('add-panel') as HTMLSelectElement;
  const status = document.getElementById('board-status')!;
  const nodes = new Map([...board.querySelectorAll<HTMLElement>('[data-panel]')].map((node) => [node.dataset.panel as PanelId, node]));
  const title = (id: PanelId) => nodes.get(id)!.getAttribute('aria-label')!;
  const read = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  let layout: Panel[] = parseLayout(read());

  function apply(next: Panel[], message = '', save = true): void {
    layout = next;
    const focused = document.activeElement as HTMLElement | null;
    let previous: HTMLElement | null = null;
    for (const panel of layout) {
      const node = nodes.get(panel.id)!;
      node.hidden = panel.hidden;
      node.style.gridColumn = `span ${panel.w}`;
      node.style.height = `${panel.h}px`;
      // Move only what is out of place, so a panel being dragged keeps its pointer capture.
      const expected: ChildNode | null = previous ? previous.nextSibling : board.firstChild;
      if (node !== expected) board.insertBefore(node, expected);
      previous = node;
    }
    if (focused && board.contains(focused)) focused.focus();
    const removed = layout.filter((panel) => panel.hidden);
    add.replaceChildren(new Option(removed.length ? 'Choose a panel' : 'All panels shown', ''), ...removed.map((p) => new Option(title(p.id), p.id)));
    add.disabled = !removed.length;
    status.textContent = message;
    if (save) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch { status.textContent = 'The layout cannot be saved in this browser.'; }
    }
  }

  const indexOf = (id: PanelId) => layout.findIndex((panel) => panel.id === id);
  const find = (id: PanelId) => layout[indexOf(id)]!;
  const step = (id: PanelId, direction: -1 | 1) => {
    const visible = layout.filter((panel) => !panel.hidden);
    const target = visible[visible.findIndex((panel) => panel.id === id) + direction];
    if (target) apply(movePanel(layout, id, indexOf(target.id)), `${title(id)} moved`);
  };
  const size = (id: PanelId, w: number, h: number) => {
    const next = updatePanel(layout, id, { w, h });
    const panel = next.find((item) => item.id === id)!;
    apply(next, `${title(id)}: ${panel.w} of ${MAX_W} columns, ${panel.h} pixels high`);
  };

  for (const [id, node] of nodes) {
    const heading = node.querySelector('h2')!;
    const head = document.createElement('div');
    head.className = 'panel-head';
    node.prepend(head);
    head.append(heading);
    const button = (label: string, symbol: string, action: () => void, className = '') => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = symbol;
      control.title = label;
      control.className = className;
      control.setAttribute('aria-label', `${label}: ${title(id)}`);
      control.addEventListener('click', action);
      head.append(control);
    };
    button('Move earlier', '↑', () => step(id, -1));
    button('Move later', '↓', () => step(id, 1));
    button('Narrower', '−', () => size(id, Math.max(MIN_W, find(id).w - 1), find(id).h), 'wide-only');
    button('Wider', '+', () => size(id, find(id).w + 1, find(id).h), 'wide-only');
    button('Shorter', '⇡', () => size(id, find(id).w, Math.max(MIN_H, find(id).h - 80)));
    button('Taller', '⇣', () => size(id, find(id).w, Math.min(MAX_H, find(id).h + 80)));
    button('Remove', '✕', () => {
      apply(updatePanel(layout, id, { hidden: true }), `${title(id)} removed`);
      add.focus();
    });

    heading.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      heading.setPointerCapture(event.pointerId);
      node.classList.add('dragging');
    });
    heading.addEventListener('pointermove', (event) => {
      if (!heading.hasPointerCapture(event.pointerId)) return;
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-panel]');
      if (over && over !== node) apply(movePanel(layout, id, indexOf(over.dataset.panel as PanelId)), '', false);
    });
    const drop = () => {
      if (!node.classList.contains('dragging')) return;
      node.classList.remove('dragging');
      apply(layout, `${title(id)} moved`);
    };
    heading.addEventListener('lostpointercapture', drop);

    const grip = document.createElement('div');
    grip.className = 'resize wide-only';
    grip.setAttribute('aria-hidden', 'true');
    node.append(grip);
    grip.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      const start = { x: event.clientX, y: event.clientY, ...find(id) };
      const column = board.clientWidth / MAX_W;
      grip.onpointermove = (move) => size(id, start.w + Math.round((move.clientX - start.x) / column), start.h + move.clientY - start.y);
      grip.onlostpointercapture = () => { grip.onpointermove = null; };
    });
  }

  add.addEventListener('change', () => {
    const id = add.value as PanelId;
    if (!id) return;
    apply(updatePanel(layout, id, { hidden: false }), `${title(id)} added`);
    nodes.get(id)!.scrollIntoView({ block: 'nearest' });
  });
  document.getElementById('restore')!.addEventListener('click', () => apply(defaultLayout(), 'Default layout restored'));
  apply(layout, '', false);
}
