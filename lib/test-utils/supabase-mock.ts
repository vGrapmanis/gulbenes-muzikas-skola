// Minimal fake Supabase query builder for unit-testing server actions without
// a real database. Supports the small subset of the PostgREST chain our
// actions use: from().select()/.delete()/.update()/.insert(), .eq(), .in(),
// .single(), and awaiting the chain directly (thenable).

export type SupabaseOp = {
  type: 'select' | 'delete' | 'update' | 'insert';
  table: string;
  columns?: string;
  values?: unknown;
  filters: { eq: Array<[string, unknown]>; in: Array<[string, unknown[]]> };
  single: boolean;
};

export type SupabaseOpResult = { data?: unknown; error?: unknown };

const FAKE_ADMIN_USER = { id: 'test-admin', email: 'admin@test.local' };

// By default, requireAdmin() sees a signed-in admin so action tests can focus
// on business logic. Pass authUser: null to exercise the unauthenticated path,
// or isAdmin: false for a signed-in account that is not in public.admins.
export function createSupabaseMock(
  handler: (op: SupabaseOp) => SupabaseOpResult,
  options: { authUser?: typeof FAKE_ADMIN_USER | null; isAdmin?: boolean } = {}
) {
  const authUser = options.authUser === undefined ? FAKE_ADMIN_USER : options.authUser;
  const isAdmin = options.isAdmin ?? true;
  function builder(table: string) {
    const op: SupabaseOp = { type: 'select', table, filters: { eq: [], in: [] }, single: false };

    const chain = {
      select(columns?: string) {
        op.type = 'select';
        op.columns = columns;
        return chain;
      },
      delete() {
        op.type = 'delete';
        return chain;
      },
      update(values: unknown) {
        op.type = 'update';
        op.values = values;
        return chain;
      },
      insert(values: unknown) {
        op.type = 'insert';
        op.values = values;
        return chain;
      },
      eq(column: string, value: unknown) {
        op.filters.eq.push([column, value]);
        return chain;
      },
      in(column: string, values: unknown[]) {
        op.filters.in.push([column, values]);
        return chain;
      },
      single() {
        op.single = true;
        return chain;
      },
      then(
        onFulfilled?: ((value: SupabaseOpResult) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null
      ) {
        return Promise.resolve(handler(op)).then(onFulfilled, onRejected);
      },
    };

    return chain;
  }

  return {
    from: builder,
    async rpc(fn: string) {
      if (fn === 'is_admin') return { data: authUser ? isAdmin : false, error: null };
      return { data: null, error: { message: `unknown rpc ${fn}` } };
    },
    auth: {
      async signOut() {
        return { error: null };
      },
      async getUser() {
        return authUser
          ? { data: { user: authUser }, error: null }
          : { data: { user: null }, error: { message: 'not authenticated' } };
      },
    },
  };
}
