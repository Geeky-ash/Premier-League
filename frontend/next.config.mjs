// The browser calls the API directly at NEXT_PUBLIC_API_URL (see src/lib/api.ts). These rewrites
// only proxy any stray same-origin /api/v1 calls to that same backend.
const backendOrigin = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001")
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: process.env.NEXT_STANDALONE === "true" ? "standalone" : undefined,
  experimental: {
    cpus: 1,
    workerThreads: false,
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
      {
        source: "/api/py/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
