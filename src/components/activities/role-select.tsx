import { FormField, NativeSelect } from "@/components/common/form-field";
import { PARTICIPATION_LABELS } from "@/lib/member-labels";
import { PARTICIPATION_ROLES, type ParticipationRoleCode } from "@/lib/validation/activity";

export function RoleSelect({ id, value, onChange }: { id: string; value: ParticipationRoleCode; onChange: (r: ParticipationRoleCode) => void }) {
  return (
    <FormField id={id} label="الدور في الفعالية">
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value as ParticipationRoleCode)}>
        {PARTICIPATION_ROLES.map((r) => (
          <option key={r} value={r}>
            {PARTICIPATION_LABELS[r]}
          </option>
        ))}
      </NativeSelect>
    </FormField>
  );
}
