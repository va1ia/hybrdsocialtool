export function apiURL(path) {
  const configured = globalThis.HYBRD_CONFIG?.apiOrigin;
  return new URL(path, configured || globalThis.location.origin).href;
}
