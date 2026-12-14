import { NativeSelect } from "@/components/common/form-field";
import { MEMBER_SORT_LABELS, MEMBER_SORTS, type MemberSort } from "@/lib/validation/member-filters";

/**
 * "الترتيب" for every member list. The default sort is sent as an EMPTY value, so it is not a choice: typing a name then
 * moves to «الأقرب للبحث» by itself, and clearing the name goes back. A sort the user picks is sent and kept.
 */
export function SortSelect({ sort, defaultSort }: { sort: MemberSort; defaultSort: MemberSort }) {
  const value = (s: MemberSort) => (s === defaultSort ? "" : s);
  return (
    <NativeSelect id="sort" name="sort" defaultValue={value(sort)}>
      {MEMBER_SORTS.map((s) => (
        <option key={s} value={value(s)}>
          {MEMBER_SORT_LABELS[s]}
        </option>
      ))}
    </NativeSelect>
  );
}
