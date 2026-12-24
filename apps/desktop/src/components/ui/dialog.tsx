import { X } from "lucide-react";
import { Dialog as DialogP } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export function Dialog({ open, onOpenChange, title, description, children, className }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <DialogP.Root open={open} onOpenChange={onOpenChange}>
      <DialogP.Portal>
        <DialogP.Overlay className="fixed inset-0 z-40 bg-black/55 data-[state=open]:animate-[fade-in_.16s]" />
        <DialogP.Content aria-describedby={description ? undefined : ""} className={cn("fixed inset-x-0 top-[14vh] z-50 mx-auto max-h-[74vh] w-[min(520px,calc(100vw-32px))] overflow-y-auto rounded-lg border border-line-strong bg-panel p-5 data-[state=open]:animate-[pop-in_.22s_var(--ease)]", className)}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogP.Title className="text-[15px] font-semibold">{title}</DialogP.Title>
              {description && <DialogP.Description className="mt-1 text-muted">{description}</DialogP.Description>}
            </div>
            <DialogP.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close"><X /></Button>
            </DialogP.Close>
          </div>
          {children}
        </DialogP.Content>
      </DialogP.Portal>
    </DialogP.Root>
  );
}
