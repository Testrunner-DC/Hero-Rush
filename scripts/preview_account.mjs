// In-memory fixture for scripts/preview_local.mjs only. No external client or database.
import { randomUUID } from "node:crypto";

const now = () => new Date().toISOString();
export function previewAccounts(origin) {
  if (origin !== "http://127.0.0.1:5177" || process.env.NODE_ENV === "production") throw Error("Local preview only");
  const profiles = new Map(), sessions = new Map(), decks = new Map(), favorites = new Map();
  const avatars = new Map(), commands = new Map();
  for (const name of ["preview", "rival"]) {
    const id = randomUUID();
    profiles.set(id, { id, email: name + "@users.hero-rush.local", nickname: name === "preview" ? "Hero" : "Rival",
      bio: "", avatar_url: null, version: 1, created_at: now(), updated_at: now() });
  }
  const user = p => ({ id: p.id, role: "authenticated", aud: "authenticated", email: p.email, created_at: p.created_at,
    user_metadata: { nickname: p.nickname, username: p.email.split("@")[0] }, app_metadata: { provider: "email" } });
  function verifySession(token) {
    const session = sessions.get(token);
    return session && session.expires > Date.now() ? profiles.get(session.id) : undefined;
  }

  function modify(profile, { p_kind: kind, p_expected_version: version, p_payload: data }) {
    const id = profile.id;
    if (kind === "profile.update" || kind === "avatar.publish") {
      if (version !== profile.version) return;
      if (kind === "avatar.publish") {
        if (avatars.get(id)?.url !== data.avatarUrl) return;
        profile.avatar_url = data.avatarUrl;
      } else {
        if (typeof data.nickname === "string") profile.nickname = data.nickname;
        if (typeof data.bio === "string") profile.bio = data.bio;
      }
      profile.version++;
      profile.updated_at = now();
      return { ...profile };
    }
    if (kind === "deck.create" && decks.size < 100) {
      const deck = { id: randomUUID(), user_id: id, title: data.title, description: data.description,
        cards_json: data.cardsJson, is_published: data.isPublished === true, version: 1, created_at: now(), updated_at: now() };
      decks.set(deck.id, deck);
      return deck;
    }
    const deck = decks.get(data.deckId);
    if (!deck) return;
    if (kind === "deck.delete" && deck.user_id === id && version === deck.version) {
      decks.delete(deck.id);
      for (const uid of profiles.keys()) favorites.delete(uid + deck.id);
      return { deleted: true };
    }
    if (kind === "favorite.set" && deck.is_published) {
      const key = id + deck.id;
      if (!data.favorite) {
        favorites.delete(key);
        return { favorite: false };
      }
      const row = { id: randomUUID(), user_id: id, deck_id: deck.id, created_at: now() };
      favorites.set(key, row);
      return row;
    }
  }

  async function handle(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const fail = status => send(status, { message: "Preview request rejected" });
    if (req.socket.remoteAddress !== "127.0.0.1" || req.headers.host !== "127.0.0.1:5177" ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.method !== "GET" && (req.method !== "POST" || req.headers.origin !== origin))) return fail(403);
    const { pathname, searchParams } = new URL(req.url, origin);
    const path = pathname.slice("/__preview/".length);
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    const profile = verifySession(token);
    if (req.method === "GET") {
      if (path === "rest/v1/decks") {
        const mine = searchParams.has("user_id");
        const rows = [...decks.values()].reverse().filter(d => mine ? d.user_id === profile?.id : d.is_published);
        return send(200, rows.map(d => ({ ...d, users: { nickname: profiles.get(d.user_id).nickname,
          avatar_url: profiles.get(d.user_id).avatar_url } })));
      }
      if (path.startsWith("storage/v1/object/public/avatars/")) {
        const file = [...avatars.values()].find(a => a.url === origin + pathname);
        if (!file) return fail(404);
        res.writeHead(200, { "Content-Type": file.type });
        return res.end(file.bytes);
      }
      if (!profile) return fail(401);
      if (path === "auth/v1/user") return send(200, user(profile));
      if (path === "rest/v1/users") return send(200, profile);
      if (path === "rest/v1/favorites") return send(200, [...favorites.values()].filter(f => f.user_id === profile.id));
      return fail(404);
    }
    if (path === "auth/v1/logout") {
      sessions.delete(token);
      return send(204);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 3 * 1024 * 1024) return fail(413);
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    const type = req.headers["content-type"] ?? "";
    if (profile && path.startsWith("storage/v1/object/avatars/" + profile.id + "/")) {
      const form = await new Response(raw, { headers: { "content-type": type } }).formData();
      const file = form.get("");
      if (!file || !["image/webp", "image/png", "image/jpeg"].includes(file.type)) return fail(400);
      avatars.set(profile.id, { url: origin + pathname.replace("/object/", "/object/public/"),
        type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
      return send(200, { Key: path });
    }
    if (!type.startsWith("application/json") || raw.length > 65536) return fail(400);
    const body = JSON.parse(raw);
    if (path === "auth/v1/token" && searchParams.get("grant_type") === "password") {
      const player = [...profiles.values()].find(p => p.email === body.email);
      if (!player || body.password !== "preview-only") return fail(401);
      const access_token = randomUUID();
      if (sessions.size >= 32) sessions.delete(sessions.keys().next().value);
      sessions.set(access_token, { id: player.id, expires: Date.now() + 86400000 });
      return send(200, { access_token, token_type: "bearer", expires_in: 86400, refresh_token: randomUUID(), user: user(player) });
    }
    if (!profile) return fail(401);
    if (path !== "rest/v1/rpc/execute_platform_command_v1" || !body.p_command_id) return fail(404);
    const key = profile.id + body.p_command_id;
    if (commands.has(key)) return send(200, commands.get(key));
    const result = modify(profile, body);
    if (!result) return fail(409);
    if (commands.size >= 128) commands.delete(commands.keys().next().value);
    commands.set(key, result);
    return send(200, result);
  }

  return {
    identityVerifier: { async verify(token, connectionId) {
      if (!token) return { userId: "guest:" + connectionId, authenticated: false };
      const profile = verifySession(token);
      if (!profile) throw Error("Unknown local preview session");
      return { userId: profile.id, authenticated: true };
    } },
    serve(req, res) { void handle(req, res).catch(() => { res.writeHead(400); res.end(); }); },
  };
}
