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
  // The app is opened through the public domain while the dev server runs on
  // localhost; without this the browser blocks the dev/HMR resources and keeps
  // serving stale chunks after edits.
  allowedDevOrigins: ["127.0.0.1", "emailmarketing.techsolutionor.com"],
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
