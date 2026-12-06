import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  async rewrites() {
    const internalApiUrl = process.env.API_INTERNAL_URL?.trim().replace(
      /\/$/,
      ""
    );
    if (!internalApiUrl) {
      return [];
    }
    return [
      {
        source: "/v1/:path*",
        destination: `${internalApiUrl}/v1/:path*`,
      },
      {
        source: "/healthz",
        destination: `${internalApiUrl}/healthz`,
      },
      {
        source: "/readyz",
        destination: `${internalApiUrl}/readyz`,
      },
      {
        source: "/version",
        destination: `${internalApiUrl}/version`,
      },
    ];
  },
};

export default nextConfig;
