import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The resume format is read from disk when a PDF is made.
  outputFileTracingIncludes: { '/api/**': ['./latex/resume.tex'], '/r/**': ['./latex/resume.tex'] },
};

export default nextConfig;
