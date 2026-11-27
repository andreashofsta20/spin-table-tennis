export class Screens {
  current: string | null = 'menu';
  private readonly map = new Map<string, HTMLElement>();

  constructor() {
    document.querySelectorAll<HTMLElement>('.screen').forEach((el) => this.map.set(el.id.replace('screen-', ''), el));
  }

  show(name: string | null): void {
    this.current = name;
    for (const [key, el] of this.map) el.classList.toggle('active', key === name);
    if (name) {
      const el = this.map.get(name);
      el?.scrollTo?.({ top: 0 });
      const target = el?.querySelector<HTMLElement>('.btn.primary, .card, .back, button');
      target?.focus({ preventScroll: true });
    }
  }
}

export interface SegOption<T extends string | number> {
  value: T;
  label: string;
}

export function makeSeg<T extends string | number>(el: HTMLElement, options: SegOption<T>[], current: T, onChange: (v: T) => void): { set(v: T): void } {
  el.textContent = '';
  const buttons = options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.label;
    b.setAttribute('aria-pressed', String(o.value === current));
    b.addEventListener('click', () => {
      set(o.value);
      onChange(o.value);
    });
    el.appendChild(b);
    return b;
  });
  function set(v: T): void {
    options.forEach((o, i) => buttons[i]!.setAttribute('aria-pressed', String(o.value === v)));
  }
  return { set };
}
