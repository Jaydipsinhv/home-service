export interface Organization {
  id: number;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'inactive';
  created_at: string;
  updated_at: string;
  user_count?: number;
}

export type CreateOrganizationInput = Pick<Organization, 'name'>;
export type UpdateOrganizationInput = Partial<Pick<Organization, 'name' | 'status'>>;

export interface OrganizationWithUserCount extends Organization {
  user_count: number;
}

