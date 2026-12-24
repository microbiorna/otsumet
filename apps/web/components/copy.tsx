"use client";

import { Check, Copy as CopyIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "./ui/button";

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost" size="icon" aria-label={done ? "Copied" : label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => {
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      })}
    >
      {done ? <Check /> : <CopyIcon />}
    </Button>
  );
}
