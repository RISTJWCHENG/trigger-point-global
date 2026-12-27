import { Actor, HttpAgent } from "@dfinity/agent";
import { AuthClient } from "@dfinity/auth-client";
import { Ed25519KeyIdentity, type Identity } from "@dfinity/identity";
import { ledgerIdl, marketIdl, routerIdl, socialIdl } from "./idl";

export const host = import.meta.env.VITE_HOST || "http://127.0.0.1:4943";
export const ids = {
  router: import.meta.env.VITE_ROUTER_ID || "",
  market: import.meta.env.VITE_MARKET_ID || "",
  ledger: import.meta.env.VITE_LEDGER_ID || "",
  ii: import.meta.env.VITE_II_ID || "rdmx6-jaaaa-aaaaa-aaadq-cai",
  social: import.meta.env.VITE_SOCIAL_ID || "",
};

const local = host.includes("127.0.0.1") || host.includes("localhost");

export function demoIdentity(): Identity {
  const seed = new Uint8Array(32);
  seed[0] = 14;
  seed[1] = 7;
  return Ed25519KeyIdentity.generate(seed);
}

export function localDemoAllowed() {
  const hostName = window.location.hostname;
  return hostName === "localhost" || hostName.endsWith(".localhost") || hostName === "127.0.0.1";
}

let identity: Identity | null = null;

type ActorBundle = {
  router: any;
  market: any;
  ledger: any;
  social: any;
};

let anonymousBundle: Promise<ActorBundle> | null = null;
let authenticatedBundle: Promise<ActorBundle> | null = null;
let authenticatedPrincipal: string | null = null;

export function currentIdentity() {
  return identity;
}

export function resetActorCache() {
  authenticatedBundle = null;
  authenticatedPrincipal = null;
}

async function makeAgent(next?: Identity | null) {
  const http = await HttpAgent.create(next ? { host, identity: next } : { host });
  if (local) await http.fetchRootKey();
  return http;
}

function bindActors(http: HttpAgent): ActorBundle {
  return {
    router: Actor.createActor(routerIdl, { agent: http, canisterId: ids.router }),
    market: Actor.createActor(marketIdl, { agent: http, canisterId: ids.market }),
    ledger: Actor.createActor(ledgerIdl, { agent: http, canisterId: ids.ledger }),
    social: ids.social ? Actor.createActor(socialIdl, { agent: http, canisterId: ids.social }) : null,
  };
}

export async function signInDemo() {
  if (!localDemoAllowed()) throw new Error("The demo identity is only for a local replica.");
  identity = demoIdentity();
  sessionStorage.setItem("tpg-demo", "1");
  resetActorCache();
}

export async function signInInternetIdentity() {
  const client = await AuthClient.create();
  const provider = local ? `http://${ids.ii}.localhost:4943` : "https://identity.ic0.app";
  await new Promise<void>((resolve, reject) => {
    void client.login({
      identityProvider: provider,
      onSuccess: () => resolve(),
      onError: (error) => reject(new Error(error || "Internet Identity failed")),
    });
  });
  identity = client.getIdentity();
  sessionStorage.removeItem("tpg-demo");
  resetActorCache();
}

export async function restoreIdentity() {
  const previous = identity?.getPrincipal().toText() ?? null;
  if (sessionStorage.getItem("tpg-demo") === "1" && localDemoAllowed()) {
    identity = demoIdentity();
  } else {
    const client = await AuthClient.create();
    if (await client.isAuthenticated()) identity = client.getIdentity();
    else identity = null;
  }
  const next = identity?.getPrincipal().toText() ?? null;
  if (previous !== next) resetActorCache();
}

export async function signOut() {
  identity = null;
  sessionStorage.removeItem("tpg-demo");
  resetActorCache();
  const client = await AuthClient.create();
  await client.logout();
}

export async function actors() {
  if (!identity) throw new Error("Sign in first");
  const principal = identity.getPrincipal().toText();
  if (!authenticatedBundle || authenticatedPrincipal !== principal) {
    authenticatedPrincipal = principal;
    const current = identity;
    authenticatedBundle = makeAgent(current)
      .then(bindActors)
      .catch((error) => {
        authenticatedBundle = null;
        authenticatedPrincipal = null;
        throw error;
      });
  }
  return authenticatedBundle;
}

export async function anonymousActors() {
  if (!anonymousBundle) {
    anonymousBundle = makeAgent()
      .then(bindActors)
      .catch((error) => {
        anonymousBundle = null;
        throw error;
      });
  }
  return anonymousBundle;
}

export async function readActors() {
  return identity ? actors() : anonymousActors();
}
