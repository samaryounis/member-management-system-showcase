import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { whereToSql } from "./where-sql";

/**
 * "الأقرب للبحث" (SPEC §7): members ordered by how well their name matches the typed words. Prisma can't order by an
 * expression, so the ids of ONE page are ranked in SQL; the caller then loads those rows with Prisma.
 * The filters come from the same where object, translated by where-sql.ts.
 */

/**
 * Ids of one page, best match first. `words` = nameWords(query): normalized, in the typed order, without LIKE specials.
 *
 * `n` = the name with compound names joined («عبد الله» = one word), so "2nd name" really is the father.
 * `p` = " first  second  third ": every word has its own spaces, so ' w ' matches whole words only.
 */
export async function relevanceIds(where: Prisma.MemberWhereInput, words: string[], page: { skip: number; take: number }): Promise<string[]> {
  const first = words[0]!;
  const whole = ` ${words.join("  ")} `; // the words as consecutive whole words
  const inOrder = `${words.map((w) => ` ${w} `).join("%")}%`; // whole words in this order, others may be between them
  const each = (pattern: (w: string) => string) => Prisma.join(words.map((w) => Prisma.sql`r1.p LIKE ${pattern(w)}`), " AND ");

  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT m."id"
    FROM "Member" m
    CROSS JOIN LATERAL (SELECT regexp_replace(m."nameNormalized", '(^| )(عبد|ابو) ', '\\1\\2', 'g') AS n) r0
    CROSS JOIN LATERAL (SELECT ' ' || replace(r0.n, ' ', '  ') || ' ' AS p) r1
    CROSS JOIN LATERAL (SELECT CASE
      WHEN r0.n = ${words.join(" ")} THEN 0                    -- the full name
      WHEN r1.p LIKE ${`${whole}%`} THEN 1                     -- starts with exactly these words
      WHEN r1.p LIKE ${`${whole.trimEnd()}%`} AND r1.p LIKE ${` ${first} %`} THEN 2 -- same, last word still being typed
      WHEN r1.p LIKE ${inOrder} THEN 3                         -- first name, then the other words in order
      WHEN r1.p LIKE ${` ${first} %`} THEN 4                   -- first name, the other words anywhere
      WHEN r1.p LIKE ${` ${first}%`} THEN 5                    -- first name starts with it
      WHEN r1.p LIKE ${`%${whole}%`} THEN 6                    -- father, grandfather, 4th name … (by position, below)
      WHEN ${each((w) => `% ${w} %`)} THEN 7                   -- all whole words, another order
      WHEN ${each((w) => `% ${w}%`)} THEN 8                    -- words that start with it
      ELSE 9 END AS tier) r2                                   -- inside a word
    WHERE ${whereToSql(where)}
    ORDER BY r2.tier,
      CASE WHEN r2.tier = 6 THEN cardinality(string_to_array(left(r1.p, strpos(r1.p, ${whole}::text)), '  ')) ELSE 0 END,
      m."nameNormalized", m."id"
    LIMIT ${page.take} OFFSET ${page.skip}`;
  return rows.map((r) => r.id);
}
