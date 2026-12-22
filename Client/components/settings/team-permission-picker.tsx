import { FeatureAccessPicker } from '@/components/settings/feature-access-picker';

interface TeamPermissionPickerProps {
  fullAccess: boolean;
  onFullAccessChange: (value: boolean) => void;
  permissions: string[];
  onPermissionsChange: (value: string[]) => void;
  disabled?: boolean;
}

export function TeamPermissionPicker(props: TeamPermissionPickerProps) {
  return <FeatureAccessPicker {...props} />;
}
