import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/bao-cao-tong-hop': ['./public/tai-lieu/phan-tich-tong-hop-toan-canh.md'],
  },
};

export default nextConfig;
