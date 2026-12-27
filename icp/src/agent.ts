import { Actor, HttpAgent } from "@dfinity/agent";
import { AuthClient } from "@dfinity/auth-client";
import { Ed25519KeyIdentity, type Identity } from "@dfinity/identity";
import { II_POPUP_BLOCKED, watchWindowOpen } from "@/lib/ii-popup";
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
let authClient: AuthClient | null = null;
let authClientPromise: Promise<AuthClient> | null = null;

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

/** Create the Internet Identity client before the tap so `login()` can open a window in the same gesture. */
export function preloadAuthClient() {
  if (authClient) return Promise.resolve(authClient);
  if (!authClientPromise) {
    authClientPromise = AuthClient.create()
      .then((client) => {
        authClient = client;
        return client;
      })
      .catch((error) => {
        authClientPromise = null;
        throw error;
      });
  }
  return authClientPromise;
}

function identityProvider() {
  return local ? `http://${ids.ii}.localhost:4943` : "https://identity.ic0.app";
}

function loginWithClient(client: AuthClient) {
  const watch = watchWindowOpen(window.open.bind(window));
  const previousOpen = window.open;
  window.open = watch.open;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.open = previousOpen;
      window.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = window.setTimeout(() => {
      if (!watch.opened()) finish(new Error(II_POPUP_BLOCKED));
    }, 2500);
    try {
      void client.login({
        identityProvider: identityProvider(),
        onSuccess: () => finish(),
        onError: (error) => finish(new Error(error === "UserInterrupt" ? "Internet Identity was closed before sign-in finished." : error || "Internet Identity failed")),
      });
    } catch (error) {
      finish(error instanceof Error ? error : new Error("Internet Identity failed"));
      return;
    }
    window.open = previousOpen;
    if (watch.blocked()) finish(new Error(II_POPUP_BLOCKED));
  }).then(() => {
    identity = client.getIdentity();
    sessionStorage.removeItem("tpg-demo");
    resetActorCache();
  });
}

export async function signInDemo() {
  if (!localDemoAllowed()) throw new Error("The demo identity is only for a local replica.");
  identity = demoIdentity();
  sessionStorage.setItem("tpg-demo", "1");
  resetActorCache();
}

export function signInInternetIdentity() {
  if (authClient) return loginWithClient(authClient);
  return preloadAuthClient().then((client) => loginWithClient(client));
}

export async function restoreIdentity() {
  const previous = identity?.getPrincipal().toText() ?? null;
  if (sessionStorage.getItem("tpg-demo") === "1" && localDemoAllowed()) {
    identity = demoIdentity();
  } else {
    const client = await preloadAuthClient();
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
  const client = await preloadAuthClient();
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
