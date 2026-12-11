/** @type {import('next').NextConfig} */
const isGithubPages = process.env.GITHUB_PAGES === 'true' || process.env.NEXT_PUBLIC_BASE_PATH === '/pdd-project';

const nextConfig = {
    output: 'export',
    ...(isGithubPages ? { basePath: '/pdd-project', assetPrefix: '/pdd-project' } : {}),
    env: {
        NEXT_PUBLIC_BASE_PATH: isGithubPages ? '/pdd-project' : '',
    },
    images: {
        unoptimized: true,
    },
    trailingSlash: true,
};

module.exports = nextConfig;
