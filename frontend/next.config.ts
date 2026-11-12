import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const apiTarget = process.env.API_TARGET ?? "http://127.0.0.1:8000";

// Production: static export served by FastAPI from the same origin.
// Development: `next dev` proxies API calls to the local uvicorn server.
const nextConfig: NextConfig = {
  output: isDev ? undefined : "export",
  trailingSlash: false,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(isDev
    ? {
        async rewrites() {
          return [
            { source: "/api/:path*", destination: `${apiTarget}/api/:path*` },
            { source: "/docs", destination: `${apiTarget}/docs` },
            { source: "/openapi.json", destination: `${apiTarget}/openapi.json` },
          ];
        },
      }
    : {}),
};

export default nextConfig;
