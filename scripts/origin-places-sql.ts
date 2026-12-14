/**
 * Prints the INSERT statements for OriginGovernorate / OriginDistrict from prisma/data/egypt-districts.json
 * (source: docs/EGYPT_DISTRICTS.md). Used to write the origin_places migration; names are normalized with the
 * app's own normalizeArabic so duplicate checks in settings match.
 *
 *   npx tsx scripts/origin-places-sql.ts > out.sql
 */
import { readFileSync } from "node:fs";
import { normalizeArabic } from "../src/lib/arabic";

type Unit = { code: string; type: "MARKAZ" | "QISM" | "CITY"; name: string };
type Gov = { code: string; name: string; units: Unit[] };
const data = JSON.parse(readFileSync("prisma/data/egypt-districts.json", "utf8")) as { governorates: Gov[] };
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

const out: string[] = [];
out.push(`INSERT INTO "OriginGovernorate" ("code", "name", "nameNormalized", "sortOrder", "updatedAt") VALUES`);
out.push(
  data.governorates.map((g, i) => `  (${q(g.code)}, ${q(g.name)}, ${q(normalizeArabic(g.name))}, ${i + 1}, CURRENT_TIMESTAMP)`).join(",\n") + ";",
);
out.push("");
out.push(`INSERT INTO "OriginDistrict" ("governorateId", "code", "type", "name", "nameNormalized", "updatedAt")`);
out.push(`SELECT g."id", d."code", d."type"::"OriginDistrictType", d."name", d."nameNormalized", CURRENT_TIMESTAMP`);
out.push(`FROM (VALUES`);
out.push(
  data.governorates
    .flatMap((g) => g.units.map((u) => `  (${q(g.code)}, ${q(u.code)}, ${q(u.type)}, ${q(u.name)}, ${q(normalizeArabic(u.name))})`))
    .join(",\n"),
);
out.push(`) AS d("govCode", "code", "type", "name", "nameNormalized")`);
out.push(`JOIN "OriginGovernorate" g ON g."code" = d."govCode";`);
process.stdout.write(out.join("\n") + "\n");
