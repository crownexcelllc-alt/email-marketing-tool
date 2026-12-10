import { PERMISSION_OPTIONS } from '@/lib/constants/permissions';

interface TeamPermissionPickerProps {
  fullAccess: boolean;
  onFullAccessChange: (value: boolean) => void;
  permissions: string[];
  onPermissionsChange: (value: string[]) => void;
}

export function TeamPermissionPicker({
  fullAccess,
  onFullAccessChange,
  permissions,
  onPermissionsChange,
}: TeamPermissionPickerProps) {
  const toggle = (value: string) => {
    onPermissionsChange(
      permissions.includes(value) ? permissions.filter((p) => p !== value) : [...permissions, value],
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">What can they access?</p>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-sm text-zinc-200">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-zinc-700 accent-emerald-600"
          checked={fullAccess}
          onChange={(e) => onFullAccessChange(e.target.checked)}
        />
        Full access to every feature
      </label>

      {!fullAccess ? (
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
          {PERMISSION_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300"
            >
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-zinc-700 accent-emerald-600"
                checked={permissions.includes(option.value)}
                onChange={() => toggle(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
