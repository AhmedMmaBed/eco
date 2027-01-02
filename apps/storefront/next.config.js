const path = require("path")
const checkEnvVariables = require("./check-env-variables")
const { activeTheme } = require("./theme.config")
const imageHosts = require("./image-hosts.json")

checkEnvVariables()

// "@theme/..." points at the theme chosen with STORE_THEME (default "laly").
const theme = activeTheme()

/**
 * Medusa Cloud-related environment variables
 */
const BACKEND_URL = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
const S3_HOSTNAME = process.env.MEDUSA_CLOUD_S3_HOSTNAME
const S3_PATHNAME = process.env.MEDUSA_CLOUD_S3_PATHNAME

// Baseline security headers. A Content-Security-Policy is intentionally not set
// yet: it has to be written against the final list of payment, analytics, and
// image hosts, or it will break checkout.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(self)",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
]

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // tsconfig maps "@theme/*" to themes/laly for the type checker, and Next
  // resolves tsconfig paths before webpack aliases, so the request is
  // rewritten before resolution instead.
  webpack(config, { webpack }) {
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^@theme\//, (resource) => {
        resource.request = resource.request.replace(/^@theme/, theme.dir)
      })
    )
    return config
  },
  turbopack: {
    resolveAlias: {
      "@theme/*": `./${path.relative(__dirname, theme.dir)}/*`,
    },
  },
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }]
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  // Lint and type errors fail the build instead of shipping silently.
  eslint: {
    ignoreDuringBuilds: false,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    // Photos are resized on this server and kept in .next/cache. ProductImage
    // asks for that only for these hosts; others are linked as they are.
    formats: ["image/webp"],
    deviceSizes: [390, 640, 828, 1200],
    imageSizes: [64, 96, 160, 256, 320],
    qualities: [75],
    minimumCacheTTL: 60 * 60 * 24 * 7,
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
      },
      {
        protocol: "https",
        hostname: "*.s3.*.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.s3.amazonaws.com",
      },
      // Product images on the store's Cloudflare R2 bucket.
      ...imageHosts.map((hostname) => ({ protocol: "https", hostname })),
      // Files uploaded to the backend's own disk.
      ...(BACKEND_URL ? [new URL("/static/**", BACKEND_URL)] : []),
      ...(S3_HOSTNAME && S3_PATHNAME
        ? [
            {
              protocol: "https",
              hostname: S3_HOSTNAME,
              pathname: S3_PATHNAME,
            },
          ]
        : []),
    ],
  },
}

module.exports = nextConfig
