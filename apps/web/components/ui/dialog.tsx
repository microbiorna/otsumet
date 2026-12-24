"use client";

import { X } from "lucide-react";
import { Dialog as DialogP } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "./button";

export function Dialog({ trigger, title, description, children }: { trigger: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <DialogP.Root>
      <DialogP.Trigger asChild>{trigger}</DialogP.Trigger>
      <DialogP.Portal>
        <DialogP.Overlay data-print="hide" className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-[fade-in_.18s]" />
        <DialogP.Content data-dialog className="fixed inset-x-0 top-[6vh] z-50 mx-auto max-h-[88vh] w-[min(560px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-line-strong bg-panel p-6 data-[state=open]:animate-[pop-in_.24s_var(--ease-out)] sm:p-7">
          <div data-print="hide" className="mb-5 flex items-start justify-between gap-4">
            <div>
              <DialogP.Title className="text-xl">{title}</DialogP.Title>
              <DialogP.Description className="mt-1.5 text-[15px] text-muted">{description}</DialogP.Description>
            </div>
            <DialogP.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X /></Button></DialogP.Close>
          </div>
          {children}
        </DialogP.Content>
      </DialogP.Portal>
    </DialogP.Root>
  );
}
