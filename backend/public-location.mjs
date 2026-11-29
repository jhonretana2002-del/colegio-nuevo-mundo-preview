export const publicPathPattern = /^(?:\/|\/[a-zA-Z0-9/_-]+\/)$/;

export function publicLocation(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !publicPathPattern.test(url.pathname) || url.pathname.includes('//')) {
    throw new Error('PUBLIC_SITE_URL debe usar HTTPS, terminar en / y no contener credenciales ni parámetros.');
  }
  return { publicUrl: url.href, basePath: url.pathname };
}
