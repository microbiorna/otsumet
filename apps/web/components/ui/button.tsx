import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-[background-color,color,border-color,transform] duration-150 ease-out active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
  {
    variants: {
      variant: { solid: "bg-solid text-ink hover:opacity-90", outline: "border border-line-strong hover:bg-hover", ghost: "text-muted hover:bg-hover hover:text-text" },
      size: { md: "h-11 px-5 text-[15px]", sm: "h-9 px-3.5 text-sm", icon: "size-9" },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export function Button({ className, variant, size, asChild, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp {...(asChild ? {} : { type: "button" })} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
