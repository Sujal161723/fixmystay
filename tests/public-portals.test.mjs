import assert from "node:assert/strict";
import test from "node:test";

const baseUrl = (process.env.SMOKE_TEST_BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");

const routes = [
  { path: "/login", marker: "WELCOME BACK", fields: ['name="email"', 'name="password"'] },
  { path: "/signup", marker: "YOUR FIXMYSTAY ACCOUNT", fields: ['name="name"', 'name="phone"', 'name="email"', 'name="password"'] },
  { path: "/partner/login", marker: "PARTNER WORKSPACE", fields: ['name="email"', 'name="password"'] },
  { path: "/partner/signup", marker: "HOTEL PARTNER REGISTRATION", fields: ['name="name"', 'name="phone"', 'name="email"', 'name="password"'] },
  { path: "/admin/login", marker: "RESTRICTED ADMIN ACCESS", fields: ['name="email"', 'name="password"'] },
];

for (const route of routes) {
  test(`public portal smoke test: ${route.path}`, async () => {
    const response = await fetch(new URL(route.path, baseUrl), {
      headers: { accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
    });

    assert.equal(response.status, 200, `${route.path} should return HTTP 200`);
    const html = await response.text();
    assert.match(html, /FIXMY(?:<span[^>]*>)?STAY/i, "brand should be rendered");
    assert.ok(html.includes(route.marker), `expected portal marker: ${route.marker}`);

    for (const field of route.fields) {
      assert.ok(html.includes(field), `expected form field: ${field}`);
    }
  });
}
