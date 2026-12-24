"use client";

import { Menu, Moon, Sun, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { brand, nav } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Mark } from "./mark";
import { Button } from "./ui/button";

export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const links = nav.map((n) => {
    const here = path === n.href || path === n.href.slice(0, -1);
    return <Link key={n.href} href={n.href} aria-current={here ? "page" : undefined} className={cn("rounded-md px-3 py-2 text-[15px] transition-colors hover:text-text", here ? "text-text" : "text-muted")}>{n.label}</Link>;
  });
  return (
    <header className="sticky top-0 z-40 border-b bg-bg">
      <div className="shell flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 rounded-md font-semibold tracking-[-0.015em]"><Mark className="size-7" />{brand.name}</Link>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {links}
          <ThemeToggle />
          <Button asChild variant="solid" size="sm" className="ml-2"><Link href="/download/">Download</Link></Button>
        </nav>
        <div className="flex items-center gap-1 md:hidden">
          <ThemeToggle />
          <Button variant="ghost" size="icon" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</Button>
        </div>
      </div>
      {open && (
        <nav id="menu" aria-label="Main" className="shell flex flex-col gap-1 border-t py-3 md:hidden">
          {links}
          <Button asChild variant="solid" className="mt-2"><Link href="/download/">Download</Link></Button>
        </nav>
      )}
    </header>
  );
}

function ThemeToggle() {
  const flip = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  };
  return (
    <Button variant="ghost" size="icon" aria-label="Switch between dark and light" onClick={flip}>
      <Sun className="hidden dark:block" />
      <Moon className="dark:hidden" />
    </Button>
  );
}
