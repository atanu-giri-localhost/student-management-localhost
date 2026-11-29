'use client';

import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { childId, childName } from '@/lib/auth/use-parent-children';

/**
 * Child switcher for the parent portal. Renders a labeled select of verified children.
 *
 * @param {{ items: object[], value: string, onChange: (value: string) => void, id?: string }} props
 */
export function ChildSwitcher({ items, value, onChange, id = 'child-switcher' }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Child</Label>
      <Select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full sm:w-72"
        aria-label="Select child"
      >
        {items.length === 0 ? <option value="">No verified children</option> : null}
        {items.map((child) => (
          <option key={childId(child)} value={childId(child)}>
            {childName(child)}
          </option>
        ))}
      </Select>
    </div>
  );
}