import type { NextConfig } from "next";
import brand from "../../brand.config.json" with { type: "json" };

const config: NextConfig = {
  output: "export", // plain files: host them anywhere
  trailingSlash: true,
  images: { unoptimized: true },
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
  turbopack: { root: new URL("../..", import.meta.url).pathname },
  env: { NEXT_PUBLIC_BRAND: brand.name },
};

export default config;
