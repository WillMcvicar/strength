// drizzle-kit's `.sql` migrations are inlined as strings by babel-plugin-inline-import (§4.6).
declare module '*.sql' {
  const sql: string;
  export default sql;
}

// THIRD_PARTY_NOTICES.md is inlined the same way, for Settings → About (DESIGN §7.14).
declare module '*.md' {
  const markdown: string;
  export default markdown;
}
