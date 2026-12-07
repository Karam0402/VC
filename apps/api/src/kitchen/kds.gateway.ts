import { Logger, type OnApplicationShutdown } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from "@nestjs/websockets";
import { PERMISSIONS } from "@erp/shared-types";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Namespace, Socket } from "socket.io";
import type { AccessTokenClaims } from "../auth/auth-context";
import { AuthStateService } from "../auth/auth-state.service";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { KitchenService } from "./kitchen.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Live updates for kitchen screens: `/kds` namespace under the API path (so the admin site's /api/v1 proxy carries it).
 * The client sends its access token in the handshake; only staff who can see the kitchen join their branch's room.
 */
@WebSocketGateway({ namespace: "/kds", path: "/api/v1/realtime", addTrailingSlash: false, cors: { origin: (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean), credentials: true } })
export class KdsGateway implements OnGatewayInit<Namespace>, OnGatewayConnection<Socket>, OnApplicationShutdown {
  private readonly logger = new Logger("KdsGateway");
  private readonly pubsub: RedisService[] = [];

  constructor(
    private readonly jwt: JwtService,
    private readonly authState: AuthStateService,
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly redis: RedisService,
  ) {}

  afterInit(server: Namespace) {
    // With several API containers, a ticket change on one must reach screens connected to another:
    // events are shared through Redis.
    const pub = this.redis.duplicate();
    const sub = this.redis.duplicate();
    this.pubsub.push(pub as RedisService, sub as RedisService);
    server.server.adapter(createAdapter(pub, sub));
    this.kitchen.attach(server);
  }

  /** After the socket server has closed (which unsubscribes through these connections). */
  async onApplicationShutdown() {
    await Promise.all(this.pubsub.map((c) => c.quit().catch(() => undefined)));
  }


  async handleConnection(client: Socket) {
    try {
      const token = typeof client.handshake.auth?.token === "string" ? client.handshake.auth.token : null;
      if (!token) throw new Error("no token");
      const claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, { algorithms: ["HS256"] });
      const state = await this.authState.get(claims.sub, claims.sid);
      if (!state || state.sessionRevoked || !state.active || state.type === "CUSTOMER") throw new Error("not allowed");
      const asked = typeof client.handshake.auth?.branchId === "string" && UUID.test(client.handshake.auth.branchId) ? client.handshake.auth.branchId : null;
      const branchId = asked ?? state.homeBranchId ?? (await this.prisma.branch.findFirst({ where: { deletedAt: null, isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
      if (!branchId) throw new Error("no branch");
      const perms = new Set([...state.globalPermissions, ...(state.branchPermissions[branchId] ?? [])]);
      if (!perms.has(PERMISSIONS.KITCHEN_VIEW)) throw new Error("no kitchen access");
      await client.join(`branch:${branchId}`);
      client.emit("ready", { branchId });
    } catch (e) {
      client.emit("denied", { message: "Sign in with a kitchen account to see live tickets" });
      this.logger.debug(`KDS socket refused: ${(e as Error).message}`);
      client.disconnect(true);
    }
  }
}
