import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_TTL_MS = 8 * 60 * 60_000;

export type StaffRole = "owner" | "support" | "referee" | "effects" | "operations";
interface AdminSession {
  role: StaffRole;
  active?: () => boolean;
  username: string;
  expiresAt: number;
}

export interface AdminLoginResult {
  token: string;
  username: string;
  expiresAt: number;
}

const digestPattern = /^[^:\s]+:[a-f0-9]{64}$/i;

export function assertProductionOwner(){
  if(!/^[a-z0-9_-]{2,48}$/i.test(process.env.ADMIN_USERNAME??"")
    || !digestPattern.test(process.env.ADMIN_PASSWORD_SCRYPT??"")){
    throw Error("请先在服务端配置管理员名称和有效的 scrypt 摘要");
  }
}

function verifyScryptPassword(password: string, encoded: string): boolean {
  const [salt, expectedHex] = encoded.split(":");
  if (!digestPattern.test(encoded)) return false;
  const actual = scryptSync(password, salt, expectedHex.length / 2);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export class AdminAuthService {
  private readonly staff = new Map<string,{role:StaffRole; hash:string}>();
  private readonly username = process.env.ADMIN_USERNAME ?? "";
  private readonly passwordScrypt = process.env.ADMIN_PASSWORD_SCRYPT ?? "";
  private readonly sessions = new Map<string, AdminSession>();

  constructor() {
    for (const role of ["support","referee","effects","operations"] as const) {
      const prefix = "ADMIN_" + role.toUpperCase();
      const user = process.env[prefix + "_USERNAME"];
      const hash = process.env[prefix + "_PASSWORD_SCRYPT"];
      if (!user && !hash) continue;
      if (!user || !hash || !/^[a-z0-9_-]{2,48}$/i.test(user) || user === this.username || this.staff.has(user)
          || !digestPattern.test(hash)) throw Error("管理员分角色配置无效或重复：" + role);
      this.staff.set(user,{role,hash});
    }
  }

  get configured(): boolean {
    return Boolean((this.username && this.passwordScrypt) || this.staff.size);
  }

  login(username: string, password: string): AdminLoginResult | null {
    const entry = username && username === this.username ? {role:"owner" as const,hash:this.passwordScrypt} : this.staff.get(username);
    if (!entry || !verifyScryptPassword(password, entry.hash)) return null;
    return this.createSession(username,entry.role);
  }

  protected createSession(username:string,role:StaffRole,active?:()=>boolean):AdminLoginResult {
    this.prune();
    const token = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + SESSION_TTL_MS;
    this.sessions.set(token, { username, expiresAt, role, active });
    return { token, username, expiresAt };
  }

  authorize(header: string | undefined): AdminSession | null {
    const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session || session.expiresAt <= Date.now() || session.active?.()===false) {
      if (session) this.sessions.delete(token);
      return null;
    }
    return session;
  }

  logout(header: string | undefined): void {
    const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (token) this.sessions.delete(token);
  }

  private prune(): void {
    const now = Date.now();
    for (const [token, session] of this.sessions) if (session.expiresAt <= now || session.active?.()===false) this.sessions.delete(token);
  }
}
