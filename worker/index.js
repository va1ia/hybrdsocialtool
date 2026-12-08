const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return new Response(null, { status: 204, headers: corsHeaders(request.headers.get('Origin')) });
    const manualRefresh = url.pathname === '/api/profile/refresh' && request.method === 'POST';
    if (!manualRefresh && request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', ...securityHeaders } });
    let response;
    if (url.pathname === '/api/profile') response = await snapshotResponse(env);
    else if (url.pathname === '/api/profile/refresh') response = await startRefreshResponse(request, env);
    else if (url.pathname === '/api/profile/status') response = await refreshStatusResponse(env);
    else if (url.pathname.startsWith('/api/cached-image/')) response = await cachedImageResponse(request, env);
    else if (url.pathname === '/api/image') response = await imageResponse(request);
    else {
      const file = assets[url.pathname === '/' ? '/index.html' : url.pathname];
      response = file ? new Response(Uint8Array.from(atob(file.body), char => char.charCodeAt(0)), { headers: { 'Content-Type': file.type, 'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache' } }) : new Response('Not found', { status: 404 });
    }
    const headers = new Headers(response.headers);
    if (url.pathname.startsWith('/api/')) for (const [name, value] of corsHeaders(request.headers.get('Origin'))) headers.set(name, value);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  }
};
