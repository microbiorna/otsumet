import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 aria-disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        solid: "bg-solid text-ink hover:opacity-90",
        outline: "border border-line-strong bg-transparent text-text hover:bg-hover",
        ghost: "text-muted hover:bg-hover hover:text-text",
        danger: "border border-line-strong text-danger hover:bg-hover",
      },
      size: { md: "h-8 px-3", sm: "h-7 px-2.5 text-xs", icon: "size-8", "icon-sm": "size-6 [&_svg]:size-3.5" },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export function Button({ className, variant, size, asChild, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp {...(asChild ? {} : { type: "button" })} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
