export default {
  async fetch(request, env) {
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return assetResponse;
    }

    const url = new URL(request.url);
    return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request));
  },
};
