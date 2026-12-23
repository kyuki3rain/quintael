// Loaded into Quint, before it, while it gets what it needs: its questions to GitHub's API then carry
// the token there is. A token GitHub does not take is no worse than none.
const plain = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const token = process.env.GITHUB_TOKEN;
  if (!token || url.origin !== "https://api.github.com") return plain(input, init);
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await plain(input, { ...init, headers });
  return [401, 403].includes(response.status) ? plain(input, init) : response;
};
