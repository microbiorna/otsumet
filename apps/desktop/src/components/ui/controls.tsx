import { Check, ChevronDown } from "lucide-react";
import { Checkbox as CheckboxP, Select as SelectP, Slider as SliderP, Switch as SwitchP, ToggleGroup, Tooltip as TooltipP } from "radix-ui";
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { clamp, cn } from "@/lib/utils";

export const TooltipProvider = TooltipP.Provider;

export function Tooltip({ label, keys, side = "bottom", children }: { label: string; keys?: string; side?: "top" | "bottom" | "left" | "right"; children: ReactNode }) {
  return (
    <TooltipP.Root>
      <TooltipP.Trigger asChild>{children}</TooltipP.Trigger>
      <TooltipP.Portal>
        <TooltipP.Content side={side} sideOffset={6} className="z-50 flex items-center gap-2 rounded-md border border-line-strong bg-raised px-2 py-1 text-xs text-text duration-150 data-[state=delayed-open]:animate-[fade-in_.12s]">
          {label}
          {keys && <kbd className="num text-[11px] text-faint">{keys}</kbd>}
        </TooltipP.Content>
      </TooltipP.Portal>
    </TooltipP.Root>
  );
}

export const inputClass =
  "h-7 w-full min-w-0 rounded-md border border-line-strong bg-bg px-2 text-text transition-colors placeholder:text-faint hover:border-faint focus-visible:border-text focus-visible:outline-none disabled:opacity-45 selectable";

export const Input = ({ className, ...props }: ComponentProps<"input">) => <input className={cn(inputClass, className)} spellCheck={false} autoComplete="off" {...props} />;

/** Label on the left, control on the right. The default way to lay out a parameter. */
export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode | ((id: string) => ReactNode); wide?: boolean }) {
  const id = useId();
  return (
    <div className={cn("grid items-center gap-x-3 gap-y-1", wide ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_152px]")}>
      <label htmlFor={id} className="text-muted">{label}</label>
      <div className="min-w-0">{typeof children === "function" ? children(id) : children}</div>
      {hint && <p className="col-span-full text-xs leading-[1.45] text-faint">{hint}</p>}
    </div>
  );
}

interface NumberFieldProps {
  id?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  label?: string;
}

/** Commits on Enter or blur, so half-typed numbers never reach the engine. Arrow keys step. */
export function NumberField({ id, value, onChange, min = -Infinity, max = Infinity, step = 1, unit, placeholder, label }: NumberFieldProps) {
  const shown = value === null || value === undefined ? "" : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = (raw: string) => {
    const v = raw.trim() === "" ? null : Number(raw.replace(",", "."));
    if (v === null) return placeholder === undefined ? setText(shown) : value !== null && value !== undefined && onChange(null);
    if (!Number.isFinite(v)) return setText(shown);
    const next = clamp(v, min, max);
    setText(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <div className="relative">
      <Input
        id={id} aria-label={label} inputMode="decimal" value={text} placeholder={placeholder} className={cn("num text-xs", unit && "pr-9")}
        onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.currentTarget.value);
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = Number(text) || 0;
            commit(String(+(base + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1)).toFixed(6)));
          }
        }}
      />
      {unit && <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-faint">{unit}</span>}
    </div>
  );
}

export interface Option<T extends string> { value: T; label: string; detail?: string; swatch?: string }

export function Select<T extends string>({ id, value, options, onChange, label, placeholder, className }: { id?: string; value: T | null | undefined; options: Option<T>[]; onChange: (v: T) => void; label?: string; placeholder?: string; className?: string }) {
  const current = options.find((o) => o.value === value);
  return (
    <SelectP.Root value={value ?? ""} onValueChange={(v) => v && onChange(v as T)}>
      <SelectP.Trigger id={id} aria-label={label} className={cn(inputClass, "flex items-center justify-between gap-2 text-left data-placeholder:text-faint", className)}>
        <span className="flex min-w-0 items-center gap-2 truncate">
          {current?.swatch && <i className="size-2.5 shrink-0 rounded-full" style={{ background: current.swatch }} />}
          <SelectP.Value placeholder={placeholder ?? "Choose"}>{current?.label}</SelectP.Value>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-faint" />
      </SelectP.Trigger>
      <SelectP.Portal>
        <SelectP.Content position="popper" sideOffset={4} className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-md border border-line-strong bg-raised p-1 data-[state=open]:animate-[pop-in_.16s_var(--ease)]">
          <SelectP.Viewport>
            {options.map((o) => (
              <SelectP.Item key={o.value} value={o.value} className="relative flex min-h-7 items-center gap-2 rounded-sm py-1 pr-8 pl-2 outline-none data-highlighted:bg-hover">
                {o.swatch && <i className="size-2.5 rounded-full" style={{ background: o.swatch }} />}
                <span>
                  <SelectP.ItemText>{o.label}</SelectP.ItemText>
                  {o.detail && <span className="block text-xs text-faint">{o.detail}</span>}
                </span>
                <SelectP.ItemIndicator className="absolute right-2"><Check className="size-3.5" /></SelectP.ItemIndicator>
              </SelectP.Item>
            ))}
          </SelectP.Viewport>
        </SelectP.Content>
      </SelectP.Portal>
    </SelectP.Root>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, className }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <ToggleGroup.Root type="single" value={value} aria-label={label} onValueChange={(v) => v && onChange(v as T)} className={cn("flex rounded-md border border-line-strong p-0.5", className)}>
      {options.map((o) => (
        <ToggleGroup.Item key={o.value} value={o.value} title={o.title} className="flex h-6 min-w-0 flex-1 items-center justify-center rounded-sm px-2 text-xs whitespace-nowrap text-muted transition-colors duration-150 hover:text-text data-[state=on]:bg-hover data-[state=on]:font-medium data-[state=on]:text-text">
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

export const Switch = (props: ComponentProps<typeof SwitchP.Root>) => (
  <SwitchP.Root {...props} className="relative h-[18px] w-8 shrink-0 rounded-full border border-line-strong bg-bg transition-colors duration-200 data-[state=checked]:border-solid data-[state=checked]:bg-solid">
    <SwitchP.Thumb className="block size-3 translate-x-0.5 rounded-full bg-muted transition-transform duration-200 ease-out data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-ink" />
  </SwitchP.Root>
);

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <label htmlFor={id} className="text-muted">{label}</label>
        <Switch id={id} checked={checked} onCheckedChange={onChange} />
      </div>
      {hint && <p className="text-xs leading-[1.45] text-faint">{hint}</p>}
    </div>
  );
}

export const Checkbox = ({ className, ...props }: ComponentProps<typeof CheckboxP.Root>) => (
  <CheckboxP.Root {...props} className={cn("grid size-4 shrink-0 place-items-center rounded-sm border border-faint transition-colors data-[state=checked]:border-solid data-[state=checked]:bg-solid", className)}>
    <CheckboxP.Indicator><Check className="size-3 text-ink" strokeWidth={3} /></CheckboxP.Indicator>
  </CheckboxP.Root>
);

export function Slider({ value, min, max, step = 1, onChange, label, format }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; format?: (v: number) => string }) {
  return (
    <SliderP.Root value={[value]} min={min} max={max} step={step} onValueChange={([v]) => v !== undefined && onChange(v)} className="relative flex h-5 w-full touch-none items-center">
      <SliderP.Track className="relative h-[3px] grow rounded-full bg-line-strong">
        <SliderP.Range className="absolute h-full rounded-full bg-muted" />
      </SliderP.Track>
      <SliderP.Thumb aria-label={label} aria-valuetext={format?.(value)} className="block size-3 rounded-full border-2 border-text bg-panel transition-transform hover:scale-115" />
    </SliderP.Root>
  );
}
