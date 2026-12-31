import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Forms can carry uploads. The default is 1 MB; Vercel stops requests above 4.5 MB.
    serverActions: { bodySizeLimit: '4.5mb' },
  },
};

export default nextConfig;
