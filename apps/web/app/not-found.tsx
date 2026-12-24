import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="shell flex flex-col items-start gap-6 py-32">
      <h1 className="text-5xl">This page does not exist</h1>
      <p className="max-w-[50ch] text-lg text-muted">The address may have changed. The documentation covers most things people look for.</p>
      <div className="flex gap-3"><Button asChild variant="solid"><Link href="/docs/">Open the documentation</Link></Button><Button asChild><Link href="/">Go to the start page</Link></Button></div>
    </div>
  );
}
