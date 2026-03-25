export interface AuthUser {
  id: number;
  organization_id: number | null;
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  role_id: number;
  is_super_admin: boolean;
  status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
  organization_name?: string;
  organization_slug?: string;
  role_name?: string;
  role_permissions?: string;
}

export interface Organization {
  id: number;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'inactive';
  created_at: string;
  updated_at: string;
}

export interface Role {
  id: number;
  organization_id: number | null;
  name: string;
  description: string | null;
  permissions: string;
  created_at: string;
  updated_at: string;
}

