/** @type {import('next').NextConfig} */
module.exports = {
  output: 'export',
  distDir: process.env.NODE_ENV === 'production' ? '../dist' : '.next',
  trailingSlash: true,
  images: {
    unoptimized: true
  },
  turbopack: {},
  webpack: config => {
    return config
  }
}