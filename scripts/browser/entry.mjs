// Load the fixture through Vite's module graph, including its current HMR versions.
// Only the test context changes. No production entry code is fetched or rewritten.
export function useFixture(context, name) {
  return context.route(url => url.origin === "http://127.0.0.1:5177" && url.pathname === "/src/main.tsx",
    route => route.fulfill({ contentType: "text/javascript", body: 'import "/scripts/browser/' + name + '";' }));
}
