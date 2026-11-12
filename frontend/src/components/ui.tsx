import type { ButtonHTMLAttributes, ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function IconButton({
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Select({
  id,
  label,
  value,
  onChange,
  children,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={id} className={cx("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-xs text-muted">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full min-w-0 rounded-md border border-line bg-surface px-3 text-sm text-ink transition-colors hover:border-line-strong"
      >
        {children}
      </select>
    </label>
  );
}

export function Panel({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cx("rounded-xl border border-line bg-surface", className)} {...rest}>
      {children}
    </section>
  );
}

export function Facts({ items, className }: { items: { k: string; v: string }[]; className?: string }) {
  return (
    <dl className={cx("flex flex-wrap gap-x-5 gap-y-1 text-xs", className)}>
      {items.map((f) => (
        <div key={f.k} className="flex gap-1.5">
          <dt className="text-muted">{f.k}</dt>
          <dd className="text-ink-2 tabular-nums">{f.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function download(filename: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
