"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function Toc({ items }: { items: { id: string; title: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = items.find((i) => seen.get(i.id));
      if (first) setActive(first.id);
    }, { rootMargin: "-90px 0px -55% 0px" });
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) watch.observe(el);
    }
    return () => watch.disconnect();
  }, [items]);
  return (
    <nav aria-label="On this page" className="sticky top-24 hidden max-h-[calc(100dvh-8rem)] overflow-y-auto lg:block">
      <ul className="flex flex-col border-l">
        {items.map((i) => <li key={i.id}><a href={`#${i.id}`} aria-current={active === i.id ? "location" : undefined} className={cn("-ml-px block border-l py-1.5 pl-4 text-[15px] transition-colors hover:text-text", active === i.id ? "border-text text-text" : "border-transparent text-muted")}>{i.title}</a></li>)}
      </ul>
    </nav>
  );
}
