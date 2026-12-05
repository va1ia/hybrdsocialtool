export function corsHeaders(origin) {
  const headers = new Headers();
  if (origin === 'https://va1ia.github.io') {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Accept, X-HYBRD-Refresh');
    headers.set('Access-Control-Max-Age', '86400');
    headers.set('Vary', 'Origin');
  }
  return headers;
}
