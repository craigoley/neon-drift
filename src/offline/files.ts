export function offlineFiles(built: readonly string[]): string[] {
  const assets = built.filter((file) => file.startsWith('assets/') && !file.endsWith('.map'));
  return [...new Set(['/', '/favicon.svg', '/manifest.webmanifest', ...assets.map((file) => `/${file}`)])].sort();
}
