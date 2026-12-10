import { IDL } from "@dfinity/candid";

const result = (ok: unknown) => IDL.Variant({ Ok: ok as never, Err: IDL.Text });

export const routerIdl = ({ IDL }: { IDL: typeof import("@dfinity/candid").IDL }) => {
  const SearchHit = IDL.Record({
    slug: IDL.Text,
    question: IDL.Text,
    topic: IDL.Text,
    probability: IDL.Float64,
    volume: IDL.Float64,
    close_at_ms: IDL.Nat64,
    shard: IDL.Principal,
  });
  const Registry = IDL.Record({
    market_shards: IDL.Vec(IDL.Principal),
    ledger_shards: IDL.Vec(IDL.Principal),
    markets: IDL.Nat32,
    alert: IDL.Text,
    cycles: IDL.Nat,
  });
  return IDL.Service({
    registry: IDL.Func([], [Registry], ["query"]),
    search: IDL.Func([IDL.Text, IDL.Text, IDL.Text, IDL.Nat32, IDL.Nat32], [IDL.Vec(SearchHit)], ["query"]),
    ledger_for: IDL.Func([IDL.Principal], [result(IDL.Principal)], ["query"]),
    route_new_market: IDL.Func([], [result(IDL.Principal)], []),
  });
};

const Share = IDL.Record({ user: IDL.Principal, amount: IDL.Float64 });
const Market = IDL.Record({
  slug: IDL.Text,
  question: IDL.Text,
  description: IDL.Text,
  topic: IDL.Text,
  yes: IDL.Float64,
  no: IDL.Float64,
  p: IDL.Float64,
  probability: IDL.Float64,
  volume: IDL.Float64,
  pot: IDL.Float64,
  ante: IDL.Float64,
  traders: IDL.Nat32,
  close_at_ms: IDL.Nat64,
  created_at_ms: IDL.Nat64,
  resolution: IDL.Opt(IDL.Text),
  creator: IDL.Principal,
  creator_name: IDL.Text,
  version: IDL.Nat64,
  shares_yes: IDL.Vec(Share),
  shares_no: IDL.Vec(Share),
});

export const marketIdl = ({ IDL }: { IDL: typeof import("@dfinity/candid").IDL }) =>
  IDL.Service({
    get_market: IDL.Func([IDL.Text], [IDL.Opt(Market)], ["query"]),
    list_markets: IDL.Func([IDL.Nat32, IDL.Nat32], [IDL.Vec(Market)], ["query"]),
    create_binary: IDL.Func(
      [IDL.Text, IDL.Text, IDL.Text, IDL.Text, IDL.Float64, IDL.Float64, IDL.Nat64],
      [result(IDL.Text)],
      [],
    ),
    buy: IDL.Func([IDL.Text, IDL.Text, IDL.Float64, IDL.Text], [result(IDL.Text)], []),
    sell: IDL.Func([IDL.Text, IDL.Text, IDL.Float64, IDL.Text], [result(IDL.Text)], []),
    usage: IDL.Func([], [IDL.Record({ markets: IDL.Nat32, stable_bytes: IDL.Nat64, cycles: IDL.Nat, schema: IDL.Nat32 })], ["query"]),
  });

export const ledgerIdl = ({ IDL }: { IDL: typeof import("@dfinity/candid").IDL }) =>
  IDL.Service({
    open_account: IDL.Func([], [IDL.Float64], []),
    my_balance: IDL.Func([], [IDL.Float64], ["query"]),
    claim_bonus: IDL.Func([], [result(IDL.Float64)], []),
  });
