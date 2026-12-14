import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDate } from "../../src/lib/dates";
import { CHANGE_LOG_VALUE_FIELDS, diffMember, named, plain } from "../../src/lib/member-history";
import { parseMemberForm, type MemberFormInput, CONSENT_BEFORE_BIRTH } from "../../src/lib/validation/member";

// Synthetic, format-valid IDs (serial starts with 99, SPEC §13): born 1990-01-15, Asyut (25).
const MALE_ID = "29001152599133";
const FEMALE_ID = "29001152599123";
const TODAY = makeDate(2026, 12, 9)!;

const base: MemberFormInput = {
  fullName: "محمد أحمد علي حسن",
  nationalId: MALE_ID,
  partyCode: "048213",
  phone: "01012345678",
  originGovernorateId: "18",
  originDistrictId: "200",
  centerId: "3",
  positionId: "1",
  occupationStatus: "NOT_WORKING",
  joinDate: "2020-05-01",
  consentDate: "2020-05-01",
  consentMethod: "PAPER_FORM",
  formType: "FIRST_TIME",
};

function errorsOf(input: MemberFormInput, mode: "create" | "edit" = "create") {
  const r = parseMemberForm(input, mode, TODAY);
  return r.ok ? {} : r.errors;
}

test("valid form: cleaned values, birth date and gender from the national ID", () => {
  const r = parseMemberForm({ ...base, fullName: "  محمد   أحمد علي  حسن ", partyCode: "٠٤٨٢١٣", phone: "+20 101 234 5678" }, "create", TODAY);
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  assert.equal(r.data.fullName, "محمد أحمد علي حسن");
  assert.equal(r.data.partyCode, "048213");
  assert.equal(r.data.phone, "01012345678");
  assert.equal(r.data.gender, "MALE");
  assert.equal(r.data.birthDate?.toISOString().slice(0, 10), "1990-01-15");
  assert.equal(parseMemberForm({ ...base, nationalId: FEMALE_ID }, "create", TODAY).ok && "ok", "ok");
});

test("name: at least 3 words, letters only", () => {
  assert.ok(errorsOf({ ...base, fullName: "محمد أحمد" }).fullName);
  assert.ok(errorsOf({ ...base, fullName: "محمد أحمد 123" }).fullName);
  assert.ok(errorsOf({ ...base, fullName: "محمد أحمد <علي>" }).fullName);
  assert.equal(errorsOf({ ...base, fullName: "Mohamed Ahmed Ali" }).fullName, undefined);
});

test("national ID required on create, optional (= keep) on edit; invalid IDs rejected", () => {
  assert.ok(errorsOf({ ...base, nationalId: "" }).nationalId);
  const edit = parseMemberForm({ ...base, nationalId: "" }, "edit", TODAY);
  assert.ok(edit.ok);
  assert.equal(edit.data.nationalId, null);
  assert.ok(errorsOf({ ...base, nationalId: "19001152599133" }).nationalId, "bad century");
  assert.ok(errorsOf({ ...base, nationalId: "29013152599133" }).nationalId, "month 13");
  assert.ok(errorsOf({ ...base, nationalId: "29001159999133" }).nationalId, "governorate 99");
});

test("party code uses PARTY_CODE_PATTERN; phones must be Egyptian mobiles", () => {
  assert.ok(errorsOf({ ...base, partyCode: "48213" }).partyCode);
  assert.ok(errorsOf({ ...base, partyCode: "AST-001" }).partyCode);
  assert.ok(errorsOf({ ...base, phone: "0131234567" }).phone);
  assert.ok(errorsOf({ ...base, phone2: "123" }).phone2);
});

test("occupation: required fields per status, other fields cleared", () => {
  assert.ok(errorsOf({ ...base, occupationStatus: "EMPLOYED" }).jobTitle);
  assert.ok(errorsOf({ ...base, occupationStatus: "RETIRED" }).jobTitle);
  assert.ok(errorsOf({ ...base, occupationStatus: "STUDENT" }).academicYear);
  assert.ok(errorsOf({ ...base, occupationStatus: "STUDENT", academicYear: "8" }).academicYear);
  assert.ok(errorsOf({ ...base, occupationStatus: "GRADUATE", graduationYear: "2030" }).graduationYear);
  const r = parseMemberForm({ ...base, occupationStatus: "STUDENT", academicYear: "2", jobTitle: "مهندس", university: "أسيوط" }, "create", TODAY);
  assert.ok(r.ok);
  assert.equal(r.data.jobTitle, null, "job title doesn't apply to a student");
  assert.equal(r.data.university, "أسيوط");
  assert.equal(r.data.academicYear, 2);
});

test("dates: join date not in the future, member 18+ at join date", () => {
  assert.ok(errorsOf({ ...base, joinDate: "2027-01-01" }).joinDate);
  assert.ok(errorsOf({ ...base, joinDate: "2007-06-01" }).joinDate, "17 years old");
  assert.equal(errorsOf({ ...base, joinDate: "2008-01-15" }).joinDate, undefined, "exactly 18");
});

test("consent: required on create, both-or-neither, not in the future; may stay empty on edit", () => {
  assert.ok(errorsOf({ ...base, consentDate: "", consentMethod: "" }).consentDate);
  assert.ok(errorsOf({ ...base, consentMethod: "" }).consentMethod);
  assert.ok(errorsOf({ ...base, consentDate: "2027-01-01" }).consentDate);
  assert.ok(parseMemberForm({ ...base, consentDate: "", consentMethod: "" }, "edit", TODAY).ok);
  assert.ok(errorsOf({ ...base, consentDate: "", consentMethod: "PAPER_FORM" }, "edit").consentDate);
});

test("change log diff: values only for allow-listed fields; unknown fields are sensitive", () => {
  const before = {
    positionId: named(1, "عضو"),
    phone: plain("01012345678"),
    fullName: plain("محمد أحمد علي"),
    status: plain("ACTIVE"),
    futureField: plain("x"),
  };
  const after = {
    positionId: named(2, "أمين مركز"),
    phone: plain("01112345678"),
    fullName: plain("محمد أحمد علي"),
    status: plain("INACTIVE"),
    futureField: plain("y"),
  };
  const d = diffMember(before, after);
  assert.deepEqual(d, [
    { field: "positionId", oldValue: "عضو", newValue: "أمين مركز" },
    { field: "phone", oldValue: null, newValue: null },
    { field: "status", oldValue: "ACTIVE", newValue: "INACTIVE" },
    { field: "futureField", oldValue: null, newValue: null },
  ]);
  for (const sensitive of ["fullName", "nationalId", "phone", "phone2", "address", "photo", "notes", "birthDate", "gender", "originVillage", "originDistrictOther"]) {
    assert.ok(!CHANGE_LOG_VALUE_FIELDS.has(sensitive), sensitive);
  }
});

test("change log diff compares ids, not names (same village name in another center)", () => {
  const d = diffMember({ partyUnitId: named(5, "النخيلة") }, { partyUnitId: named(9, "النخيلة") });
  assert.equal(d.length, 1);
  assert.deepEqual(diffMember({ x: plain(null) }, { x: plain("") }), [], "empty and null are the same");
});

// ---------------------------------------------------------------------------------------------
// Official membership form (استمارة عضوية) — SPEC §5
// ---------------------------------------------------------------------------------------------

function parse(input: MemberFormInput, mode: "create" | "edit" = "create", opts = {}) {
  return parseMemberForm({ ...base, ...input }, mode, TODAY, opts);
}

test("form type is required: أول مرة / تجديد", () => {
  assert.ok(errorsOf({ ...base, formType: "" }).formType);
  assert.ok(errorsOf({ ...base, formType: "OTHER" }).formType);
  const r = parse({ formType: "RENEWAL" });
  assert.ok(r.ok && r.data.formType === "RENEWAL");
});

test("military service: males only (gender from the typed ID, else the stored gender)", () => {
  const male = parse({ militaryStatus: "COMPLETED" });
  assert.ok(male.ok && male.data.militaryStatus === "COMPLETED");
  assert.match(errorsOf({ ...base, nationalId: FEMALE_ID, militaryStatus: "EXEMPT" }).militaryStatus ?? "", /للذكور فقط/);
  // edit, national ID left empty: the stored gender decides
  const femaleEdit = parse({ nationalId: "", militaryStatus: "EXEMPT" }, "edit", { currentGender: "FEMALE" });
  assert.ok(!femaleEdit.ok && femaleEdit.errors.militaryStatus);
  const maleEdit = parse({ nationalId: "", militaryStatus: "EXEMPT" }, "edit", { currentGender: "MALE" });
  assert.ok(maleEdit.ok && maleEdit.data.militaryStatus === "EXEMPT");
  // empty is fine for everyone; unknown codes are refused
  assert.ok(parse({ nationalId: FEMALE_ID }).ok);
  assert.ok(errorsOf({ ...base, militaryStatus: "GENERAL" }).militaryStatus);
});

test("political background: fields count only on 'yes'; required details on 'yes'", () => {
  const details = {
    prevPartyName: "حزب قديم", prevPartyPosition: "عضو", prevPartyJoinDate: "2010-01-01", prevPartyEndDate: "2015-01-01",
    parliamentDistrict: "الدائرة الأولى", parliamentTerm: "الفصل الثاني", awardBody: "محافظة أسيوط", awardDate: "2018-06-01",
  };
  const no = parse({ ...details, hasPreviousParty: "no", wasParliamentMember: "no", hasAwards: "no" });
  assert.ok(no.ok);
  assert.deepEqual(
    [no.data.hasPreviousParty, no.data.prevPartyName, no.data.prevPartyJoinDate, no.data.parliamentDistrict, no.data.awardBody, no.data.awardDate],
    [false, null, null, null, null, null],
    "answers 'no' drop the typed details",
  );
  const yes = parse({ ...details, hasPreviousParty: "yes", wasParliamentMember: "yes", hasAwards: "yes" });
  assert.ok(yes.ok, JSON.stringify(!yes.ok && yes.errors));
  assert.equal(yes.data.prevPartyName, "حزب قديم");
  assert.equal(yes.data.parliamentTerm, "الفصل الثاني");
  assert.equal(yes.data.awardDate?.toISOString().slice(0, 10), "2018-06-01");

  const missing = errorsOf({ ...base, hasPreviousParty: "yes", wasParliamentMember: "yes", hasAwards: "yes" });
  assert.ok(missing.prevPartyName && missing.parliamentDistrict && missing.awardBody);
  assert.ok(errorsOf({ ...base, hasPreviousParty: "yes", prevPartyName: "حزب", prevPartyJoinDate: "2015-01-01", prevPartyEndDate: "2014-01-01" }).prevPartyEndDate);
  assert.ok(errorsOf({ ...base, hasAwards: "yes", awardBody: "جهة", awardDate: "2027-01-01" }).awardDate, "not in the future");
});

test("syndicates: repeatable list; empty rows dropped; a number needs an institution; at most 10", () => {
  const r = parse({
    syndicates: [
      { institutionName: " نقابة  المعلمين ", membershipNumber: "١٢٣٤٥" },
      { institutionName: "", membershipNumber: "" },
      { institutionName: "نقابة المهندسين", membershipNumber: "" },
    ],
  });
  assert.ok(r.ok);
  assert.deepEqual(r.data.syndicates, [
    { institutionName: "نقابة المعلمين", membershipNumber: "12345" },
    { institutionName: "نقابة المهندسين", membershipNumber: null },
  ]);
  assert.ok(parse({}).ok && (parse({}) as { data: { syndicates: unknown[] } }).data.syndicates.length === 0, "0 rows is fine");
  assert.match(errorsOf({ ...base, syndicates: [{ institutionName: "", membershipNumber: "99" }] }).syndicates ?? "", /اسم الجهة/);
  const eleven = Array.from({ length: 11 }, (_, i) => ({ institutionName: `نقابة ${i}`, membershipNumber: "" }));
  assert.ok(errorsOf({ ...base, syndicates: eleven }).syndicates);
});

test("ID card: expiry must be after issue; issue not in the future; expiry may be in the past", () => {
  assert.ok(parse({ idIssueDate: "2020-01-01", idExpiryDate: "2027-01-01" }).ok);
  assert.ok(parse({ idIssueDate: "2010-01-01", idExpiryDate: "2017-01-01" }).ok, "an expired card is still recorded");
  assert.match(errorsOf({ ...base, idIssueDate: "2020-01-01", idExpiryDate: "2020-01-01" }).idExpiryDate ?? "", /بعد تاريخ الصدور/);
  assert.ok(errorsOf({ ...base, idIssueDate: "2020-01-01", idExpiryDate: "2019-12-31" }).idExpiryDate);
  assert.ok(errorsOf({ ...base, idIssueDate: "2027-01-01" }).idIssueDate);
  assert.ok(errorsOf({ ...base, idIssueDate: "2020-02-30" }).idIssueDate, "not a real date");
});

test("email, marital status, attachments", () => {
  const r = parse({ email: " Member@Example.COM ", maritalStatus: "MARRIED", attIdCopy: "on" });
  assert.ok(r.ok);
  assert.equal(r.data.email, "member@example.com");
  assert.equal(r.data.maritalStatus, "MARRIED");
  assert.deepEqual(r.data.attachments, { attReceiptCopy: false, attIdCopy: true, attCouncilCardCopy: false });
  assert.ok(errorsOf({ ...base, email: "not-an-email" }).email);
  assert.ok(errorsOf({ ...base, maritalStatus: "OTHER" }).maritalStatus);
});

test("membership fee: read only for users allowed to see it; amount format checked", () => {
  const noFee = parse({ feeAmount: "abc", feeReceiptNumber: "R-1" });
  assert.ok(noFee.ok && noFee.data.fee === undefined, "Data Entry: fee ignored (= keep the stored one)");
  const fee = parse({ feeAmount: "١٥٠", feePaidDate: "2020-05-01", feeReceiptNumber: "R-1" }, "create", { canFee: true });
  assert.ok(fee.ok);
  assert.deepEqual(fee.data.fee, { amount: "150.00", paidDate: makeDate(2020, 5, 1), receiptNumber: "R-1" });
  for (const bad of ["-5", "12.345", "1000000", "abc"]) assert.ok(!parse({ feeAmount: bad }, "create", { canFee: true }).ok, bad);
  const empty = parse({}, "create", { canFee: true });
  assert.ok(empty.ok && empty.data.fee?.amount === null);
});

test("change log allow-list for the official form fields (SPEC §6A)", () => {
  for (const f of ["formType", "partyUnitId", "maritalStatus", "militaryStatus", "hasPreviousParty", "wasParliamentMember", "hasAwards", "syndicates", "feeAmount", "feePaidDate"]) {
    assert.ok(CHANGE_LOG_VALUE_FIELDS.has(f), `${f} stores values`);
  }
  for (const f of ["email", "idIssueDate", "idExpiryDate", "employerAddress", "higherDegrees", "syndicateNumbers", "feeReceiptNumber", "prevPartyName", "parliamentDistrict", "awardBody"]) {
    assert.ok(!CHANGE_LOG_VALUE_FIELDS.has(f), `${f} is "changed" only`);
  }
  const [entry] = diffMember({ email: plain("a@example.com") }, { email: plain("b@example.com") });
  assert.deepEqual(entry, { field: "email", oldValue: null, newValue: null });
});

test("pasted text: invisible marks and tatweel are removed from names, letters stay as typed", () => {
  const r = parseMemberForm({ ...base, fullName: "‏محـــمد أَحمد‎ علي حسن‬", email: "‏A@Example.com", address: "شارع\u0000 ١ 👨‍👩 \ud83d" }, "create", TODAY);
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  assert.deepEqual([r.data.fullName, r.data.email, r.data.address], ["محمد أَحمد علي حسن", "a@example.com", "شارع ١ 👨‍👩"]);
});

test("notes and higher degrees keep their line breaks; other fields are one line", () => {
  const r = parseMemberForm({ ...base, notes: " سطر  أول \r\nسطر ثانٍ\r\n\r\n\r\n\r\nثالث ", higherDegrees: "ماجستير\nدكتوراه", address: "شارع ١\nالدور ٢" }, "create", TODAY);
  assert.ok(r.ok);
  assert.deepEqual([r.data.notes, r.data.higherDegrees, r.data.address], ["سطر أول\nسطر ثانٍ\n\nثالث", "ماجستير\nدكتوراه", "شارع ١ الدور ٢"]);
  assert.ok(errorsOf({ ...base, notes: "ا".repeat(501) }).notes);
});

test("consent can't be dated before the member's birth", () => {
  const born = errorsOf({ ...base, consentDate: "1950-01-01" }).consentDate;
  assert.equal(born, CONSENT_BEFORE_BIRTH);
});

test("a year before 1900 is a typing mistake in every date of the file", () => {
  for (const f of ["joinDate", "consentDate", "idIssueDate", "idExpiryDate"] as const) assert.equal(errorsOf({ ...base, [f]: "0202-05-01" })[f], "تاريخ غير صحيح", f);
});

test("secretariat: a role and a level (the governorate or any center) with it; nothing without it", () => {
  const ok = (extra: MemberFormInput) => {
    const r = parseMemberForm({ ...base, ...extra }, "create", TODAY);
    assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
    return r.data;
  };
  const gov = ok({ committeeId: "6", committeeLevel: "gov", committeeRoleId: "2" });
  assert.deepEqual([gov.committeeId, gov.committeeCenterId, gov.committeeRoleId], [6, null, 2]);
  // a center other than the member's own party center (3): information only, accepted
  assert.equal(ok({ committeeId: "6", committeeLevel: "9", committeeRoleId: "2" }).committeeCenterId, 9);
  const none = ok({});
  assert.deepEqual([none.committeeId, none.committeeCenterId, none.committeeRoleId], [null, null, null]);
  assert.ok(errorsOf({ ...base, committeeId: "6", committeeRoleId: "2" }).committeeLevel, "level required");
  assert.ok(errorsOf({ ...base, committeeId: "6", committeeLevel: "gov" }).committeeRoleId, "role required");
  assert.ok(errorsOf({ ...base, committeeId: "6", committeeLevel: "x", committeeRoleId: "2" }).committeeLevel);
  assert.ok(errorsOf({ ...base, committeeLevel: "gov" }).committeeId, "a level without a secretariat");
  assert.ok(errorsOf({ ...base, committeeRoleId: "2" }).committeeId, "a role without a secretariat");
});

test("change log: the secretariat, its level and the role keep their values", () => {
  for (const f of ["committeeId", "committeeLevel", "committeeRoleId"]) assert.ok(CHANGE_LOG_VALUE_FIELDS.has(f), f);
  const [entry] = diffMember({ committeeLevel: { key: "gov", text: "المحافظة" } }, { committeeLevel: named(4, "ديروط") });
  assert.deepEqual(entry, { field: "committeeLevel", oldValue: "المحافظة", newValue: "ديروط" });
  assert.equal(plain(null).key, null);
});
