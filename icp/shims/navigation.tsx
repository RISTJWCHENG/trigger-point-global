import { useEffect, useState } from "react";

type State = { path: string; search: string };
const listeners = new Set<() => void>();

function read(): State {
  const url = new URL(window.location.href);
  return { path: url.pathname, search: url.search.replace(/^\?/, "") };
}

let state = typeof window === "undefined" ? { path: "/", search: "" } : read();

function emit() {
  listeners.forEach((listener) => listener());
}

export function go(href: string) {
  const url = new URL(href, window.location.origin);
  window.history.pushState({}, "", url.pathname + url.search);
  state = { path: url.pathname, search: url.search.replace(/^\?/, "") };
  emit();
}

export function useRouter() {
  const [, bump] = useState(0);
  useEffect(() => {
    const listener = () => bump((value) => value + 1);
    listeners.add(listener);
    const onPop = () => {
      state = read();
      emit();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  return {
    push: (href: string) => go(href),
    refresh: () => emit(),
  };
}

export function useRevision() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const listener = () => setRevision((value) => value + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return revision;
}

export function usePathname() {
  useRouter();
  return state.path;
}

export function useSearchParams() {
  useRouter();
  return [new URLSearchParams(state.search)] as const;
}
