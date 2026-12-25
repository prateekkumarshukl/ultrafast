import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://127.0.0.1:4100/api/:path*"
      },
      {
        source: "/health",
        destination: "http://127.0.0.1:4100/health"
      }
    ];
  }
};

export default config;
