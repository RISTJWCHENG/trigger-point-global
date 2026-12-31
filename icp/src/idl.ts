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
    am_operator: IDL.Func([], [IDL.Bool], ["query"]),
    search: IDL.Func([IDL.Text, IDL.Text, IDL.Text, IDL.Nat32, IDL.Nat32], [IDL.Vec(SearchHit)], ["query"]),
    search_feed: IDL.Func(
      [IDL.Text, IDL.Text, IDL.Text, IDL.Text, IDL.Text, IDL.Float64, IDL.Float64, IDL.Float64, IDL.Float64, IDL.Nat64, IDL.Nat64, IDL.Nat32, IDL.Nat32],
      [IDL.Vec(IDL.Record({
        slug: IDL.Text,
        question: IDL.Text,
        topic: IDL.Text,
        kind: IDL.Text,
        probability: IDL.Float64,
        volume: IDL.Float64,
        liquidity: IDL.Float64,
        close_at_ms: IDL.Nat64,
        resolution: IDL.Text,
        creator: IDL.Text,
        shard: IDL.Principal,
      }))],
      ["query"],
    ),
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
    create_choice: IDL.Func(
      [IDL.Text, IDL.Text, IDL.Text, IDL.Text, IDL.Text, IDL.Vec(IDL.Text), IDL.Vec(IDL.Float64), IDL.Float64, IDL.Nat64],
      [result(IDL.Text)],
      [],
    ),
    place_limit: IDL.Func([IDL.Text, IDL.Text, IDL.Float64, IDL.Float64, IDL.Text], [result(IDL.Text)], []),
    cancel_limit: IDL.Func([IDL.Text, IDL.Text], [result(IDL.Text)], []),
    resolve_market: IDL.Func([IDL.Text, IDL.Text], [result(IDL.Text)], []),
    activity: IDL.Func([IDL.Text], [IDL.Record({
      kind: IDL.Text,
      answers: IDL.Vec(IDL.Record({ id: IDL.Text, text: IDL.Text, pool: IDL.Float64, probability: IDL.Float64 })),
      points: IDL.Vec(IDL.Record({ t: IDL.Nat64, p: IDL.Float64 })),
      trades: IDL.Vec(IDL.Record({
        id: IDL.Text, user: IDL.Principal, name: IDL.Text, outcome: IDL.Text, side: IDL.Text,
        amount: IDL.Float64, shares: IDL.Float64, before: IDL.Float64, after: IDL.Float64, at: IDL.Nat64,
      })),
      orders: IDL.Vec(IDL.Record({ id: IDL.Text, user: IDL.Principal, outcome: IDL.Text, limit_prob: IDL.Float64, remaining: IDL.Float64, status: IDL.Text })),
      books: IDL.Vec(IDL.Record({ user: IDL.Principal, side: IDL.Text, shares: IDL.Float64, invested: IDL.Float64 })),
    })], ["query"]),
    my_trading_balance: IDL.Func([], [IDL.Float64], ["query"]),
    deposit_trading_balance: IDL.Func([IDL.Float64, IDL.Text], [result(IDL.Float64)], []),
    withdraw_trading_balance: IDL.Func([IDL.Float64, IDL.Text], [result(IDL.Float64)], []),
    my_positions: IDL.Func([], [IDL.Vec(IDL.Record({
      slug: IDL.Text, question: IDL.Text, topic: IDL.Text, kind: IDL.Text, side: IDL.Text,
      shares: IDL.Float64, invested: IDL.Float64, probability: IDL.Float64, resolved: IDL.Bool,
    }))], ["query"]),
    rename_mine: IDL.Func([IDL.Text], [result(IDL.Nat32)], []),
    usage: IDL.Func([], [IDL.Record({ markets: IDL.Nat32, stable_bytes: IDL.Nat64, cycles: IDL.Nat, schema: IDL.Nat32 })], ["query"]),
  });

export const socialIdl = ({ IDL }: { IDL: typeof import("@dfinity/candid").IDL }) => {
  const Comment = IDL.Record({
    id: IDL.Text, slug: IDL.Text, author: IDL.Text, body: IDL.Text, parent: IDL.Text, at: IDL.Nat64,
  });
  const Note = IDL.Record({
    id: IDL.Text, kind: IDL.Text, title: IDL.Text, body: IDL.Text, href: IDL.Text, read: IDL.Bool, at: IDL.Nat64,
  });
  return IDL.Service({
    add_comment: IDL.Func([IDL.Text, IDL.Text, IDL.Text], [result(Comment)], []),
    list_comments: IDL.Func([IDL.Text], [IDL.Vec(Comment)], ["query"]),
    cast_vote: IDL.Func([IDL.Text, IDL.Text], [IDL.Nat32], []),
    poll_tally: IDL.Func([IDL.Text, IDL.Vec(IDL.Text)], [IDL.Vec(IDL.Tuple(IDL.Text, IDL.Nat32))], ["query"]),
    follow: IDL.Func([IDL.Text, IDL.Bool], [IDL.Bool], []),
    bookmark: IDL.Func([IDL.Text], [IDL.Bool], []),
    my_notifications: IDL.Func([], [IDL.Vec(Note)], ["query"]),
    mark_read: IDL.Func([IDL.Text], [IDL.Nat32], []),
    unread: IDL.Func([], [IDL.Nat32], ["query"]),
    file_flag: IDL.Func([IDL.Text, IDL.Text], [IDL.Variant({ Ok: IDL.Null, Err: IDL.Text })], []),
    file_dispute: IDL.Func([IDL.Text, IDL.Text], [IDL.Variant({ Ok: IDL.Null, Err: IDL.Text })], []),
    set_alert: IDL.Func([IDL.Text, IDL.Text, IDL.Float64], [IDL.Variant({ Ok: IDL.Null, Err: IDL.Text })], []),
    alerts_for: IDL.Func([IDL.Text], [IDL.Vec(IDL.Record({ slug: IDL.Text, direction: IDL.Text, threshold: IDL.Float64, active: IDL.Bool }))], ["query"]),
    note_price: IDL.Func([IDL.Text, IDL.Float64, IDL.Float64, IDL.Text], [IDL.Nat32], []),
    status: IDL.Func([], [IDL.Text], ["query"]),
    usage: IDL.Func([], [IDL.Record({ notes: IDL.Nat32, stable_bytes: IDL.Nat64, cycles: IDL.Nat, schema: IDL.Nat32 })], ["query"]),
  });
};

export const ledgerIdl = ({ IDL }: { IDL: typeof import("@dfinity/candid").IDL }) =>
  IDL.Service({
    open_account: IDL.Func([], [IDL.Float64], []),
    my_balance: IDL.Func([], [IDL.Float64], ["query"]),
    set_name: IDL.Func([IDL.Text], [IDL.Variant({ Ok: IDL.Null, Err: IDL.Text })], []),
    name_of: IDL.Func([IDL.Principal], [IDL.Text], ["query"]),
    set_handle: IDL.Func([IDL.Text], [IDL.Variant({ Ok: IDL.Null, Err: IDL.Text })], []),
    handle_of: IDL.Func([IDL.Principal], [IDL.Text], ["query"]),
    rotate_api_key: IDL.Func([], [result(IDL.Text)], []),
    revoke_api_key: IDL.Func([], [], []),
    api_key_tail: IDL.Func([], [IDL.Text], ["query"]),
    principal_for_key: IDL.Func([IDL.Text], [IDL.Opt(IDL.Principal)], ["query"]),
    claim_bonus: IDL.Func([], [result(IDL.Float64)], []),
    usage: IDL.Func([], [IDL.Record({ users: IDL.Nat32, stable_bytes: IDL.Nat64, cycles: IDL.Nat, schema: IDL.Nat32 })], ["query"]),
  });
