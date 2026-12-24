import type { ReactNode } from "react";

export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="flex flex-col items-start gap-2 p-5">
    <h3 className="font-medium">{title}</h3>
    <p className="max-w-[44ch] text-muted">{text}</p>
    {children}
  </div>
);
