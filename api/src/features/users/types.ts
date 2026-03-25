export interface User {
  id: number;
  organization_id: number;
  first_name: string;
  last_name: string;
  email: string;
  role_id: number;
  status: 'active' | 'inactive';
  is_super_admin: boolean;
  created_at: string;
  updated_at: string;
  role_name?: string;
  organization_name?: string;
  organization_slug?: string;
}

export type UpdateUserRoleInput = {
  role: string;
};

export type UpdateUserStatusInput = {
  status: 'active' | 'inactive';
};

export interface UserWithRole extends User {
  role_name: string;
}

