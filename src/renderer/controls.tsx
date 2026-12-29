import { type ReactNode, useEffect, useRef, useState } from "react";

const icons = {
  apps: <><rect x="2" y="2" width="5" height="5" rx="1.4" /><rect x="9" y="2" width="5" height="5" rx="1.4" /><rect x="2" y="9" width="5" height="5" rx="1.4" /><rect x="9" y="9" width="5" height="5" rx="1.4" /></>,
  claude: <path d="M6.7 9.3a2.7 2.7 0 0 0 3.9 0l2-2a2.7 2.7 0 0 0-3.9-3.9l-.8.8M9.3 6.7a2.7 2.7 0 0 0-3.9 0l-2 2a2.7 2.7 0 0 0 3.9 3.9l.8-.8" />,
  updates: <><circle cx="8" cy="8" r="6" /><path d="M8 5v5.6M5.6 8.4L8 10.8l2.4-2.4" /></>,
  settings: <><path d="M2 5h6.5M12.5 5H14M2 11h1.5M7.5 11H14" /><circle cx="10.5" cy="5" r="1.9" /><circle cx="5.5" cy="11" r="1.9" /></>,
  back: <path d="M10 3.5L5.5 8l4.5 4.5" strokeWidth="1.6" />,
  more: <><circle cx="3.5" cy="8" r=".6" /><circle cx="8" cy="8" r=".6" /><circle cx="12.5" cy="8" r=".6" /></>,
  done: <><circle cx="8" cy="8" r="6.2" /><path d="M5.3 8.3l1.9 1.9 3.6-4.2" /></>,
  offline: <><path d="M2 2l12 12M4 7.2a6.3 6.3 0 0 1 2.2-1.3M12 7.2a6 6 0 0 0-3.3-1.6M6 9.6a3.2 3.2 0 0 1 3.3-.6" /><circle cx="8" cy="12" r=".5" /></>,
  chevron: <path d="M6 3.5L10.5 8 6 12.5" />,
  updown: <path d="M5 6l3-3 3 3M5 10l3 3 3-3" />,
  check: <path d="M3.5 8.5l3 3 6-7" strokeWidth="1.7" />,
};
export type IconName = keyof typeof icons;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="i" viewBox="0 0 16 16" aria-hidden="true">{icons[name]}</svg>
);

export const Button = ({ kind = "", ...rest }: { kind?: "" | "primary" | "danger" } & React.ComponentProps<"button">) => (
  <button type="button" className={`button ${kind}`} {...rest} />
);

export const Switch = ({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) => (
  <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />
);

export const Row = ({ label, hint, bad, before, children }: { label: string; hint?: string; bad?: boolean; before?: ReactNode; children?: ReactNode }) => (
  <div className="row">
    {before}
    <div className="row-text">
      <span>{label}</span>
      {hint && <small className={bad ? "bad" : ""} role={bad ? "alert" : undefined}>{hint}</small>}
    </div>
    {children}
  </div>
);

type Choice<T> = { value: T; label: string };

export const Segmented = <T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: Choice<T>[]; onChange: (value: T) => void }) => {
  const index = choices.findIndex((choice) => choice.value === value);
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + choices.length) % choices.length;
    onChange(choices[next]!.value);
    (event.currentTarget.querySelectorAll("button")[next] as HTMLElement).focus();
  };
  return (
    <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={move} style={{ "--count": choices.length, "--index": index } as React.CSSProperties}>
      <span className="segmented-thumb" />
      {choices.map((choice, i) => (
        <button key={choice.value} type="button" role="radio" aria-checked={i === index} tabIndex={i === index ? 0 : -1} onClick={() => onChange(choice.value)}>
          {choice.label}
        </button>
      ))}
    </div>
  );
};

/** A button with a short list. Arrows move, Escape closes. */
export const Menu = ({ className = "", button, label, items }: {
  className?: string;
  button: ReactNode;
  label: string;
  items: { label: string; value?: string; checked?: boolean; onSelect?: () => void }[];
}) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const checkable = items.some((item) => item.checked !== undefined);
  useEffect(() => {
    if (!open) return;
    const first = (which: string) => root.current?.querySelector<HTMLElement>(which);
    (first("[role^=menuitem][aria-checked=true]") ?? first("[role^=menuitem]"))?.focus();
    const outside = (event: PointerEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const close = () => {
    setOpen(false);
    root.current?.querySelector("button")?.focus();
  };
  const move = (event: React.KeyboardEvent) => {
    if (!open) return;
    if (event.key === "Escape") close();
    if (event.key === "Tab") setOpen(false);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...root.current!.querySelectorAll<HTMLElement>("button[role^=menuitem]")];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };
  return (
    <div className={`popup ${className}`} ref={root} onKeyDown={move}>
      <button type="button" className={className === "choice" ? "popup-button" : "icon-button"} aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={label}>
          {items.map((item) =>
            item.onSelect ? (
              <button key={item.label} type="button" role={checkable ? "menuitemradio" : "menuitem"} aria-checked={item.checked} onClick={() => (close(), item.onSelect!())}>
                {checkable && <span className="tick">{item.checked && <Icon name="check" />}</span>}
                {item.label}
              </button>
            ) : (
              <div key={item.label} className="fact">{item.label}<span>{item.value}</span></div>
            ),
          )}
        </div>
      )}
    </div>
  );
};

/** A question over the window. The browser keeps the focus inside. */
export const Alert = ({ title, icon, children, onClose }: { title: string; icon?: ReactNode; children: ReactNode; onClose: () => void }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>("[data-default]")?.focus();
  }, []);
  return (
    <dialog ref={dialog} className="alert" role="alertdialog" aria-labelledby="alert-title" onCancel={(event) => (event.preventDefault(), onClose())}>
      {icon}
      <strong id="alert-title">{title}</strong>
      {children}
    </dialog>
  );
};

/** Progress, in the place of the button. A click stops it. */
export const Ring = ({ part, label, onStop }: { part?: number; label: string; onStop?: () => void }) => {
  const length = 75.4;
  return (
    <button type="button" className={`ring ${part === undefined ? "wait" : ""}`} aria-label={part === undefined ? label : `${label}, %${Math.round(part * 100)}`} title={onStop && label} aria-disabled={!onStop} onClick={onStop}>
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <circle className="t" cx="14" cy="14" r="12" />
        <circle className="p" cx="14" cy="14" r="12" style={{ strokeDashoffset: part === undefined ? 56 : length * (1 - part) }} />
      </svg>
      {onStop && <span className="square" />}
    </button>
  );
};
