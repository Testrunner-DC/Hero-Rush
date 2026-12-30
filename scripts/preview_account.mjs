// In-memory fixture for scripts/preview_local.mjs only. No external client or database.
import {AdminAuthService} from "../server/dist/admin/adminAuth.js";
import {previewSocial} from "./preview_social.mjs";
import { randomUUID } from "node:crypto";

const now = () => new Date().toISOString();
export function assertLocalPreview(origin){
  if (origin !== `http://127.0.0.1:${Number(process.env.HRA_PREVIEW_PORT ?? 5177)}` || process.env.NODE_ENV === "production") throw Error("Local preview only");
}
export function previewAccounts(origin) {
  assertLocalPreview(origin);
  const profiles = new Map(), sessions = new Map(), decks = new Map(), favorites = new Map();
  let social, reviewInvitation,trialStore;
  const equippedAvatar=async id=>(await trialStore?.rewards?.load(id))?.inventory?.equipped?.avatar;
  const activity = new Map(), examples = new Set();
  function eventsFor(deckId) {
    if (!activity.has(deckId)) activity.set(deckId,{like:new Set(),track:new Set(),view:new Set(),copy:new Set()});
    return activity.get(deckId);
  }
  function report(id,userId) {
    const row=decks.get(id);
    if(!row?.is_published) return;
    const all=eventsFor(id), example=examples.has(id);
    const versions=[...decks.values()].filter(d=>d.series_id===row.series_id && d.is_published)
      .map(({id,revision})=>({id,revision})).reverse();
    return {versions,mine:Object.keys(all).filter(k=>all[k].has(userId)),
      views:all.view.size,copies:all.copy.size,likes:all.like.size,
      samples:example?12:0,wins:example?7:null,
      groups:example?[{opponent:"美队应对",n:7,wins:4},{opponent:"钢铁侠装甲",n:5,wins:3}]:[]};
  }
  const avatars = new Map(), commands = new Map();
  for (const name of ["preview", "rival", "orion", "lyra", "atlas", "nova", "echo", "vega", "selene", "luna", "kai", "ash", "ray", "max"]) {
    const id = randomUUID();
    profiles.set(id, { id, email: name + "@users.hero-rush.local", nickname: name === "preview" ? "Admin" : name[0].toUpperCase()+name.slice(1),
      bio: name==="preview"?"本地审阅账号 · 练习组牌与对战复盘":"", avatar_url: null, version: 1, created_at: now(), updated_at: now() });
  }
  const ownerId=[...profiles.values()].find(p=>p.email==="preview@users.hero-rush.local").id;
  const adminAuth=new class extends AdminAuthService {
    issueForPlayer(token){
      const active=()=>sessions.get(token)?.interactive===true && verifySession(token)?.id===ownerId;
      if(!active())return null;
      const prior=sessions.get(token).admin;
      if(prior && this.authorize("Bearer "+prior.token))return prior;
      return sessions.get(token).admin=this.createSession("Admin","owner",active);
    }
  }();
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
      const deck = { id: randomUUID(), series_id:randomUUID(), revision:1, user_id: id, title: data.title, description: data.description,
        cards_json: data.cardsJson, is_published: data.isPublished === true, version: 1, created_at: now(), updated_at: now() };
      decks.set(deck.id, deck);
      return deck;
    }
    const deck = decks.get(data.deckId);
    if (!deck) return;
    if (kind==="deck.revise" && deck.user_id===id && decks.size<100 && deck.revision===version &&
        ![...decks.values()].some(row=>row.series_id===deck.series_id && row.revision>version)) {
      const next={...deck,id:randomUUID(),revision:version+1,cards_json:data.cardsJson,
        title:data.title,description:data.description,created_at:now(),updated_at:now()};
      decks.set(next.id,next);
      return next;
    }
    if(kind==="deck.engage" && deck.is_published && deck.revision===version && data.actor===id
        && ["like","track","view","copy"].includes(data.event)) {
      const group=eventsFor(deck.id)[data.event];
      if (data.event==="track" && data.enabled) for(const prior of activity.values()) prior.track.delete(id);
      if(data.enabled) group.add(id); else group.delete(id);
      return {ok:true};
    }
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
    if (req.socket.remoteAddress !== "127.0.0.1" || req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.method !== "GET" && (req.method !== "POST" || req.headers.origin !== origin))) return fail(403);
    const { pathname, searchParams } = new URL(req.url, origin);
    const path = pathname.slice("/__preview/".length);
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    const profile = verifySession(token);
    if (req.method === "GET") {
      if (path === "rest/v1/decks") {
        const mine = searchParams.has("user_id");
        const requested=searchParams.get("id");
        const rows = [...decks.values()].reverse().filter(d => (!requested || requested==="eq."+d.id) &&
          (mine ? d.user_id === profile?.id && searchParams.get("user_id")==="eq."+profile.id : d.is_published));
        return send(200, await Promise.all(rows.map(async d => ({ ...d, users: { nickname: profiles.get(d.user_id).nickname,
          avatar_url: profiles.get(d.user_id).avatar_url, equipped_avatar:await equippedAvatar(d.user_id) } }))));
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
    if(path==="admin/session"){
      const session=adminAuth.issueForPlayer(token);
      return session ? send(200,session) : fail(403);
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
      if (!player || !["preview","rival"].includes(player.email.split("@")[0]) || body.password !== "preview-only") return fail(401);
      const access_token = randomUUID();
      for (const [key,s] of sessions) if (s.expires<=Date.now()) sessions.delete(key);
      if (sessions.size >= 128) sessions.delete(sessions.keys().next().value);
      sessions.set(access_token, { id: player.id, interactive:true, expires: Date.now() + 86400000 });
      return send(200, { access_token, token_type: "bearer", expires_in: 86400, refresh_token: randomUUID(), user: user(player) });
    }
    if (!profile) return fail(401);
    if(path==="rest/v1/rpc/social_v2"&&social) {
      if (body.p?.action==="list" && !body.p.game && profile.email.startsWith("preview@") && reviewInvitation)
        await reviewInvitation();
      const result=await social(profile.id,body.p);
      if(result?.links)await Promise.all(result.links.map(async link=>{link.avatar=await equippedAvatar(link.id);}));
      if(result?.messages){
        const senders=[...new Set(result.messages.map(m=>m.sender))];
        const looks=new Map(await Promise.all(senders.map(async id=>[id,await equippedAvatar(id)])));
        for(const m of result.messages)m.avatar=looks.get(m.sender);
      }
      return send(200,result);
    }
    if (path==="rest/v1/rpc/deck_report") return send(200,report(body.p_id,profile.id)??null);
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
    adminAuth,
    attachSocial(store){ trialStore=store;social=previewSocial(profiles,store); },
    async seedSocial(roomCode){
      const admin=this.player("preview").id;
      const nova=this.player("nova").id;
      const call=(actor,action,data={})=>social(actor,{actor,action,...data});
      for(const name of ["nova","orion","atlas"]){
        const id=this.player(name).id;
        await call(id,"request",{body:admin});
        if(name!=="atlas") await call(admin,"approve",{peer:id});
      }
      await call(admin,"request",{body:this.player("vega").id});
      await call(nova,"send",{peer:admin,key:randomUUID(),body:"上次先锋区那次拦截很精彩。再来一局吗？"});
      await call(admin,"send",{peer:nova,key:randomUUID(),body:"好，我换一副卡组。"});
      await call(this.player("orion").id,"send",{peer:admin,key:randomUUID(),body:"我在公开桌练习，欢迎来观战。"});
      let sent;
      // Start the normal five-minute timer on the first inbox visit, once per preview.
      reviewInvitation=()=>sent??=call(nova,"invite",{peer:admin,key:randomUUID(),body:roomCode});
      return {
        presence:()=>call(nova,"ping"),
        greeting:game=>call(nova,"send",{game,key:randomUUID(),body:"准备好了，祝你好运！"}),
      };
    },
    issueBotToken(name) {
      for(const [key,s] of sessions)if(s.expires<=Date.now())sessions.delete(key);
      const token=randomUUID();
      sessions.set(token,{id:this.player(name).id,expires:Date.now()+60000});
      return token;
    },
    player(name) { return [...profiles.values()].find(p => p.email.startsWith(name + "@")); },
    publish(name, title, entries, favorite) {
      const author=this.player(name);
      const data={title,description:"本地审阅示例 · 前两回合优先展开侧翼，保留应对牌保护先锋。",cardsJson:JSON.stringify(entries)};
      const create=(isPublished)=>modify(author,{p_kind:"deck.create",p_payload:{...data,isPublished}});
      const revise=(prior)=>modify(author,{p_kind:"deck.revise",p_expected_version:prior.revision,p_payload:{
        ...data,deckId:prior.id,cardsJson:JSON.stringify(entries.map(e=>e.card_no.endsWith("-019")?{...e,card_no:"SD04-019"}:e))}});
      const deck=name==="preview"?revise(create(true)):create(true);
      if(name==="preview") revise(create(false));
      examples.add(deck.id);
      const events=eventsFor(deck.id);
      [...profiles.keys()].slice(1).forEach((uid,i)=>{
        events.view.add(uid);
        if(i<4) events.like.add(uid);
        if(i<2) events.copy.add(uid);
      });
      if (favorite) modify(this.player("preview"),{p_kind:"favorite.set",p_payload:{deckId:deck.id,favorite:true}});
    },
    identityVerifier: { async verify(token, connectionId) {
      if (!token) return { userId: "guest:" + connectionId, authenticated: false };
      const profile = verifySession(token);
      if (!profile) throw Error("Unknown local preview session");
      return { userId: profile.id, displayName: profile.nickname, authenticated: true };
    } },
    serve(req, res) { void handle(req, res).catch(() => { res.writeHead(400); res.end(); }); },
  };
}
