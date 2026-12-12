// O GitHub só entrega webhook para uma URL alcançável pela internet: localhost, 127.x e ::1 viram 422
// ("url is not supported because it isn't reachable over the public Internet").
export function isLoopbackUrl(raw: string): boolean {
  let host: string;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);
}
