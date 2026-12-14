import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    // Route links from older campaigns that omitted the public API prefix.
    const api = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
    if (!api || new URL(api).pathname === "/") return [];

    return ["open", "click"].map((event) => {
      const source = "/tracking/" + event + "/:token";
      return { source, destination: api + source };
    });
  },
  async redirects() {
    // Older templates already contain the unprefixed image URL.
    const api = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
    if (!api || new URL(api).pathname === "/") return [];

    const source = "/uploads/template-images/:path*";
    return [{ source, destination: api + source, permanent: false }];
  },
  reactCompiler: true,
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
