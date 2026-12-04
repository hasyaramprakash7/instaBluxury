// Tiny path router: add("GET", "/api/posts/:id", handler)
export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp(
      "^" +
        pattern.replace(/\/:([a-zA-Z_]+)/g, (_, k) => {
          keys.push(k);
          return "/([^/]+)";
        }) +
        "$"
    );
    routes.push({ method, re, keys, handler, auth: opts.auth !== false, admin: !!opts.admin });
  };
  const match = (method, path) => {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = path.match(r.re);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        return { route: r, params };
      }
    }
    return null;
  };
  return { add, match };
}
