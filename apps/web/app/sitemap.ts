import type { MetadataRoute } from "next";
import { brand } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/docs/", "/pricing/", "/download/", "/licensing/"].map((path) => ({ url: brand.url + path }));
}
