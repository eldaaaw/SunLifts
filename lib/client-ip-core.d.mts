import type { IncomingMessage } from "node:http";

export declare const CLIENT_IP_HEADER: "x-elev-client-ip";
export declare const SHIM_HEADER: "x-elev-shim";
export declare const SHIM_ENV: "ELEV_SHIM_TOKEN";

export type TrustedProxies = { entries: string[]; has(ip: string | undefined | null): boolean };
export type ResolvedClient = { ip: string; proto: "http" | "https"; proxied: boolean };
type HeaderBag = Record<string, string | string[] | undefined>;

export declare function normalizeIp(raw: unknown): string;
export declare function parseTrustedProxies(raw: string | undefined | null): TrustedProxies;
export declare function resolveClient(args: { peer: string | undefined | null; headers: HeaderBag; trusted: TrustedProxies; encrypted?: boolean }): ResolvedClient;
export declare function prepareRequest(req: IncomingMessage, opts: { trusted: TrustedProxies; token: string }): ResolvedClient;
