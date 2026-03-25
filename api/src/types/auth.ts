export interface UserPayload {
  userId: number;
  email: string;
  first_name: string;
  last_name: string;
  organization_id: number;
  organization_name: string;
  role_id: number;
  role_name: string;
  is_super_admin: boolean;
  permissions: Permissions;
}

export interface Permissions {
  users: PermissionSet;
  settings: PermissionSet;
}

export interface PermissionSet {
  view: boolean;
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
}

